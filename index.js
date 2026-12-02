const {
  Client, GatewayIntentBits, Events, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  PermissionFlagsBits, AttachmentBuilder, escapeMarkdown,
} = require('discord.js');
const cfg = require('./config');
const db = require('./db');
const roles = require('./roles');
const horas = require('./horas');
const comandos = require('./comandos');
const avisos = require('./avisos');
const youtube = require('./youtube');
const reporte = require('./reporte');
const { generarConstancia } = require('./constancia');
const {
  COLORES, COLOR_OTRO, COLOR_BOT, COLOR_ERROR, armarEmbed, lineasHasta,
} = require('./embeds');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // para leer los roles de cada colaborador
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages, // para saber quién publicó en #update-scrum (no lee el texto)
  ],
});

const EF = MessageFlags.Ephemeral;
let canales = new Set(); // IDs de los canales de voz que cuentan (se cargan de Mongo)

// Está en un canal que cuenta y tiene rol de colaborador.
const cuenta = (estado) => !!estado?.channelId && canales.has(estado.channelId)
  && !estado.member?.user.bot && roles.esColaborador(estado.member);

async function recargarCanales() {
  canales = new Set((await db.listarCanales()).map((c) => c._id));
}

// Deja las sesiones abiertas igual que lo que se ve en voz: cierra las de quien ya no está
// (a la hora de ahora, p. ej. al encender el bot) y abre las de quien está sin sesión.
async function sincronizar() {
  const guild = client.guilds.cache.get(cfg.guildId);
  if (!guild) return;
  const ahora = new Date();
  for (const s of await db.sesionesAbiertas()) {
    if (!cuenta(guild.voiceStates.cache.get(s.userId))) await db.cerrarSesion(s.userId, ahora);
  }
  for (const estado of guild.voiceStates.cache.values()) {
    if (cuenta(estado)) await db.abrirSesion(estado.id, estado.channel, ahora);
  }
}

// ---------- Inicio ----------
client.once(Events.ClientReady, async (c) => {
  const guild = await c.guilds.fetch(cfg.guildId);
  await guild.commands.set(comandos.map((cmd) => cmd.toJSON()));
  await guild.members.fetch(); // para tener los roles de quienes ya están en voz
  await recargarCanales();
  await sincronizar(); // si el bot estuvo apagado, quien sigue en voz continúa su sesión
  console.log(`${c.user.tag} listo en ${guild.name}`);

  // Quien está en voz puede llegar a la meta en cualquier minuto.
  const revisarAbiertas = async () => {
    for (const s of await db.sesionesAbiertas()) await revisarMeta(s.userId);
  };
  revisarAbiertas().catch((e) => console.error('Error al revisar el servicio social:', e));
  setInterval(() => revisarAbiertas().catch((e) => console.error('Error al revisar el servicio social:', e)), 60_000);

  avisos.iniciar(c); // aviso diario, recordatorio de scrum, reporte quincenal y fin de periodo
  youtube.iniciar(c); // videos nuevos de YouTube en noticias
});

// ---------- Servicio social: aviso al completar la meta (una sola vez) ----------
async function revisarMeta(userId) {
  const guild = client.guilds.cache.get(cfg.guildId);
  const miembro = guild?.members.cache.get(userId);
  if (!roles.esSS(miembro)) return;
  const { minutos } = await db.totalServicio(userId);
  if (minutos < horas.META_MIN || !(await db.marcarCompletado(userId))) return;
  // La constancia va adjunta; si no se puede generar, los avisos salen igual sin ella.
  const c = await generarConstancia(userId, miembro.displayName).catch((e) => { console.error('Error al generar la constancia:', e); return null; });
  const archivo = () => (c ? [new AttachmentBuilder(c.archivo.attachment, { name: c.archivo.name })] : []);
  client.users.send(userId, { embeds: [armarEmbed(horas.textoCompletado(userId, miembro.displayName, minutos, false), COLORES.SS)], files: archivo() })
    .catch(() => {}); // si tiene los DMs cerrados, se ignora
  const paraCanal = horas.textoCompletado(userId, miembro.displayName, minutos, true);
  if (c?.faltaNombre) paraCanal.descripcion += '\n\n⚠️ Falta registrar su nombre completo con `/servicio-social nombre`; la constancia usa su nombre de Discord. Después puedes generarla otra vez con `/servicio-social constancia`.';
  if (!c) paraCanal.descripcion += '\n\n⚠️ No se pudo generar la constancia. Inténtalo con `/servicio-social constancia`.';
  const canal = await client.channels.fetch(cfg.canalAvisosId).catch(() => null);
  await canal?.send({ embeds: [armarEmbed(paraCanal, COLORES.SS)], files: archivo() }); // las menciones en un embed no notifican
  await avisos.avisarAdmins({ embeds: [armarEmbed({
    titulo: '✅ Servicio social completado',
    descripcion: `**${escapeMarkdown(miembro.displayName)}** completó su servicio social: **${horas.duracion(minutos * 60000)}**.`,
  }, COLORES.SS)] });
}

// ---------- Scrum: registra quién publicó en #update-scrum (o en sus hilos) cada día ----------
client.on(Events.MessageCreate, (m) => {
  if (m.guildId !== cfg.guildId || m.author.bot) return;
  if (m.channelId !== cfg.canalScrumId && m.channel.parentId !== cfg.canalScrumId) return;
  if (!roles.esColaborador(m.member)) return;
  db.registrarScrum(m.author.id, horas.fechaDe(m.createdAt)).catch((e) => console.error('Error al registrar el scrum:', e));
});

// ---------- Registro de horas ----------
// Los cambios de cada persona se procesan en orden (si sale y vuelve rápido, no se cruzan).
const colas = new Map();
function enOrden(userId, fn) {
  const sigue = (colas.get(userId) ?? Promise.resolve()).then(fn).catch((e) => console.error('Error en voz:', e));
  colas.set(userId, sigue);
  sigue.then(() => { if (colas.get(userId) === sigue) colas.delete(userId); });
}

client.on(Events.VoiceStateUpdate, (antes, ahora) => {
  if (ahora.guild.id !== cfg.guildId || ahora.member?.user.bot) return;
  const canal = ahora.channel;
  const sigue = cuenta(ahora);
  if (!sigue && !antes.channelId) return;
  // Moverse entre canales que cuentan no corta la sesión.
  enOrden(ahora.id, async () => {
    if (sigue) await db.abrirSesion(ahora.id, canal);
    else if (await db.cerrarSesion(ahora.id)) await revisarMeta(ahora.id);
  });
});

// ---------- Embeds (armarEmbed y colores en embeds.js) ----------
const responder = (i, datos, color) => i.reply({ embeds: [armarEmbed(datos, color)], flags: EF });
const error = (i, texto) => responder(i, { descripcion: `⚠️ ${texto}` }, COLOR_ERROR);
const colorDe = (miembro) => COLORES[roles.tipo(miembro)] ?? COLOR_OTRO;

// ---------- Comandos ----------
client.on(Events.InteractionCreate, async (i) => {
  if (i.guildId !== cfg.guildId) return;
  if (!i.isChatInputCommand() && !(i.isButton() && i.customId.startsWith('limpiar:'))) return;
  try {
    if (i.isButton()) await botonLimpiar(i);
    else await manejarComando(i);
  } catch (e) {
    console.error(e);
    const r = { embeds: [armarEmbed({ descripcion: '⚠️ Ocurrió un error, intenta de nuevo.' }, COLOR_ERROR)], flags: EF };
    if (i.replied || i.deferred) await i.followUp(r).catch(() => {});
    else await i.reply(r).catch(() => {});
  }
});

const TEXTOS = { dia: horas.textoDia, semana: horas.textoSemana, mes: horas.textoMes };

async function manejarComando(i) {
  const sub = i.options.getSubcommand(false); // /limpiar no tiene subcomandos
  switch (i.commandName) {
    case 'mis-horas':
    case 'horas-de': {
      let userId = i.user.id;
      let quien = null;
      let miembro = i.member;
      if (i.commandName === 'horas-de') {
        const permitidos = roles.textoConsultables(i.member);
        if (!permitidos) return error(i, 'Solo ADMIN y PM pueden ver las horas de otros.');
        miembro = i.options.getMember('usuario');
        if (!roles.puedeConsultar(i.member, miembro)) return error(i, `Solo puedes consultar a colaboradores con rol ${permitidos}.`);
        userId = miembro.id;
        quien = miembro.displayName;
      }
      const fecha = horas.leerFecha(i.options.getString('fecha'));
      if (!fecha) return error(i, 'Fecha inválida. Usa `dd/mm` o `dd/mm/yyyy`, por ejemplo `21/10` o `21/10/2026`.');
      const datos = await TEXTOS[sub](userId, fecha, quien);
      if (roles.esSS(miembro)) datos.campos.push(horas.campoServicio((await db.totalServicio(userId)).minutos));
      return responder(i, datos, colorDe(miembro));
    }

    case 'servicio-social': {
      if (sub === 'progreso') {
        if (!roles.esSS(i.member)) return error(i, 'Solo los colaboradores con rol SS tienen servicio social.');
        const [total, hechos, ajustes] = await Promise.all([
          db.totalServicio(i.user.id), db.completados([i.user.id]), db.ajustesDe(i.user.id),
        ]);
        return responder(i, horas.textoProgreso(total, hechos.get(i.user.id), ajustes), colorDe(i.member));
      }
      if (sub === 'lista') {
        if (!roles.puedeVerListaSS(i.member)) return error(i, 'Solo ADMIN y PM pueden ver la lista.');
        const ss = [...i.guild.members.cache.filter((m) => !m.user.bot && roles.esSS(m)).values()];
        const totales = await db.totalesServicio(ss.map((m) => m.id));
        return responder(i, horas.textoListaSS(ss.map((m) => ({ nombre: m.displayName, minutos: totales.get(m.id).minutos }))), COLORES.SS);
      }
      if (sub === 'nombre') {
        if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede registrar nombres.');
        const usuario = i.options.getUser('usuario');
        const nombre = i.options.getString('nombre').trim().replace(/\s+/g, ' ');
        if (nombre.length < 3) return error(i, 'Escribe el nombre completo.');
        await db.guardarNombre(usuario.id, nombre, i.user.id);
        return responder(i, {
          titulo: '🪪 Nombre registrado',
          descripcion: `La constancia de ${usuario} saldrá a nombre de **${escapeMarkdown(nombre)}**.`,
        }, COLORES.SS);
      }
      if (sub === 'constancia') {
        if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede generar constancias.');
        const usuario = i.options.getUser('usuario');
        if (!(await db.completados([usuario.id])).has(usuario.id)) return error(i, `${usuario} todavía no completa su servicio social.`);
        await i.deferReply({ flags: EF });
        const nombreDiscord = i.guild.members.cache.get(usuario.id)?.displayName ?? usuario.username;
        const c = await generarConstancia(usuario.id, nombreDiscord);
        return i.editReply({
          embeds: [armarEmbed({
            titulo: '📄 Constancia de servicio social',
            descripcion: `Constancia de ${usuario}.${c.faltaNombre ? '\n\n⚠️ No tiene nombre completo registrado: se usó su nombre de Discord. Regístralo con `/servicio-social nombre`.' : ''}`,
          }, COLORES.SS)],
          files: [new AttachmentBuilder(c.archivo.attachment, { name: c.archivo.name })],
        });
      }
      // ajustar
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede ajustar horas de servicio social.');
      const miembro = i.options.getMember('usuario');
      if (!roles.esSS(miembro)) return error(i, 'Solo se ajustan horas a colaboradores con rol SS.');
      const minutos = i.options.getInteger('horas') * 60 + (i.options.getInteger('minutos') ?? 0);
      if (minutos === 0) return error(i, 'El ajuste no puede ser de 0 minutos.');
      const motivo = i.options.getString('motivo').trim();
      const nuevo = await db.ajustarServicio(miembro.id, minutos, motivo, i.user.id);
      if (nuevo === null) return error(i, 'Ese ajuste dejaría el servicio social por debajo de 0.');
      await responder(i, horas.textoAjuste(miembro.id, minutos, motivo, nuevo), COLORES.SS);
      return revisarMeta(miembro.id);
    }

    case 'canales': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede administrar los canales.');
      if (sub === 'lista') {
        const lista = await db.listarCanales();
        return responder(i, {
          titulo: '🎙️ Canales de trabajo',
          descripcion: lista.length
            ? lista.map((c) => `🔊 <#${c._id}>\n╰ \`${c._id}\``).join('\n\n')
            : '💤 No hay canales. Agrégalos con `/canales agregar`.',
          campos: [{ name: '📋 Total', value: `**${lista.length}** ${lista.length === 1 ? 'canal' : 'canales'} donde se cuentan las horas`, inline: false }],
        }, COLOR_BOT);
      }
      const canal = i.options.getChannel('canal');
      const cambio = sub === 'agregar' ? await db.agregarCanal(canal, i.user.id) : await db.quitarCanal(canal.id);
      await recargarCanales();
      await sincronizar(); // abre o cierra las sesiones de quienes están en ese canal ahora mismo
      if (!cambio) return error(i, sub === 'agregar' ? `${canal} ya estaba en la lista.` : `${canal} no estaba en la lista.`);
      return responder(i, {
        titulo: sub === 'agregar' ? '✅ Canal agregado' : '🗑️ Canal quitado',
        descripcion: sub === 'agregar' ? `🔊 Ahora se cuentan las horas en ${canal}.` : `🔇 ${canal} ya no cuenta para las horas.`,
      }, COLOR_BOT);
    }

    case 'youtube': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede administrar los canales de YouTube.');
      if (sub === 'lista') {
        const lista = await db.canalesYoutube();
        return responder(i, {
          titulo: '▶️ Canales de YouTube',
          descripcion: lista.length
            ? lineasHasta(lista.map((c) => `📺 **${escapeMarkdown(c.nombre)}**\n╰ https://www.youtube.com/channel/${c._id}`))
            : '💤 No hay canales. Agrégalos con `/youtube agregar`.',
          pie: `Se revisan cada ${cfg.youtube.cadaMinutos} minutos · ${horas.PIE}`,
        }, COLOR_BOT);
      }
      await i.deferReply({ flags: EF });
      const fallo = (texto) => i.editReply({ embeds: [armarEmbed({ descripcion: `⚠️ ${texto}` }, COLOR_ERROR)] });
      const canalId = await youtube.resolverCanal(i.options.getString('enlace'));
      if (!canalId) return fallo('No encontré ese canal. Usa el enlace `youtube.com/@usuario` o `youtube.com/channel/UC…`.');
      if (sub === 'quitar') {
        if (!(await db.quitarCanalYoutube(canalId))) return fallo('Ese canal no estaba en la lista.');
        return i.editReply({ embeds: [armarEmbed({ titulo: '🗑️ Canal quitado', descripcion: 'Sus videos nuevos ya no se anunciarán.' }, COLOR_BOT)] });
      }
      const feed = await youtube.leerFeed(canalId).catch(() => null);
      if (!feed) return fallo('Encontré el canal, pero YouTube no respondió su lista de videos. Intenta en un rato.');
      if (!(await db.agregarCanalYoutube(canalId, feed.nombre, i.user.id))) return fallo(`**${escapeMarkdown(feed.nombre)}** ya estaba en la lista.`);
      return i.editReply({ embeds: [armarEmbed({
        titulo: '✅ Canal de YouTube agregado',
        descripcion: `Desde ahora, cada video nuevo de **${escapeMarkdown(feed.nombre)}** se publicará en <#${cfg.canalNoticiasId}>. Los videos que ya tenía no se anuncian.`,
      }, COLOR_BOT)] });
    }

    case 'compartir': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede compartir en noticias.');
      let url = null;
      try { url = new URL(i.options.getString('enlace').trim()); } catch { url = null; }
      if (!url || !['http:', 'https:'].includes(url.protocol)) return error(i, 'Escribe un enlace completo, que empiece con `https://`.');
      const linkedin = /(^|\.)(linkedin\.com|lnkd\.in)$/i.test(url.hostname);
      const mensaje = i.options.getString('mensaje')?.trim();
      const noticias = await client.channels.fetch(cfg.canalNoticiasId).catch(() => null);
      if (!noticias) return error(i, 'No encontré el canal de noticias.');
      const alumnos = roles.mencionAlumnos(i.guild);
      const publicado = await noticias.send({
        content: [alumnos.texto, linkedin ? '💼 **¡Nueva publicación en LinkedIn!**' : '📢 **¡Nueva publicación!**', mensaje, url.href].filter(Boolean).join('\n'),
        allowedMentions: { roles: alumnos.ids },
      });
      return responder(i, { titulo: '✅ Publicado en noticias', descripcion: `[Ver la publicación](${publicado.url})` }, COLOR_BOT);
    }

    case 'reporte-horas': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede ver el reporte de horas.');
      await i.deferReply({ flags: EF });
      const d = await reporte.datosQuincena(i.guild, reporte.quincenaDe(horas.hoy()));
      return i.editReply({
        embeds: [armarEmbed(reporte.textoQuincena(d), COLORES.SS)],
        files: [new AttachmentBuilder(reporte.csv(d), { name: reporte.nombreArchivo(d) })],
      });
    }

    case 'dias-inhabiles': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede administrar los días inhábiles.');
      if (sub === 'lista') {
        const desde = horas.sumarDias(horas.hoy(), -31);
        const lista = await db.listarInhabiles(desde);
        const linea = (d) => `📅 **${horas.DIAS_LARGOS[horas.diaSemana(d._id)]} ${horas.ddmmyyyy(d._id)}**${d.motivo ? ` · ${escapeMarkdown(d.motivo)}` : ''}`;
        return responder(i, {
          titulo: '🏖️ Días inhábiles',
          descripcion: lista.length ? lineasHasta(lista.map(linea)) : '💤 No hay días inhábiles registrados.',
          pie: `Desde el ${horas.ddmmyyyy(desde)} · ${horas.PIE}`,
        }, COLOR_BOT);
      }
      const fecha = horas.leerFecha(i.options.getString('fecha'));
      if (!fecha) return error(i, 'Fecha inválida. Usa `dd/mm` o `dd/mm/yyyy`, por ejemplo `25/12` o `25/12/2026`.');
      const dia = `${horas.DIAS_LARGOS[horas.diaSemana(fecha)]} ${horas.ddmmyyyy(fecha)}`;
      if (sub === 'agregar') {
        const motivo = i.options.getString('motivo')?.trim() || null;
        if (!(await db.agregarInhabil(fecha, motivo, i.user.id))) return error(i, `El ${dia} ya era inhábil.`);
        return responder(i, {
          titulo: '🏖️ Día inhábil agregado',
          descripcion: `El **${dia}** no habrá recordatorio de scrum ni aviso de días sin registro, y no cuenta como día sin registro en el reporte.`,
        }, COLOR_BOT);
      }
      if (!(await db.quitarInhabil(fecha))) return error(i, `El ${dia} no estaba marcado como inhábil.`);
      return responder(i, { titulo: '🗑️ Día inhábil quitado', descripcion: `El **${dia}** vuelve a ser día hábil.` }, COLOR_BOT);
    }

    case 'periodo': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede administrar los periodos de servicio social.');
      if (sub === 'lista') {
        const hoy = horas.hoy();
        const todos = await db.periodos();
        const ss = [...i.guild.members.cache.filter((m) => !m.user.bot && roles.esSS(m)).values()];
        const nombreDe = (id) => i.guild.members.cache.get(id)?.displayName ?? 'Ya no está en el servidor';
        const estado = (p) => (hoy < p.inicio ? '⏳ Por empezar' : hoy > p.fin ? '🏁 Terminado' : '🟢 En curso');
        const conPeriodo = [...todos.values()]
          .sort((a, b) => nombreDe(a._id).localeCompare(nombreDe(b._id), 'es', { sensitivity: 'base' }))
          .map((p) => `👤 **${escapeMarkdown(nombreDe(p._id))}** · ${horas.ddmmyyyy(p.inicio)} → ${horas.ddmmyyyy(p.fin)} · ${estado(p)}`);
        const sinPeriodo = ss.filter((m) => !todos.has(m.id)).map((m) => escapeMarkdown(m.displayName))
          .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
        return responder(i, {
          titulo: '📅 Periodos de servicio social',
          descripcion: conPeriodo.length ? lineasHasta(conPeriodo, 3000) : '💤 Ningún SS tiene periodo asignado.',
          campos: sinPeriodo.length ? [horas.campo('🚫 Sin periodo (sin aviso de días sin registro)', lineasHasta(sinPeriodo, 1000), false)] : [],
        }, COLORES.SS);
      }
      if (sub === 'quitar') {
        const usuario = i.options.getUser('usuario');
        if (!(await db.quitarPeriodo(usuario.id))) return error(i, `${usuario} no tenía periodo asignado.`);
        return responder(i, {
          titulo: '🗑️ Periodo quitado',
          descripcion: `${usuario} ya no tiene periodo: deja de entrar en el aviso de días sin registro. Sus horas se siguen contando.`,
        }, COLORES.SS);
      }
      // asignar
      const miembro = i.options.getMember('usuario');
      if (!roles.esSS(miembro)) return error(i, 'Solo se asignan periodos a colaboradores con rol SS.');
      const inicio = horas.leerFecha(i.options.getString('inicio'));
      const fin = horas.leerFecha(i.options.getString('fin'));
      if (!inicio || !fin) return error(i, 'Fecha inválida. Usa `dd/mm` o `dd/mm/yyyy`, por ejemplo `01/12/2026`.');
      if (fin < inicio) return error(i, 'La fecha de fin no puede ser antes de la de inicio.');
      await db.asignarPeriodo(miembro.id, inicio, fin, i.user.id);
      return responder(i, {
        titulo: '📅 Periodo asignado',
        descripcion: `${miembro} entra en el aviso de días sin registro de lunes a viernes (sin días inhábiles) dentro de su periodo, mientras no complete sus horas.`,
        campos: [
          horas.campo('🟢 Inicio', `**${horas.ddmmyyyy(inicio)}**`),
          horas.campo('🏁 Fin', `**${horas.ddmmyyyy(fin)}**`),
        ],
      }, COLORES.SS);
    }

    case 'limpiar': {
      if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede limpiar canales.');
      const canal = i.options.getChannel('canal') ?? i.channel;
      const faltan = permisosFaltantes(canal);
      if (faltan) return error(i, `No puedo limpiar ${canal}: me falta el permiso ${faltan} en ese canal.`);
      const botones = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`limpiar:confirmar:${canal.id}:${Date.now()}`).setLabel('Sí, borrar todo').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('limpiar:cancelar').setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
      );
      return i.reply({
        embeds: [armarEmbed({
          titulo: '🧹 ¿Borrar todos los mensajes?',
          descripcion: `Se borrarán **TODOS** los mensajes de ${canal}, incluidos los fijados.\n\n⚠️ **No se puede deshacer.**`,
          pie: `⌛ Tienes ${LIMPIAR_EXPIRA_MIN} minutos para confirmar · GonGic`,
        }, COLOR_ERROR)],
        components: [botones],
        flags: EF,
      });
    }

    default:
      return null;
  }
}

// ---------- /limpiar ----------
const LIMPIAR_EXPIRA_MIN = 2;
const CATORCE_DIAS = 14 * 24 * 3600 * 1000 - 60_000; // con un minuto de margen
const limpiando = new Set(); // canales que se están limpiando ahora mismo

function permisosFaltantes(canal) {
  const p = canal.permissionsFor(canal.guild.members.me);
  const necesarios = { 'Ver canal': PermissionFlagsBits.ViewChannel, 'Leer el historial': PermissionFlagsBits.ReadMessageHistory, 'Gestionar mensajes': PermissionFlagsBits.ManageMessages };
  return Object.entries(necesarios).filter(([, bit]) => !p?.has(bit)).map(([n]) => `**${n}**`).join(', ') || null;
}

// Botones de confirmación. Solo quien pidió /limpiar los ve, porque la respuesta es privada.
async function botonLimpiar(i) {
  if (i.customId === 'limpiar:cancelar') {
    return i.update({ embeds: [armarEmbed({ titulo: '↩️ Cancelado', descripcion: 'No se borró nada.' }, COLOR_OTRO)], components: [] });
  }
  const [, , canalId, creado] = i.customId.split(':');
  if (!roles.esAdmin(i.member)) return error(i, 'Solo ADMIN puede limpiar canales.');
  if (Date.now() - Number(creado) > LIMPIAR_EXPIRA_MIN * 60_000) {
    return i.update({ embeds: [armarEmbed({ titulo: '⌛ Confirmación expirada', descripcion: 'Usa `/limpiar` otra vez.' }, COLOR_OTRO)], components: [] });
  }
  const canal = await client.channels.fetch(canalId).catch(() => null);
  if (!canal) return i.update({ embeds: [armarEmbed({ descripcion: '⚠️ Ese canal ya no existe.' }, COLOR_ERROR)], components: [] });
  if (limpiando.has(canal.id)) return i.update({ embeds: [armarEmbed({ descripcion: `⏳ ${canal} ya se está limpiando.` }, COLOR_OTRO)], components: [] });

  limpiando.add(canal.id);
  await i.update({ embeds: [armarEmbed({ titulo: '🧹 Limpiando…', descripcion: `Borrando los mensajes de ${canal}. Te aviso al terminar.` }, COLOR_BOT)], components: [] });
  let borrados = 0;
  let sinBorrar = 0;
  try {
    let progreso = Date.now();
    for (;;) {
      const lote = await canal.messages.fetch({ limit: 100 });
      if (!lote.size) break;
      const antes = borrados;
      // Discord solo deja borrar en bloque (2 a 100) los de menos de 14 días; los demás van uno por uno.
      const recientes = lote.filter((m) => Date.now() - m.createdTimestamp < CATORCE_DIAS);
      const enBloque = recientes.size > 1 ? recientes : new Map();
      if (enBloque.size) borrados += (await canal.bulkDelete(enBloque, true)).size;
      for (const m of lote.values()) {
        if (enBloque.has(m.id)) continue;
        if (await m.delete().then(() => true).catch(() => false)) borrados += 1;
      }
      // Si en esta vuelta no se pudo borrar nada (p. ej. mensajes del sistema), se detiene para no ciclarse.
      if (borrados === antes) {
        sinBorrar = lote.size;
        break;
      }
      if (Date.now() - progreso > 10_000) { // avance cada 10 s
        progreso = Date.now();
        await i.editReply({ embeds: [armarEmbed({ titulo: '🧹 Limpiando…', descripcion: `Borrando los mensajes de ${canal}.`, campos: [{ name: '🗑️ Borrados hasta ahora', value: `**${borrados}**`, inline: true }] }, COLOR_BOT)] }).catch(() => {});
      }
    }
    // El mensaje privado del comando solo se puede editar 15 minutos; si ya expiró, se avisa por DM.
    const fin = armarEmbed({
      titulo: '✅ Canal limpio',
      descripcion: `${canal} quedó limpio.${sinBorrar ? `\n⚠️ Quedaron **${sinBorrar}** que Discord no deja borrar.` : ''}`,
      campos: [{ name: '🗑️ Mensajes borrados', value: `**${borrados}**`, inline: true }],
    }, COLOR_BOT);
    await i.editReply({ embeds: [fin] }).catch(() => i.user.send({ embeds: [fin] }).catch(() => {}));
  } catch (e) {
    console.error('Error al limpiar:', e);
    const mal = armarEmbed({ descripcion: `⚠️ Se detuvo la limpieza de ${canal} después de borrar **${borrados}** mensajes. Intenta de nuevo.` }, COLOR_ERROR);
    await i.editReply({ embeds: [mal] }).catch(() => i.user.send({ embeds: [mal] }).catch(() => {}));
  } finally {
    limpiando.delete(canal.id);
  }
}

// ---------- Arranque: primero MongoDB, luego Discord ----------
(async () => {
  const faltan = ['DISCORD_TOKEN', 'GUILD_ID', 'CANAL_AVISOS_ID', 'MONGODB_URI'].filter((k) => !process.env[k]);
  if (faltan.length) {
    console.error(`Faltan variables en el archivo .env: ${faltan.join(', ')}`);
    process.exit(1);
  }
  try {
    await db.conectar();
    console.log('Conectado a MongoDB');
    await client.login(cfg.token);
  } catch (e) {
    console.error('No se pudo iniciar el bot:', e);
    process.exit(1);
  }
})();
