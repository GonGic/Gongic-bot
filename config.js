// Configuración de GonGic. Los canales de voz que cuentan se administran desde Discord con /canales.
module.exports = {
  // ---- Variables del archivo .env ----
  token: process.env.DISCORD_TOKEN,
  guildId: process.env.GUILD_ID,
  canalAvisosId: process.env.CANAL_AVISOS_ID, // canal de ADMIN donde se avisa cuando un SS completa su servicio
  mongoUri: process.env.MONGODB_URI,
  mongoDb: process.env.MONGODB_DB || 'gongic',

  // ---- Roles (se comparan sin emojis, espacios ni mayúsculas) ----
  // Quien tenga SS y además Programador o PM se trata como SS.
  rolesSS: ['SS'], // servicio social: tienen meta de horas
  rolesEmpleado: ['Programador', 'PM'], // empleados: sin meta
  rolesAdmin: ['ADMIN'], // administran /canales y los ajustes del servicio social
  // A quién puede ver cada rol con /horas-de (el tipo del colaborador es SS, Programador o PM).
  consultas: {
    ADMIN: ['SS', 'Programador', 'PM'],
    PM: ['SS', 'Programador'],
  },
  rolesListaSS: ['ADMIN', 'PM'], // pueden ver /servicio-social lista
  rolesAlumnos: ['Cuatrimestre', 'Semestre'], // se mencionan en los anuncios de YouTube y /compartir

  // ---- Servicio social ----
  metaServicioHoras: 480,

  // ---- Seguimiento (hora de CDMX, formato HH:MM) ----
  canalScrumId: '1524099382440628254', // #update-scrum: recordatorio diario y registro de quién publicó
  horarios: {
    avisoDiario: '09:00', // lun-vie: SS sin horas o sin scrum el día hábil anterior, en CANAL_AVISOS_ID
    reporteQuincenal: '09:00', // días 1 y 16: quincena anterior por privado a cada ADMIN
    recordatorioScrum: '18:00', // lun-vie (no inhábiles): recordatorio en #update-scrum
  },
  canalNoticiasId: '1284021721770229765', // 『noticias』: videos nuevos de YouTube y /compartir
  youtube: { cadaMinutos: 10 }, // cada cuánto se revisan los canales de YouTube agregados con /youtube
  firmaConstancia: 'Ing. Neri Alejandro Alvarez Esperon',

  zonaHoraria: 'America/Mexico_City',
  offsetUTC: '-06:00', // Ciudad de México ya no usa horario de verano
};
