# ⏱️ GonGic — Guía de uso

GonGic registra **automáticamente** las horas de trabajo de **SS**, **Programadores** y **PM** cuando están en un canal de trabajo (como **OFICINA DE TRABAJO**). Entra al canal y empieza a contar; sal y se cierra tu sesión.

## 📋 Comandos para todos
- `/mis-horas dia` → tus sesiones de hoy: inicio, fin y tiempo activo
- `/mis-horas semana` → resumen de lunes a domingo con tu total
- `/mis-horas mes` → resumen día por día, total y promedio diario

📅 Para otra fecha usa `dd/mm` o `dd/mm/yyyy`. Ej.: `/mis-horas semana fecha:21/10`

## 🎓 Servicio Social (SS)
Tu meta es de **480 horas**. Todas tus horas en voz suman, y al llegar te llega un mensaje privado de felicitación 🎉 con tu **constancia en PDF**.
- `/servicio-social progreso` → horas que llevas, las que faltan y los ajustes de ADMIN
- `/mis-horas` también te muestra tu avance al final

📝 **Scrum diario:** de lunes a viernes publica tu update en **#update-scrum** (qué hiciste, qué harás y si tienes algún bloqueo). A las 18:00 el bot les recuerda; cuenta cualquier mensaje tuyo de ese día, hasta las 23:59.

📅 Durante tu periodo de servicio, ADMIN revisa cada día hábil que hayas registrado horas y publicado tu update.

Si te faltan horas por un error, avisa a ADMIN para que haga un ajuste.

## 💻 Programadores
Usan los comandos para todos, sin meta de horas. Sus horas las pueden ver su **PM** y **ADMIN**.

## 👀 Project Managers (PM)
Además de sus horas, pueden ver las de **Programadores** y **SS**:
- `/horas-de dia usuario:@persona` → sus sesiones del día
- `/horas-de semana usuario:@persona` → su resumen semanal
- `/horas-de mes usuario:@persona` → su resumen mensual
- `/servicio-social lista` → avance de todos los SS

Un PM no puede ver a otros PM; eso solo lo hace ADMIN.

## ⚠️ Reglas
- Solo cuentan los canales de trabajo autorizados.
- Silenciado o ensordecido **sí cuenta**, pero estar en el canal es tu compromiso de estar trabajando.
- Moverte entre canales de trabajo no corta tu sesión.
- Si una sesión pasa de medianoche, cada día suma su parte.
- Los ajustes de servicio social solo los hace **ADMIN**.
- Solo tú ves las respuestas de tus comandos.
