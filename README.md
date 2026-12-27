# Dictamia

Informes sociales con dictado por voz. `backend/` (Go + PostgreSQL) · `frontend/` (React + TypeScript + Vite) · `tools/` (genera el catálogo desde los 15 Word) · `e2e/` (pruebas en navegador real).

## Variables de entorno del backend (Render → Environment)

| Nombre | Obligatoria | Qué poner |
|---|---|---|
| `DATABASE_URL` | Sí | Cadena de conexión de PostgreSQL. En Render la rellena `render.yaml` desde la base `dictamia-db` |
| `OPENAI_API_KEY` | Sí* | Tu clave de OpenAI |
| `ALLOWED_ORIGINS` | Sí | Dirección exacta del frontend, sin barra final (varias, separadas por coma) |
| `OPEN_ACCESS` | No | `true` = se entra directo, **sin login ni cookies**. Con `false` se exigen `SESSION_SECRET` y `AUTH_USERS` |
| `SESSION_SECRET` | Solo con login | Cadena aleatoria de 32+ caracteres |
| `AUTH_USERS` | Solo con login | `correo:hash;correo2:hash2` (el hash sale de `cd backend && go run ./cmd/hashpw`) |
| `OPENAI_MODEL` | No | Redacción y preguntas (viene `gpt-4o-mini`; verifica el modelo vigente) |
| `OPENAI_TRANSCRIBE_MODEL` | No | Transcripción (viene `gpt-4o-transcribe`) |
| `RATE_LIMIT_PER_MIN` | No | Solicitudes de IA por minuto y por IP (viene 30). El guardado automático tiene un margen 10 veces mayor |
| `RETENTION_DAYS` | No | `0` = no borrar nunca. Con un número, se eliminan por completo (informe, versiones, anexos) los informes sin cambios en ese plazo |
| `COOKIE_SECURE` | No | Solo con login: `true` en Render; `false` en local sin https |
| `DEMO_MODE` | No | `true` = respuestas simuladas marcadas como demostración; no hace falta `OPENAI_API_KEY` |

`PORT` lo pone Render. Frontend: `VITE_API_URL` = dirección del backend (**sin secretos**).
Las tablas se crean solas al arrancar (migraciones en `backend/migrations/`, con bloqueo para que dos instancias no choquen).

## ⚠️ Acceso directo (sin login)

Con `OPEN_ACCESS=true` **cualquier persona que conozca la dirección del sistema puede ver, editar y borrar todos los casos**, y gastar tu cuenta de OpenAI. `ALLOWED_ORIGINS` y el límite de solicitudes no equivalen a una contraseña. Úsalo solo en una red privada, en un entorno de pruebas o con datos ficticios, o protege la dirección por otro medio. Para volver a exigir login: `OPEN_ACCESS=false` + `SESSION_SECRET` + `AUTH_USERS` (el código y las pruebas siguen ahí).

## Qué se guarda y dónde

- **PostgreSQL:** casos, informes (cada guardado es una revisión; se conservan las últimas 30), y fotos de anexos (PNG/JPG, máx. 4 MB, 40 por informe).
- **Audio:** no se guarda en ningún lado del servidor; se envía a OpenAI para transcribir y se descarta. En el navegador vive en memoria mientras se transcribe o reintenta.
- **Eliminar un informe** borra de inmediato informe, versiones y anexos. `RETENTION_DAYS` lo hace automáticamente por antigüedad.
- **Navegador:** queda una copia local de seguridad para no perder cambios si se cae la conexión; se reenvía sola al volver.
- Cada guardado usa una revisión base: si el informe cambió desde otro equipo, la pantalla pregunta si usar la versión del servidor o guardar encima. Reintentar un guardado no duplica nada.
- El servidor impone las reglas importantes (estados permitidos, no editar un informe revisado sin reabrirlo, no revisar con pendientes, SAVRY solo con registro validado), no solo la pantalla.
- Los registros del servidor no incluyen textos de casos, correos ni cuerpos de error de OpenAI.

## Arrancar en local

```
cd backend && cp .env.example .env     # llena DATABASE_URL, OPENAI_API_KEY…
export $(grep -v '^#' .env | xargs) && go run .
cd ../frontend && cp .env.example .env && npm install && npm run dev      # abre con Chrome/Edge
```

Con tu clave real, comprueba que OpenAI responde como espera la aplicación (datos inventados):
`cd backend && OPENAI_API_KEY=... go run . smoke` → prueba preguntas, redacción y transcripción y dice qué falla.

## Plantillas

`python3 tools/build_templates.py <carpeta con los 15 .docx>` regenera `backend/templates/templates.json` y copia los `.docx`. Guía de dictado, Word base, mensaje al modelo y Word final salen de esa misma definición (id estable, versión `1.0`).

## Pruebas

```
bash e2e/test-backend.sh                # PostgreSQL de prueba + go vet + go test (añade -race si quieres)
cd frontend && npx tsc --noEmit && npm test
MODE=open  bash e2e/start.sh && python3 e2e/e2e_open.py   # Chromium real: acceso directo, otro equipo, fotos, eliminar
MODE=login bash e2e/start.sh && python3 e2e/e2e.py        # Chromium real: login, escritorio y móvil
```
(`e2e/pg.sh` levanta un PostgreSQL local de prueba en Ubuntu; con Docker basta `docker run -e POSTGRES_PASSWORD=… postgres`.)

## Límites conocidos

- Probado con OpenAI **simulado**; falta ejecutar `smoke` con clave real.
- Probado con Chromium y LibreOffice; faltan Safari/Firefox y Microsoft Word.
- Los 15 informes de referencia y el material «1.7» no estaban disponibles: las diferencias finas contra los originales quedan por revisar.
- Anexos: solo fotos. Los documentos (PDF, etc.) no se incorporan todavía.
- Antes de usar casos reales: confirma con la institución el envío de datos a OpenAI y pon un límite de gasto en tu cuenta de OpenAI.
