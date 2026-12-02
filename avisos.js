// Tareas programadas (revisión cada minuto, hora de CDMX):
// aviso diario de SS sin horas o sin scrum, recordatorio de scrum, reporte quincenal y fin de periodo.
const { AttachmentBuilder, escapeMarkdown } = require('discord.js');
const cfg = require('./config');
const db = require('./db');
const roles = require('./roles');
const horas = require('./horas');
const reporte = require('./reporte');
const { COLORES, COLOR_ALERTA, armarEmbed, lineasHasta } = require('./embeds');

let client;
let corriendo = false;
let reintentoReporte = 0; // si el reporte no le llegó a ningún ADMIN, se reintenta cada hora

const guild = () => client.guilds.cache.get(cfg.guildId);
const admins = () => [...(guild()?.members.cache.filter((m) => !m.user.bot && roles.esAdmin(m)).values() ?? [])];
const nombre = (userId) => guild()?.members.cache.get(userId)?.displayName ?? 'quien ya no está en el servidor';

// Manda el mensaje por privado a cada ADMIN. Devuelve a cuántos les llegó (los que tienen privados cerrados se omiten).
async function avisarAdmins(mensaje) {
  let entregados = 0;
  for (const m of admins()) {
    if (await m.send(mensaje).then(() => true).catch(() => false)) entregados += 1;
  }
  return entregados;
}

// ---------- Aviso diario (lun-vie) en CANAL_AVISOS_ID ----------
// Revisa el día hábil anterior (el lunes revisa el viernes). Solo SS con periodo vigente ese día y sin completar.
function diaHabilAnterior(fecha) {
  let f = horas.sumarDias(fecha, -1);
  while ([0, 6].includes(horas.diaSemana(f))) f = horas.sumarDias(f, -1);
  return f;
}

async function avisoDiario(hoy) {
  const dia = horas.diaSemana(hoy);
  if (dia === 0 || dia === 6 || horas.horaActual() < cfg.horarios.avisoDiario) return;
  const revisado = diaHabilAnterior(hoy);
  if (!(await db.tomarMarca('aviso_diario', revisado))) return;
  if ((await db.inhabilesEntre(revisado, revisado)).size) return; // día inhábil: no se revisa

  const ss = [...guild().members.cache.filter((m) => !m.user.bot && roles.esSS(m)).values()];
  const ids = ss.map((m) => m.id);
  const [periodos, totales, scrum] = await Promise.all([db.periodos(ids), db.totalesServicio(ids), db.scrumEntre(revisado, revisado)]);
  const vigilados = ss.filter((m) => {
    const p = periodos.get(m.id);
    return p && p.inicio <= revisado && revisado <= p.fin && totales.get(m.id).minutos < horas.META_MIN;
  });
  const sinHoras = [];
  const sinScrum = [];
  for (const m of vigilados) {
    if (!(await horas.tramosDelDia(m.id, revisado)).length) sinHoras.push(m);
    if (!scrum.has(`${m.id}:${revisado}`)) sinScrum.push(m);
  }
  if (!sinHoras.length && !sinScrum.length) return;

  const lista = (ms) => (ms.length ? lineasHasta(ms.map((m) => `• ${m} (${escapeMarkdown(m.displayName)})`), 1000) : '✅ Todos cumplieron');
  const canal = await client.channels.fetch(cfg.canalAvisosId).catch(() => null);
  await canal?.send({
    embeds: [armarEmbed({
      titulo: `📋 Revisión del ${horas.DIAS_LARGOS[horas.diaSemana(revisado)].toLowerCase()} ${horas.ddmmyyyy(revisado)}`,
      descripcion: 'SS con periodo vigente que no cumplieron ese día.',
      campos: [
        horas.campo('💤 Sin horas registradas', lista(sinHoras), false),
        horas.campo('📝 Sin update de scrum', lista(sinScrum), false),
      ],
    }, COLOR_ALERTA)],
    allowedMentions: { parse: [] }, // las menciones en un embed no notifican; esto lo asegura
  });
}

// ---------- Recordatorio de scrum (lun-vie, no inhábiles) en #update-scrum ----------
async function recordatorioScrum(hoy) {
  if (!horas.esHabil(hoy, await db.inhabilesEntre(hoy, hoy)) || horas.horaActual() < cfg.horarios.recordatorioScrum) return;
  if (!(await db.tomarMarca('recordatorio_scrum', hoy))) return;
  const ss = new Set(cfg.rolesSS.map(roles.normalizar));
  const rol = guild().roles.cache.find((r) => ss.has(roles.normalizar(r.name)));
  const canal = await client.channels.fetch(cfg.canalScrumId).catch(() => null);
  await canal?.send({
    content: rol ? `${rol}` : undefined,
    embeds: [armarEmbed({
      titulo: '📝 ¡Hora del update de scrum!',
      descripcion: 'Publiquen aquí su update de hoy:\n✅ Qué hicieron\n🎯 Qué harán después\n🚧 Si tienen algún bloqueo',
    }, COLORES.SS)],
    allowedMentions: { roles: rol ? [rol.id] : [] },
  });
}

// ---------- Reporte quincenal por privado a cada ADMIN ----------
// Días 1 y 16 a la hora de config, con la quincena que acaba de terminar. Si el bot estaba apagado, al encender.
async function reporteQuincenal(hoy) {
  const q = reporte.quincenaAnterior(hoy);
  const diaDeEnvio = horas.sumarDias(q.fin, 1);
  if (hoy === diaDeEnvio && horas.horaActual() < cfg.horarios.reporteQuincenal) return;
  if (Date.now() < reintentoReporte || (await db.leerMarca('reporte_quincenal')) === q.inicio) return;
  const d = await reporte.datosQuincena(guild(), q);
  const entregados = await avisarAdmins({
    embeds: [armarEmbed(reporte.textoQuincena(d), COLORES.SS)],
    files: [new AttachmentBuilder(reporte.csv(d), { name: reporte.nombreArchivo(d) })],
  });
  if (!entregados) {
    reintentoReporte = Date.now() + 3600_000;
    console.error('El reporte quincenal no le llegó a ningún ADMIN; se reintenta en una hora.');
    return;
  }
  await db.tomarMarca('reporte_quincenal', q.inicio);
}

// ---------- Fin de periodo sin completar: privado a cada ADMIN ----------
// Se revisa al empezar el día siguiente a su fecha de fin, una sola vez por periodo.
async function finDePeriodo(hoy) {
  for (const p of await db.periodosVencidos(hoy)) {
    if (!(await db.marcarAvisoFin(p._id, p.fin))) continue;
    const { minutos } = await db.totalServicio(p._id);
    if (minutos >= horas.META_MIN) continue; // ya completó: ya se avisó al completar
    await avisarAdmins({
      embeds: [armarEmbed({
        titulo: '⚠️ Terminó un periodo de servicio social',
        descripcion: `Terminó el periodo de <@${p._id}> (**${escapeMarkdown(nombre(p._id))}**) sin completar sus horas.`,
        campos: [
          horas.campo('📅 Periodo', `${horas.ddmmyyyy(p.inicio)} → ${horas.ddmmyyyy(p.fin)}`, false),
          horas.campo('⏱️ Acumulado', `**${horas.duracion(minutos * 60000)}** de ${cfg.metaServicioHoras}h`),
          horas.campo('⏳ Faltan', `**${horas.duracion((horas.META_MIN - minutos) * 60000)}**`),
        ],
      }, COLOR_ALERTA)],
    });
  }
}

// Cada tarea tiene su propio manejo de errores: si una falla, las demás siguen.
async function revisar() {
  if (corriendo || !guild()) return;
  corriendo = true;
  const hoy = horas.hoy();
  try {
    for (const [nombreTarea, tarea] of [
      ['aviso diario', avisoDiario], ['recordatorio de scrum', recordatorioScrum],
      ['reporte quincenal', reporteQuincenal], ['fin de periodo', finDePeriodo],
    ]) {
      await tarea(hoy).catch((e) => console.error(`Error en ${nombreTarea}:`, e));
    }
  } finally {
    corriendo = false;
  }
}

function iniciar(c) {
  client = c;
  revisar();
  setInterval(revisar, 60_000);
}

module.exports = { iniciar, avisarAdmins };
