const { EmbedBuilder } = require('discord.js');
const horas = require('./horas');

// Color de la barra del embed según el rol de la persona consultada.
const COLORES = { SS: 0x2ecc71, Programador: 0x3498db, PM: 0x9b59b6 };
const COLOR_OTRO = 0x95a5a6;
const COLOR_BOT = 0x3498db; // mensajes de administración
const COLOR_ERROR = 0xe74c3c;
const COLOR_ALERTA = 0xe67e22; // aviso diario y fin de periodo sin completar

// datos = { titulo?, descripcion, campos?, pie? } (lo que devuelve horas.js)
function armarEmbed(datos, color) {
  const e = new EmbedBuilder().setColor(color).setDescription(datos.descripcion.slice(0, 4096)).setTimestamp();
  if (datos.titulo) e.setTitle(datos.titulo);
  if (datos.campos?.length) e.addFields(datos.campos);
  e.setFooter({ text: datos.pie ?? horas.PIE });
  return e;
}

// Une líneas sin pasar del límite de la descripción; si no caben todas, avisa cuántas faltan.
function lineasHasta(lineas, limite = 3900, extra = (n) => `_…y ${n} más_`) {
  const salida = [];
  let largo = 0;
  for (let k = 0; k < lineas.length; k += 1) {
    if (largo + lineas[k].length + 1 > limite) {
      salida.push(extra(lineas.length - k));
      break;
    }
    salida.push(lineas[k]);
    largo += lineas[k].length + 1;
  }
  return salida.join('\n');
}

module.exports = { COLORES, COLOR_OTRO, COLOR_BOT, COLOR_ERROR, COLOR_ALERTA, armarEmbed, lineasHasta };
