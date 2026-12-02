# GonGic — Bot de registro de horas para Discord

Bot del servidor **Gon Dev's** (el mismo de Gon Coins) del profesor Gon161. Registra las horas en voz de los colaboradores.

## Cómo trabajar en este proyecto
- Responder siempre en **español**.
- **Preguntar antes de programar**: proponer el diseño, esperar aprobación y luego implementar.
- Implementar solo lo que se pide, sin agregar funciones extra.

## Stack
- Node.js 20+ (CommonJS), sin TypeScript. `discord.js` v14 (comandos por servidor) y `mongodb` v7 sobre MongoDB Atlas (base `gongic`).
- Arranque en local: `npm start` → `node --env-file=.env index.js`. En el hosting: `node index.js` con Node 24. Variables: `DISCORD_TOKEN`, `GUILD_ID`, `CANAL_AVISOS_ID` (aviso a ADMIN cuando un SS completa), `MONGODB_URI`, `MONGODB_DB` (default `gongic`).
- Intents: Guilds, GuildMembers (**Server Members Intent** en el portal), GuildVoiceStates y GuildMessages (no privilegiado; solo para saber quién publicó en #update-scrum, sin leer el texto).
- Dependencias: `discord.js`, `mongodb` y `pdfkit` (constancia en PDF).
- DNS: `db.conectar()` siempre usa `1.1.1.1` y `8.8.8.8` para resolver el SRV de Atlas.

## Estructura
| Archivo | Responsabilidad |
|---|---|
| `index.js` | Cliente, evento de voz (cola en orden por usuario), registro de scrum, sincronización al encender, aviso de meta del SS y comandos |
| `avisos.js` | Tareas programadas (revisión cada minuto): aviso diario, recordatorio de scrum, reporte quincenal y fin de periodo; `avisarAdmins` (privado a cada ADMIN) |
| `reporte.js` | Quincenas, datos por colaborador, CSV y embed del reporte |
| `constancia.js` | PDF de la constancia con `pdfkit` (horas por mes, ajustes y firma) |
| `embeds.js` | `armarEmbed`, colores y `lineasHasta` (recorta listas largas) |
| `youtube.js` | Feed público de YouTube (sin API key), resolución de `@usuario` a ID de canal y anuncio de videos nuevos en noticias |
| `comandos.js` | `/mis-horas`, `/servicio-social`, `/horas-de`, `/canales`, `/youtube`, `/compartir`, `/reporte-horas`, `/dias-inhabiles`, `/periodo` y `/limpiar` |
| `db.js` | Conexión, sesiones, totales y ajustes del servicio social, canales, scrum, días inhábiles, nombres, periodos y marcas de envío |
| `horas.js` | Fechas de CDMX (`-06:00` fijo), lectura de `dd/mm[/yyyy]`, recorte por día y textos (incluido el servicio social) |
| `roles.js` | Detección de roles normalizando nombres (sin emojis, espacios, acentos ni mayúsculas) |
| `config.js` | Roles, permisos de consulta, meta del servicio social, canal de scrum, horarios, firma y zona horaria |

## Reglas de negocio (aprobadas)
- **Colaboradores:** `SS` (servicio social) y empleados `Programador` y `PM`. Quien tenga SS y otro rol se trata como SS. Solo cuentan los canales agregados con `/canales` (solo ADMIN, guardados en Mongo).
- **Sesión:** abre al entrar a un canal que cuenta y cierra al salir. Moverse entre canales que cuentan no la corta (se muestra el canal inicial). Sin pausas: silenciado o ensordecido cuenta.
- **Medianoche:** la sesión se parte; cada día suma su parte. El tramo cortado muestra `00:00` de inicio o `23:59` de fin.
- **Bot apagado:** al encender, quien sigue en voz continúa su sesión (se cuenta el hueco). Quien ya no está se cierra a la hora de encendido. Quien está sin sesión abierta recibe una desde ese momento.
- **`/mis-horas dia|semana|mes [fecha]`** (efímero, en **embed**): color por rol de la persona consultada (SS verde, Programador azul, PM morado). Título con emoji (🕒 día, 📆 semana, 🗓️ mes). Pie común `GonGic · Zona horaria MX` (`horas.PIE`). Si es SS, se agrega el campo 🎓 Servicio social con barra de 10 bloques (▰▱), porcentaje, acumulado y lo que falta. `horas.js` devuelve `{ titulo, descripcion, campos, pie }` e `index.js` arma el embed.
  - `dia`: sesiones con inicio, fin ("en curso" si sigue abierta) y tiempo activo; total, sesiones y zona horaria. Sin datos: "No hay registro para ese día".
  - `semana`: lunes a domingo de la semana de la fecha; días vacíos "Sin actividad"; total semanal.
  - `mes`: todos los días del mes de la fecha (vacíos "Sin actividad"); total, días con actividad y promedio entre los días con actividad.
  - Fecha `dd/mm` o `dd/mm/yyyy`; sin fecha hoy, sin año el actual.
- **`/horas-de`:** igual que `/mis-horas`, sobre otro colaborador. ADMIN ve a SS, Programador y PM; PM ve a SS y Programador (`config.consultas`).
- **Servicio social (SS):**
  - Meta de 480 h (`config.metaServicioHoras`). Acumulado = todas las sesiones (las abiertas hasta ahora) + ajustes, nunca negativo. Al pasarla se marca completado y se sigue registrando.
  - `/mis-horas` y `/horas-de` agregan al final `Servicio social: X / 480h (N%) · Faltan Y` si la persona es SS.
  - `/servicio-social progreso` (SS): acumulado, faltante, primera sesión, fecha de completado y ajustes.
  - `/servicio-social lista` (ADMIN y PM): todos los SS en **orden alfabético** (no es una competencia: sin medallas ni lugares), cada uno con su barra, porcentaje, acumulado y lo que falta; campos de completados y en servicio.
  - `/servicio-social ajustar usuario horas motivo [minutos]` (solo ADMIN): con negativos para restar; se rechaza si deja el total bajo 0. Los ajustes **solo** cuentan para el servicio, no en día/semana/mes.
  - Aviso al completar (DM al SS y mensaje en `CANAL_AVISOS_ID`, ambos con la **constancia en PDF** adjunta, y privado a cada ADMIN "✅ Fulano completó su servicio social: X h"), una sola vez gracias a `servicio_social`. Se revisa al cerrar sesión, al ajustar y cada minuto para sesiones abiertas. Si un ajuste lo baja de la meta, se borra la marca y se volverá a avisar. Si la constancia falla, los avisos salen sin ella.
  - **Constancia (PDF):** nombre completo (`nombres_ss`, lo registra ADMIN con `/servicio-social nombre usuario nombre`; si no hay, usa el de Discord y el aviso del canal lo indica), fecha de la primera sesión y de completado, total, horas por mes (las sesiones que cruzan de mes se parten), suma y lista de ajustes (últimos 15) y firma de `config.firmaConstancia`. El total es la suma de los meses más los ajustes. `/servicio-social constancia usuario` (ADMIN) la genera otra vez, solo si ya completó.
  - **Periodo de servicio** (`/periodo asignar usuario inicio fin | quitar usuario | lista`, solo ADMIN): fechas de inicio y fin por SS (`periodos_servicio`). Solo controla avisos: las horas se cuentan aunque esté fuera de su periodo. Sin periodo no entra en el aviso diario.
  - **Fin de periodo:** al empezar el día siguiente a su fecha de fin, si no completó, privado a cada ADMIN con acumulado y lo que falta. Una vez por periodo (`avisoFin`); reasignar el periodo borra la marca. Si ya completó, no se avisa (ya salió el aviso de completado). Si el bot estaba apagado, avisa al encender.
- Programador y PM: sin meta.
- **Tareas programadas** (`avisos.js`, hora de CDMX, `config.horarios`). Cada envío se controla con una marca en `estado` para no repetirse; si el bot estaba apagado, se hace al encender.
  - **Aviso diario** (lun-vie, 09:00) en `CANAL_AVISOS_ID`: revisa el día hábil anterior (el lunes revisa el viernes). Si ese día es inhábil, no revisa. Solo SS con periodo vigente ese día y sin completar. Un solo mensaje con dos campos: "Sin horas registradas" (0 sesiones ese día; los ajustes no cuentan) y "Sin update de scrum". Si todos cumplieron, no publica. Marca `aviso_diario` = día revisado (se toma antes de enviar).
  - **Recordatorio de scrum** (lun-vie no inhábiles, 18:00) en #update-scrum (`config.canalScrumId`), mencionando al rol SS. El rol no es mencionable: notifica porque el bot tiene "Mencionar a todos" en ese canal. Marca `recordatorio_scrum`.
  - **Registro de scrum:** cualquier mensaje de un colaborador en #update-scrum o sus hilos, durante el día (hasta las 23:59), cuenta como update de ese día. Solo se guarda quién y qué día (`scrum`).
  - **Reporte quincenal** (días 1 y 16, 09:00) por privado a cada ADMIN: quincena anterior (1-15 o 16-fin de mes) con embed y CSV (`horas-AAAA-MM-DD_AAAA-MM-DD.csv`, con BOM). Por colaborador: tiempo, días con actividad y promedio; si es SS, acumulado, %, falta, periodo, días hábiles sin registro (dentro de su periodo y sin inhábiles; vacío si no tiene periodo) y updates de scrum. Solo miembros actuales con rol. Marca `reporte_quincenal` = inicio de la quincena, solo si le llegó a algún ADMIN; si no, reintenta cada hora. `/reporte-horas` (ADMIN) muestra la quincena en curso en privado (hasta hoy; los días sin registro solo cuentan días terminados).
- **Días inhábiles** (`/dias-inhabiles agregar fecha [motivo] | quitar fecha | lista`, solo ADMIN, `dias_inhabiles`): sin recordatorio de scrum ni aviso diario, y no cuentan como día sin registro en el reporte. La lista muestra desde hace 31 días.
- **Videos de YouTube en noticias** (`/youtube agregar enlace | quitar enlace | lista`, solo ADMIN, `youtube_canales`): acepta `youtube.com/@usuario`, `youtube.com/channel/UC…` o el ID. Cada `config.youtube.cadaMinutos` (10) lee el feed público de cada canal y publica en `config.canalNoticiasId` (『noticias』, el mismo de Gon Coins) cada video publicado **después** de agregar el canal (`agregadoEn`), así que los anteriores no salen de golpe. Incluye Shorts (el feed no los distingue). Mensaje de texto (no embed) para que Discord muestre el reproductor, mencionando a Cuatrimestre y Semestre (`config.rolesAlumnos`, `roles.mencionAlumnos`; los roles no son mencionables, pero GonGic tiene "Mencionar a todos" en noticias): "🎬 **¡Nuevo video en YouTube!** / **Canal** subió: **Título** / enlace". Cada video se marca en `youtube_videos` antes de publicarse: nunca se repite. Se usa `node:https` con `maxHeaderSize` grande porque `fetch` falla con los encabezados de YouTube (`UND_ERR_HEADERS_OVERFLOW`), y galletas de consentimiento para evitar la página de cookies.
- **`/compartir enlace [mensaje]`** (solo ADMIN): publica el enlace en noticias, mencionando a Cuatrimestre y Semestre. Si es de `linkedin.com` o `lnkd.in` el título es "💼 **¡Nueva publicación en LinkedIn!**", si no "📢 **¡Nueva publicación!**", luego el mensaje (opcional) y el enlace para que Discord muestre la vista previa. LinkedIn no es automático: no tiene feed público de perfiles personales y su API solo da acceso a páginas de empresa con aprobación.
- **`/limpiar [canal]`** (solo ADMIN): borra todos los mensajes de un canal de texto, anuncios o chat de voz (por defecto el actual), incluidos los fijados. Pide confirmación con botón (expira en 2 min). Borra en bloque los de menos de 14 días y uno por uno los más viejos; el canal no se recrea (mismo ID). Muestra avance cada 10 s, y si el mensaje privado ya expiró (15 min) avisa por DM. Si una vuelta no logra borrar nada, se detiene. Requiere que el bot tenga Ver canal, Leer el historial y Gestionar mensajes en ese canal.
- Duraciones: `53m`, `8h 5m`, `11h` (minutos truncados, sumando milisegundos).
- **Todas las respuestas y avisos son embeds** (`armarEmbed` en `embeds.js` a partir de `{ titulo?, descripcion, campos?, pie? }` de `horas.js`; si no hay `pie`, usa `horas.PIE`). Estilo (rama `rediseno`): títulos con emoji, datos clave en **campos** lado a lado (totales, sesiones, días con actividad, promedio, acumulado, faltan, inicio) y barras ▰▱ (`horas.barra`).
  - Día: cada sesión `🎙️ Sesión N · canal` y `🟢 inicio → 🔴 fin (o ⏳ en curso) ⏱️ tiempo`.
  - Semana: una línea por día con barra relativa al día con más horas; vacíos `Sin actividad`.
  - Mes: dos columnas (1-15 y 16-fin) con el tiempo de cada día; vacíos `Sin actividad`.
  - Colores: por rol en horas y progreso, verde SS en lista/ajuste/avisos, azul en `/canales` y `/limpiar`, rojo en errores (`⚠️ …`). Los ajustes en `/servicio-social progreso` muestran los últimos 10 (un campo admite 1,024 caracteres).

## Colecciones
| Colección | Contenido |
|---|---|
| `sesiones` | `userId`, `canalId`, `canalNombre` (canal inicial), `inicio`, `fin` (null si abierta), `abierta: true` mientras sigue. Índice único parcial: una abierta por usuario |
| `canales` | `_id` = ID del canal de voz, `nombre`, `agregadoPor`, `agregadoEn` |
| `ajustes_servicio` | `userId`, `minutos` (con signo), `motivo`, `adminId`, `fecha` |
| `servicio_social` | `_id` = userId, `completadoEn`. Evita repetir el aviso de meta |
| `periodos_servicio` | `_id` = userId, `inicio` y `fin` (`YYYY-MM-DD`), `asignadoPor`, `asignadoEn`, `avisoFin` (ya se avisó el fin) |
| `scrum` | `_id` = `userId:YYYY-MM-DD`, `userId`, `fecha`, `primera` (hora del primer mensaje). Sin texto |
| `dias_inhabiles` | `_id` = `YYYY-MM-DD`, `motivo`, `adminId`, `agregadoEn` |
| `nombres_ss` | `_id` = userId, `nombre` completo para la constancia, `adminId`, `fecha` |
| `estado` | Marcas de envío: `aviso_diario`, `recordatorio_scrum` y `reporte_quincenal` (campo `ultimo`) |
| `youtube_canales` | `_id` = ID del canal (UC…), `nombre`, `agregadoPor`, `agregadoEn` (desde cuándo se anuncian videos) |
| `youtube_videos` | `_id` = ID del video ya anunciado, `canalId`, `titulo`, `publicado`, `anunciadoEn` |

## Pruebas
- Seguimiento: se probó con scripts el cálculo de quincenas, la constancia en PDF (con datos inventados, incluida una sesión que cruza de mes) y el reporte quincenal con datos reales en modo lectura. El aviso diario, el recordatorio de scrum y el fin de periodo no se probaron contra Discord.
- Se probaron con un script la lectura de fechas, el lunes de la semana, el corte de medianoche, los textos de día, semana, mes y servicio social, y los permisos de `/horas-de`. No se probó contra Discord ni Atlas.

## Hosting y despliegue
- **Hosting:** paquete pagado de **bot-hosting.net** (2 bots), desplegado desde el repositorio de GitHub. No tiene SSH. Las variables de entorno se cargan en el panel; el `.env` solo se usa en local y nunca se sube.
- **Despliegue automático:** `.github/workflows/deploy.yml` (el mismo de Gon Coins) se ejecuta al fusionar un PR a `main`, o a mano desde Actions.
  - `check`: `npm ci --omit=dev` y revisión de sintaxis de los `.js` con Node 24.
  - `deploy`: `POST https://bot-hosting.net/api/v1/deployments/<ID>/sync` y luego lee `/logs` hasta dos lecturas seguidas en `running` (máximo 10). El sync no enciende un bot apagado.
- **Secrets de GitHub** (environment `production`): `BOT_HOSTING_API_KEY` (`deployments:write` y `deployments:read`) y `BOT_HOSTING_DEPLOYMENT_ID`.
