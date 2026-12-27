# Modo temporal (sin base de datos)

Render: Root `backend`, Docker, Dockerfile `./Dockerfile`, health `/healthz`. Variables: OPENAI_API_KEY, OPENAI_MODEL, OPENAI_TRANSCRIBE_MODEL, ALLOWED_ORIGINS, OPEN_ACCESS=true (con false: SESSION_SECRET y AUTH_USERS). PORT lo define Render.

Vercel: preset Vite, Root `frontend`, `npm ci`, `npm run build`, salida `dist`, VITE_API_URL=URL HTTPS de Render.

Después: abrir /healthz, generar un informe ficticio, descargar el Word y recargar (debe quedar vacío). La transcripción y redacción reales requieren una clave de OpenAI.
