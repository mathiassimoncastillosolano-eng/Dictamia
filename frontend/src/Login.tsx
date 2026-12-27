import { useState } from 'react';
import { api } from './api';

export function Login({ onLogin }: { onLogin: (email: string, demo: boolean) => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await api.login(email, pw); onLogin(r.email, r.demo); }
    catch (x) { setErr(x instanceof Error ? x.message : 'No se pudo iniciar sesión.'); }
    setBusy(false);
  };
  return (
    <form className="flow" onSubmit={submit} aria-labelledby="t">
      <div className="brand">Dictamia</div>
      <h1 id="t" className="text-5xl">Inicia sesión</h1>
      <div className="drop !items-stretch !text-left">
        <label htmlFor="em" className="font-bold">Correo</label>
        <input id="em" className="field" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
        <label htmlFor="pw" className="font-bold">Contraseña</label>
        <input id="pw" className="field" type="password" autoComplete="current-password" required value={pw} onChange={e => setPw(e.target.value)} />
        <p role="alert" className="min-h-6">{err}</p>
      </div>
      <button className="pri" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
    </form>
  );
}
