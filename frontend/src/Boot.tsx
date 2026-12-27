import { useEffect, useState } from 'react';

const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '');

export function Loader({ title, detail }: { title: string; detail?: string }) {
  return <div className="loader" role="status">
    <div className="seal" aria-hidden><i /><i /><i /><svg viewBox="0 0 56 56"><path d="M28 1a27 27 0 1 1 0 54H4a3 3 0 0 1-3-3V28A27 27 0 0 1 28 1z" fill="#f5ecd7" /><path d="M19 15h9a13 13 0 0 1 0 26h-9z" fill="none" stroke="#0b1c33" strokeWidth="4" /><path d="M25 25v6M29 22v12M33 25v6" stroke="#a98a4b" strokeWidth="2" /></svg></div>
    <h2>{title}</h2>
    {detail && <p>{detail}</p>}
    <div className="wave" aria-hidden>{Array.from({ length: 15 }, (_, i) => <b key={i} style={{ animationDelay: `${i * 0.08}s` }} />)}</div>
  </div>;
}

/** Pantalla de arranque: consulta /healthz hasta que el servidor responde. */
export function Boot({ onDone }: { onDone: () => void }) {
  const [secs, setSecs] = useState(0);
  const [up, setUp] = useState(false);
  useEffect(() => {
    let alive = true, next: ReturnType<typeof setTimeout>, end: ReturnType<typeof setTimeout>;
    const ping = async () => {
      const ctl = new AbortController();
      const limit = setTimeout(() => ctl.abort(), 60000);
      // Cualquiera de las dos respuestas demuestra que el servidor está despierto (401 = pide iniciar sesión).
      const ok = await fetch(BASE + '/healthz', { signal: ctl.signal }).then(r => r.ok).catch(() => false)
        || await fetch(BASE + '/api/me', { credentials: 'include', signal: ctl.signal }).then(r => r.ok || r.status === 401).catch(() => false);
      clearTimeout(limit);
      if (!alive) return;
      if (ok) { setUp(true); end = setTimeout(onDone, 1100); } else next = setTimeout(ping, 2500);
    };
    void ping();
    const tick = setInterval(() => setSecs(s => s + 1), 1000);
    return () => { alive = false; clearTimeout(next); clearTimeout(end); clearInterval(tick); };
  }, []);
  const stage = up ? 2 : secs < 4 ? 0 : 1;
  return <div className="app boot">
    <div className="sky" aria-hidden><b /><b /><b /></div>
    <div className="boot-card">
      <Loader title="Dictamia" detail={up ? 'Todo listo. Entrando a tu espacio de trabajo.' : stage ? 'El servidor está despertando. Puede tardar alrededor de un minuto.' : 'Iniciando el sistema.'} />
      <div className="bar" role="progressbar" aria-label="Arranque" aria-valuemin={0} aria-valuemax={100} aria-valuenow={up ? 100 : Math.round(Math.min(92, secs * 1.5 + 8))}><span style={{ width: `${up ? 100 : Math.min(92, secs * 1.5 + 8)}%` }} /></div>
      <ol>{['Conectando con el servidor', 'Activando el servicio', 'Sistema listo'].map((s, i) => <li key={s} className={i < stage || up ? 'done' : i === stage ? 'now' : ''}>{s}</li>)}</ol>
      {!up && secs >= 45 && <p className="hint">Sin respuesta de {BASE || 'este mismo dominio'}. Revisa VITE_API_URL en Vercel y ALLOWED_ORIGINS en Render.</p>}
      {!up && secs >= 20 && <button onClick={onDone}>Continuar sin conexión</button>}
    </div>
  </div>;
}
