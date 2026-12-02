const { SlashCommandBuilder, ChannelType } = require('discord.js');
const cfg = require('./config');

const FECHA = 'Fecha dd/mm o dd/mm/yyyy (por defecto hoy)';

// Subcomandos dia / semana / mes. conUsuario agrega la persona a consultar.
function periodos(cmd, conUsuario) {
  const sub = (nombre, desc) => cmd.addSubcommand((s) => {
    s.setName(nombre).setDescription(desc);
    if (conUsuario) s.addUserOption((o) => o.setName('usuario').setDescription('Colaborador a consultar').setRequired(true));
    return s.addStringOption((o) => o.setName('fecha').setDescription(FECHA));
  });
  sub('dia', 'Sesiones de un día');
  sub('semana', 'Resumen de lunes a domingo de la semana de la fecha');
  sub('mes', 'Resumen del mes de la fecha');
  return cmd;
}

module.exports = [
  // ---------- Colaboradores ----------
  periodos(new SlashCommandBuilder().setName('mis-horas').setDescription('Tus horas en voz'), false),

  new SlashCommandBuilder().setName('servicio-social').setDescription(`Servicio social (meta de ${cfg.metaServicioHoras} horas)`)
    .addSubcommand((s) => s.setName('progreso').setDescription('(SS) Tu avance, lo que falta y los ajustes'))
    .addSubcommand((s) => s.setName('lista').setDescription('(ADMIN/PM) Avance de todos los SS'))
    .addSubcommand((s) => s.setName('ajustar').setDescription('(ADMIN) Sumar o restar horas de servicio social a un SS')
      .addUserOption((o) => o.setName('usuario').setDescription('Colaborador con rol SS').setRequired(true))
      .addIntegerOption((o) => o.setName('horas').setDescription('Horas (negativo para restar)').setRequired(true)
        .setMinValue(-cfg.metaServicioHoras).setMaxValue(cfg.metaServicioHoras))
      .addStringOption((o) => o.setName('motivo').setDescription('Motivo del ajuste').setRequired(true).setMaxLength(200))
      .addIntegerOption((o) => o.setName('minutos').setDescription('Minutos extra (negativo para restar)').setMinValue(-59).setMaxValue(59)))
    .addSubcommand((s) => s.setName('nombre').setDescription('(ADMIN) Nombre completo del SS para su constancia')
      .addUserOption((o) => o.setName('usuario').setDescription('Colaborador con rol SS').setRequired(true))
      .addStringOption((o) => o.setName('nombre').setDescription('Nombre completo').setRequired(true).setMaxLength(100)))
    .addSubcommand((s) => s.setName('constancia').setDescription('(ADMIN) Generar otra vez la constancia en PDF')
      .addUserOption((o) => o.setName('usuario').setDescription('SS que ya completó').setRequired(true))),

  // ---------- ADMIN / PM ----------
  periodos(new SlashCommandBuilder().setName('horas-de').setDescription('(ADMIN/PM) Horas en voz de un colaborador'), true),

  // ---------- Solo ADMIN ----------
  new SlashCommandBuilder().setName('canales').setDescription('(ADMIN) Canales de voz donde se cuentan las horas')
    .addSubcommand((s) => s.setName('agregar').setDescription('Agregar un canal de voz')
      .addChannelOption((o) => o.setName('canal').setDescription('Canal de voz (o pega su ID)').setRequired(true)
        .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)))
    .addSubcommand((s) => s.setName('quitar').setDescription('Quitar un canal de voz')
      .addChannelOption((o) => o.setName('canal').setDescription('Canal de voz (o pega su ID)').setRequired(true)
        .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)))
    .addSubcommand((s) => s.setName('lista').setDescription('Ver los canales que cuentan')),
  new SlashCommandBuilder().setName('youtube').setDescription('(ADMIN) Canales de YouTube cuyos videos nuevos se anuncian en noticias')
    .addSubcommand((s) => s.setName('agregar').setDescription('Agregar un canal de YouTube')
      .addStringOption((o) => o.setName('enlace').setDescription('Enlace del canal (youtube.com/@usuario o youtube.com/channel/UC…)').setRequired(true)))
    .addSubcommand((s) => s.setName('quitar').setDescription('Dejar de anunciar un canal')
      .addStringOption((o) => o.setName('enlace').setDescription('Enlace o ID del canal').setRequired(true)))
    .addSubcommand((s) => s.setName('lista').setDescription('Ver los canales que se anuncian')),
  new SlashCommandBuilder().setName('compartir').setDescription('(ADMIN) Publicar un enlace en noticias (por ejemplo, un post de LinkedIn)')
    .addStringOption((o) => o.setName('enlace').setDescription('Enlace a publicar').setRequired(true).setMaxLength(500))
    .addStringOption((o) => o.setName('mensaje').setDescription('Texto que acompaña al enlace').setMaxLength(1000)),
  new SlashCommandBuilder().setName('reporte-horas').setDescription('(ADMIN) Horas de la quincena en curso, con CSV'),
  new SlashCommandBuilder().setName('dias-inhabiles').setDescription('(ADMIN) Días sin recordatorio de scrum ni aviso de días sin registro')
    .addSubcommand((s) => s.setName('agregar').setDescription('Marcar un día inhábil')
      .addStringOption((o) => o.setName('fecha').setDescription('Fecha dd/mm o dd/mm/yyyy').setRequired(true))
      .addStringOption((o) => o.setName('motivo').setDescription('Motivo (festivo, vacaciones…)').setMaxLength(100)))
    .addSubcommand((s) => s.setName('quitar').setDescription('Quitar un día inhábil')
      .addStringOption((o) => o.setName('fecha').setDescription('Fecha dd/mm o dd/mm/yyyy').setRequired(true)))
    .addSubcommand((s) => s.setName('lista').setDescription('Ver los días inhábiles')),
  new SlashCommandBuilder().setName('periodo').setDescription('(ADMIN) Periodo de servicio social de cada SS')
    .addSubcommand((s) => s.setName('asignar').setDescription('Asignar o cambiar el periodo de un SS')
      .addUserOption((o) => o.setName('usuario').setDescription('Colaborador con rol SS').setRequired(true))
      .addStringOption((o) => o.setName('inicio').setDescription('Fecha de inicio dd/mm o dd/mm/yyyy').setRequired(true))
      .addStringOption((o) => o.setName('fin').setDescription('Fecha de fin dd/mm o dd/mm/yyyy').setRequired(true)))
    .addSubcommand((s) => s.setName('quitar').setDescription('Quitar el periodo de un SS')
      .addUserOption((o) => o.setName('usuario').setDescription('Colaborador').setRequired(true)))
    .addSubcommand((s) => s.setName('lista').setDescription('Ver los periodos de todos los SS')),
  new SlashCommandBuilder().setName('limpiar').setDescription('(ADMIN) Borrar TODOS los mensajes de un canal de texto')
    .addChannelOption((o) => o.setName('canal').setDescription('Canal a limpiar (por defecto, este canal)')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice)),
];
