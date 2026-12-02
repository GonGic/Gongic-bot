// Anuncia en noticias los videos nuevos de los canales de YouTube agregados con /youtube.
// Lee el feed público de cada canal (sin API key) cada config.youtube.cadaMinutos minutos.
const https = require('node:https');
const { escapeMarkdown } = require('discord.js');
const cfg = require('./config');
const db = require('./db');
const roles = require('./roles');

const ID_CANAL = /^UC[\w-]{22}$/;
// Galletas de consentimiento: sin ellas, desde algunos países YouTube responde con su página de cookies.
const CABECERAS = { 'User-Agent': 'Mozilla/5.0 (GonGic Discord bot)', Cookie: 'SOCS=CAI; CONSENT=YES+1' };

let client;
let corriendo = false;

// GET con node:https: las páginas de YouTube mandan encabezados más grandes de lo que acepta fetch.
// Devuelve { ok, status, texto }. Sigue hasta 3 redirecciones.
function obtener(url, saltos = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: CABECERAS, maxHeaderSize: 256 * 1024, timeout: 15_000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && saltos > 0) {
        res.resume();
        resolve(obtener(new URL(res.headers.location, url).href, saltos - 1));
        return;
      }
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, texto: Buffer.concat(partes).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`Tiempo agotado: ${url}`)));
    req.on('error', reject);
  });
}

const decodificar = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&');

// Lee el feed: { nombre, videos: [{ id, titulo, publicado }] } del más viejo al más nuevo.
async function leerFeed(canalId) {
  const r = await obtener(`https://www.youtube.com/feeds/videos.xml?channel_id=${canalId}`);
  if (!r.ok) throw new Error(`El feed de ${canalId} respondió ${r.status}`);
  const xml = r.texto;
  const nombre = decodificar(xml.match(/<title>([^<]*)<\/title>/)?.[1] ?? canalId);
  const videos = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1],
    titulo: decodificar(e.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''),
    publicado: new Date(e.match(/<published>([^<]+)<\/published>/)?.[1]),
  })).filter((v) => v.id && !Number.isNaN(v.publicado.getTime()));
  return { nombre, videos: videos.sort((a, b) => a.publicado - b.publicado) };
}

// Acepta el ID (UC…), youtube.com/channel/UC… o youtube.com/@usuario. Devuelve el ID o null.
async function resolverCanal(texto) {
  const t = texto.trim();
  if (ID_CANAL.test(t)) return t;
  const directo = t.match(/youtube\.com\/channel\/(UC[\w-]{22})/);
  if (directo) return directo[1];
  const usuario = t.match(/(?:youtube\.com\/)?(@[\w.-]+)/);
  if (!usuario) return null;
  const r = await obtener(`https://www.youtube.com/${usuario[1]}`).catch(() => null);
  if (!r?.ok) return null;
  const html = r.texto;
  return html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1]
    ?? html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? null;
}

const textoVideo = (nombreCanal, v) => `🎬 **¡Nuevo video en YouTube!**\n**${escapeMarkdown(nombreCanal)}** subió: **${escapeMarkdown(v.titulo)}**\nhttps://www.youtube.com/watch?v=${v.id}`;

// Revisa todos los canales. Cada video se marca en Mongo antes de anunciarse, así que nunca se repite.
// Solo se anuncian los publicados después de agregar el canal (los anteriores no se publican de golpe).
async function revisar() {
  if (corriendo) return;
  corriendo = true;
  try {
    const noticias = await client.channels.fetch(cfg.canalNoticiasId).catch(() => null);
    if (!noticias) return;
    for (const canal of await db.canalesYoutube()) {
      try {
        const { nombre, videos } = await leerFeed(canal._id);
        for (const v of videos) {
          if (v.publicado <= canal.agregadoEn) continue;
          if (!(await db.marcarVideo(v.id, canal._id, v.titulo, v.publicado))) continue;
          const alumnos = roles.mencionAlumnos(noticias.guild);
          await noticias.send({ content: [alumnos.texto, textoVideo(nombre, v)].filter(Boolean).join('\n'), allowedMentions: { roles: alumnos.ids } });
        }
      } catch (e) {
        console.error(`Error al revisar el canal de YouTube ${canal._id}:`, e.message);
      }
    }
  } finally {
    corriendo = false;
  }
}

function iniciar(c) {
  client = c;
  revisar().catch((e) => console.error('Error al revisar YouTube:', e));
  setInterval(() => revisar().catch((e) => console.error('Error al revisar YouTube:', e)), cfg.youtube.cadaMinutos * 60_000);
}

module.exports = { iniciar, leerFeed, resolverCanal };
