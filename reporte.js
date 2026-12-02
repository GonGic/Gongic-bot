// Reporte quincenal de horas: periodos del 1 al 15 y del 16 a fin de mes, con embed de resumen y CSV.
const { escapeMarkdown } = require('discord.js');
const db = require('./db');
const roles = require('./roles');
const horas = require('./horas');
const { lineasHasta } = require('./embeds');

const ORDEN_TIPO = { SS: 0, PM: 1, Programador: 2 };

function ultimoDiaDelMes(fecha) {
  const [y, m] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// Quincena en la que cae la fecha: { inicio, fin }.
function quincenaDe(fecha) {
  const mes = fecha.slice(0, 8);
  return Number(fecha.slice(8, 10)) <= 15
    ? { inicio: `${mes}01`, fin: `${mes}15` }
    : { inicio: `${mes}16`, fin: ultimoDiaDelMes(fecha) };
}

// La última quincena que ya terminó.
const quincenaAnterior = (fecha) => quincenaDe(horas.sumarDias(quincenaDe(fecha).inicio, -1));

const hm = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

// Datos de cada colaborador (miembros actuales con rol SS, Programador o PM) en la quincena q.
// En la quincena en curso cuenta hasta hoy, y los "días sin registro" solo cuentan días ya terminados.
async function datosQuincena(guild, q) {
  const hoy = horas.hoy();
  const hasta = q.fin < hoy ? q.fin : hoy;
  const fechas = horas.rango(q.inicio, hasta);
  const terminados = fechas.filter((f) => f < hoy);
  const miembros = [...guild.members.cache.filter((m) => !m.user.bot && roles.esColaborador(m)).values()];
  const ssIds = miembros.filter((m) => roles.esSS(m)).map((m) => m.id);
  const [totales, periodos, inhabiles, scrum] = await Promise.all([
    db.totalesServicio(ssIds), db.periodos(ssIds), db.inhabilesEntre(q.inicio, q.fin), db.scrumEntre(q.inicio, q.fin),
  ]);

  const filas = [];
  for (const m of miembros) {
    const dias = await horas.totalesPorDia(m.id, fechas);
    const minutos = Math.floor(dias.reduce((s, d) => s + d.ms, 0) / 60000);
    const conHoras = new Set(dias.filter((d) => d.sesiones).map((d) => d.fecha));
    const fila = {
      id: m.id, nombre: m.displayName, usuario: m.user.username, tipo: roles.tipo(m),
      minutos, activos: conHoras.size, promedio: conHoras.size ? Math.floor(minutos / conHoras.size) : 0,
    };
    if (fila.tipo === 'SS') {
      const p = periodos.get(m.id);
      // Días sin registro: hábiles, dentro de su periodo y sin horas. Sin periodo no se vigila.
      const vigilados = p ? terminados.filter((f) => horas.esHabil(f, inhabiles) && f >= p.inicio && f <= p.fin) : [];
      Object.assign(fila, {
        acumulado: totales.get(m.id).minutos,
        periodo: p ? `${horas.ddmmyyyy(p.inicio)} - ${horas.ddmmyyyy(p.fin)}` : '',
        sinRegistro: p ? vigilados.filter((f) => !conHoras.has(f)).length : null,
        scrum: fechas.filter((f) => scrum.has(`${m.id}:${f}`)).length,
      });
    }
    filas.push(fila);
  }
  filas.sort((a, b) => ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
  return { inicio: q.inicio, fin: q.fin, hasta, enCurso: q.fin >= hoy, filas };
}

// Celda de CSV: comillas si hace falta, y un apóstrofo si empieza como fórmula (=, +, -, @).
function celda(v) {
  let s = String(v ?? '');
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(d) {
  const encabezado = [
    'Nombre', 'Usuario', 'Tipo', 'Tiempo (h:mm)', 'Minutos', 'Días con actividad', 'Promedio por día (h:mm)',
    'Servicio acumulado (h:mm)', 'Avance servicio (%)', 'Falta (h:mm)', 'Periodo', 'Días hábiles sin registro', 'Updates de scrum',
  ];
  const filas = d.filas.map((f) => {
    const base = [f.nombre, f.usuario, f.tipo, hm(f.minutos), f.minutos, f.activos, hm(f.promedio)];
    if (f.tipo !== 'SS') return [...base, '', '', '', '', '', ''];
    return [
      ...base, hm(f.acumulado), Math.min(100, Math.floor((f.acumulado / horas.META_MIN) * 100)),
      hm(Math.max(0, horas.META_MIN - f.acumulado)), f.periodo || 'Sin periodo', f.sinRegistro ?? '', f.scrum,
    ];
  });
  // BOM para que Excel lea bien los acentos.
  return Buffer.from(`﻿${[encabezado, ...filas].map((r) => r.map(celda).join(',')).join('\r\n')}`, 'utf8');
}

const nombreArchivo = (d) => `horas-${d.inicio}_${d.hasta}.csv`;

function textoQuincena(d) {
  const total = d.filas.reduce((s, f) => s + f.minutos, 0);
  const ss = d.filas.filter((f) => f.tipo === 'SS');
  const hechos = ss.filter((f) => f.acumulado >= horas.META_MIN).length;
  const lineas = d.filas.map((f) => {
    const dias = `${f.activos} ${f.activos === 1 ? 'día' : 'días'}`;
    const aviso = f.sinRegistro ? ` · ⚠️ ${f.sinRegistro} sin registro` : '';
    return `👤 **${escapeMarkdown(f.nombre)}** · ${f.tipo} · ${horas.duracion(f.minutos * 60000)} · ${dias}${aviso}`;
  });
  return {
    titulo: d.enCurso ? '📊 Horas de la quincena en curso' : '📊 Reporte quincenal de horas',
    descripcion: [
      `Del **${horas.ddmmyyyy(d.inicio)}** al **${horas.ddmmyyyy(d.hasta)}**`,
      '',
      lineas.length ? lineasHasta(lineas, 3800, (n) => `_…y ${n} más en el CSV_`) : '💤 No hay colaboradores.',
    ].join('\n'),
    campos: [
      horas.campo('👥 Colaboradores', `**${d.filas.length}**`),
      horas.campo('⏱️ Horas totales', `**${horas.duracion(total * 60000)}**`),
      horas.campo('🎓 SS completados', `**${hechos}** de ${ss.length}`),
    ],
    pie: `El detalle completo va en el CSV · ${horas.PIE}`,
  };
}

module.exports = { quincenaDe, quincenaAnterior, datosQuincena, csv, nombreArchivo, textoQuincena };
