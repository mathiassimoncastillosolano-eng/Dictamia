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
    <form className="login" onSubmit={submit} aria-labelledby="t">
      <svg width="64" height="64" viewBox="0 0 56 56" aria-hidden><path d="M28 1a27 27 0 1 1 0 54H4a3 3 0 0 1-3-3V28A27 27 0 0 1 28 1z" fill="#f5ecd7" /><path d="M19 15h9a13 13 0 0 1 0 26h-9z" fill="none" stroke="#0b1c33" strokeWidth="4" /><path d="M25 25v6M29 22v12M33 25v6" stroke="#a98a4b" strokeWidth="2" /></svg>
      <h1 id="t">Dictamia</h1>
      <p>Inicia sesión para elaborar tus informes</p>
      <label htmlFor="em">Correo</label>
      <input id="em" className="field" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
      <label htmlFor="pw">Contraseña</label>
      <input id="pw" className="field" type="password" autoComplete="current-password" required value={pw} onChange={e => setPw(e.target.value)} />
      <p role="alert">{err}</p>
      <button className="pri" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
    </form>
  );
}
