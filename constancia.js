// Constancia en PDF al completar el servicio social.
const PDFDocument = require('pdfkit');
const cfg = require('./config');
const db = require('./db');
const horas = require('./horas');

const MAX_AJUSTES = 15;

// Inicio de un mes en CDMX (offset fijo).
const inicioDeMes = (y, m) => new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00.000${cfg.offsetUTC}`);

// Milisegundos por mes ('YYYY-MM'), partiendo las sesiones que cruzan de un mes a otro.
function horasPorMes(sesiones) {
  const meses = new Map();
  const ahora = new Date();
  for (const s of sesiones) {
    let desde = s.inicio;
    const hasta = s.fin ?? ahora;
    while (desde < hasta) {
      const clave = horas.fechaDe(desde).slice(0, 7);
      const [y, m] = clave.split('-').map(Number);
      const siguiente = m === 12 ? inicioDeMes(y + 1, 1) : inicioDeMes(y, m + 1);
      const corte = siguiente < hasta ? siguiente : hasta;
      meses.set(clave, (meses.get(clave) ?? 0) + (corte - desde));
      desde = corte;
    }
  }
  return [...meses.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mes, ms]) => ({ mes, minutos: Math.floor(ms / 60000) }));
}

function nombreMes(clave) {
  const [y, m] = clave.split('-').map(Number);
  const n = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('es-MX', { month: 'long', timeZone: 'UTC' });
  return `${n[0].toUpperCase()}${n.slice(1)} ${y}`;
}

const hm = (min) => horas.duracion(Math.abs(min) * 60000);

function pdf(d) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER', margins: { top: 72, bottom: 72, left: 72, right: 72 },
      info: { Title: `Constancia de servicio social - ${d.nombre}`, Author: 'GonGic' },
    });
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const izq = doc.page.margins.left;
    const ancho = doc.page.width - izq - doc.page.margins.right;
    // Fila de dos columnas: texto a la izquierda y valor a la derecha.
    const fila = (texto, valor, negrita = false) => {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
      const y = doc.y;
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(11);
      doc.text(texto, izq, y, { width: ancho - 140 });
      const alto = doc.y;
      doc.text(valor, izq + ancho - 140, y, { width: 140, align: 'right' });
      doc.y = Math.max(alto, doc.y) + 4;
    };

    doc.font('Helvetica-Bold').fontSize(18).text('CONSTANCIA DE SERVICIO SOCIAL', { align: 'center' });
    doc.moveDown(0.3).font('Helvetica').fontSize(11).fillColor('#555555')
      .text("Gon Dev's · Registro de horas GonGic", { align: 'center' }).fillColor('black');

    doc.moveDown(2).fontSize(12).font('Helvetica').text('Se hace constar que ', { continued: true })
      .font('Helvetica-Bold').text(d.nombre, { continued: true })
      .font('Helvetica').text(` completó la meta de ${cfg.metaServicioHoras} horas de servicio social, con un total registrado de `, { continued: true })
      .font('Helvetica-Bold').text(hm(d.total), { continued: true })
      .font('Helvetica').text(`, del ${d.inicio} al ${d.fin}.`);

    doc.moveDown(1.5).font('Helvetica-Bold').fontSize(13).text('Horas por mes', izq);
    doc.moveDown(0.5);
    for (const m of d.meses) fila(nombreMes(m.mes), hm(m.minutos));
    if (d.sumaAjustes) fila('Ajustes de ADMIN', `${d.sumaAjustes < 0 ? '- ' : '+ '}${hm(d.sumaAjustes)}`);
    doc.moveTo(izq, doc.y).lineTo(izq + ancho, doc.y).strokeColor('#999999').stroke();
    doc.y += 6;
    fila('Total', hm(d.total), true);

    if (d.ajustes.length) {
      doc.moveDown(1).font('Helvetica-Bold').fontSize(13).text('Ajustes', izq);
      doc.moveDown(0.5);
      const ultimos = d.ajustes.slice(-MAX_AJUSTES);
      if (d.ajustes.length > MAX_AJUSTES) fila(`…y ${d.ajustes.length - MAX_AJUSTES} ajustes anteriores`, '');
      for (const a of ultimos) fila(`${horas.fechaLarga(a.fecha)} · ${a.motivo}`, `${a.minutos < 0 ? '- ' : '+ '}${hm(a.minutos)}`);
    }

    // Firma: si no cabe en esta hoja, va en una nueva.
    if (doc.y > doc.page.height - doc.page.margins.bottom - 150) doc.addPage();
    doc.y += 80;
    const linea = 240;
    doc.moveTo(izq + (ancho - linea) / 2, doc.y).lineTo(izq + (ancho + linea) / 2, doc.y).strokeColor('black').stroke();
    doc.y += 8;
    doc.font('Helvetica-Bold').fontSize(12).text(cfg.firmaConstancia, izq, doc.y, { width: ancho, align: 'center' });
    doc.moveDown(2).font('Helvetica').fontSize(9).fillColor('#777777')
      .text(`Emitida el ${d.emitida}`, izq, doc.y, { width: ancho, align: 'center' });
    doc.end();
  });
}

// Genera la constancia de un SS que ya completó. Devuelve { archivo: { attachment, name }, faltaNombre }.
async function generarConstancia(userId, nombreDiscord) {
  const [nombre, sesiones, ajustes, hechos] = await Promise.all([
    db.nombreDe(userId), db.sesionesDe(userId), db.ajustesDe(userId), db.completados([userId]),
  ]);
  const meses = horasPorMes(sesiones);
  const sumaAjustes = ajustes.reduce((s, a) => s + a.minutos, 0);
  const total = Math.max(0, meses.reduce((s, m) => s + m.minutos, 0) + sumaAjustes);
  const completado = hechos.get(userId) ?? new Date();
  const datos = {
    nombre: nombre ?? nombreDiscord,
    inicio: sesiones.length ? horas.fechaLarga(sesiones[0].inicio) : horas.fechaLarga(completado),
    fin: horas.fechaLarga(completado),
    total, meses, sumaAjustes, ajustes,
    emitida: horas.fechaLarga(new Date()),
  };
  const slug = datos.nombre.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || userId;
  return { archivo: { attachment: await pdf(datos), name: `constancia-servicio-social-${slug}.pdf` }, faltaNombre: !nombre };
}

module.exports = { generarConstancia, horasPorMes };
