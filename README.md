# Dictamia

Informes sociales con dictado por voz. `backend/` (Go, solo biblioteca estándar) · `frontend/` (React + TypeScript + Vite) · `tools/` (genera el catálogo desde los 15 Word) · `e2e/` (prueba en navegador real).

## Variables de entorno del backend (Render → Environment)

| Nombre | Obligatoria | Qué poner |
|---|---|---|
| `OPENAI_API_KEY` | Sí* | Tu clave de OpenAI |
| `SESSION_SECRET` | Sí | Cadena aleatoria de 32+ caracteres (firma las sesiones) |
| `AUTH_USERS` | Sí | `correo:hash;correo2:hash2`. El hash sale de `cd backend && go run ./cmd/hashpw` |
| `ALLOWED_ORIGINS` | Sí | Dirección exacta del frontend, sin barra final (varias, separadas por coma) |
| `OPENAI_MODEL` | No | Redacción y preguntas (viene `gpt-4o-mini`; verifica el modelo vigente) |
| `OPENAI_TRANSCRIBE_MODEL` | No | Transcripción (viene `gpt-4o-transcribe`) |
| `RATE_LIMIT_PER_MIN` | No | Solicitudes por minuto y por IP (viene 30 en `render.yaml`) |
| `COOKIE_SECURE` | No | `true` en Render; `false` solo en local sin https |
| `DEMO_MODE` | No | `true` = respuestas simuladas marcadas como demostración, sin gastar OpenAI. Entonces `OPENAI_API_KEY` no hace falta |

`PORT` lo pone Render. *No se exige en modo demostración.

Frontend: `VITE_API_URL` = dirección del backend. **No lleva ningún secreto.**

## Arrancar en local

```
cd backend && cp .env.example .env     # llena SESSION_SECRET, AUTH_USERS, etc.
export $(grep -v '^#' .env | xargs) && go run .
cd ../frontend && cp .env.example .env && npm install && npm run dev      # abre con Chrome/Edge
```

## Plantillas

`tools/build_templates.py <carpeta con los 15 .docx>` lee los Word base y regenera `backend/templates/templates.json` y copia los `.docx`. El catálogo (id estable, versión `1.0`, secciones, indicaciones «Qué incluir», fichas y tablas) lo sirve el backend; la guía de dictado, el Word base, lo que se envía al modelo y el Word final salen de esa misma definición.

## Pruebas

```
cd backend  && go vet ./... && go test -race ./...
cd frontend && npx tsc --noEmit && npm test
bash e2e/start.sh && python3 e2e/e2e.py            # Chromium real, escritorio y móvil, micrófono simulado
```

## Estado y límites conocidos

- Los informes se guardan **en el navegador** de cada usuaria (no hay base de datos ni migraciones todavía): sin respaldo, ni acceso desde otro equipo.
- La transcripción no conserva el audio en el servidor; el audio vive en memoria del navegador mientras se transcribe o reintenta.
- Los anexos son fotos PNG/JPG de hasta 4 MB y también se guardan en el navegador.
- Probado con OpenAI **simulado**; falta una prueba con clave real.
- Si el frontend y el backend están en dominios distintos, algunos navegadores bloquean las cookies de terceros: lo ideal es servirlos bajo el mismo dominio (`app.` y `api.`).
- Antes de usar casos reales: confirma con la institución el envío de datos a OpenAI y pon un límite de gasto en OpenAI.
