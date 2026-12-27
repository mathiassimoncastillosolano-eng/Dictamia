import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from './api';
import { story, uid } from './model';
import { useRecorder } from './useRecorder';
import type { Fragment, Report, Template } from './types';

const errText = (e: unknown) => {
  const c = e instanceof ApiError ? e.code : '';
  return ({ sin_voz: 'No se detectó voz en este audio.', formato: 'El formato del audio no es válido.', tamano: 'El audio es demasiado grande.', conexion: 'Se interrumpió la conexión.', tiempo: 'El servicio tardó demasiado.', proveedor: 'El servicio de transcripción falló.', sesion: 'Tu sesión venció. Vuelve a iniciar sesión.' } as Record<string, string>)[c] ?? 'No se pudo transcribir.';
};

export function Dictate({ report, template, onChange, onNext, onExit }: { report: Report; template: Template; onChange: (r: Report) => void; onNext: () => void; onExit: () => void }) {
  const rec = useRecorder();
  const [guide, setGuide] = useState(false);
  const blobs = useRef(new Map<string, Blob>());
  const replacing = useRef<string | null>(null);
  const latest = useRef(report);
  latest.current = report;
  const [msg, setMsg] = useState('');

  // Se actualiza la referencia al instante: dos cambios seguidos en el mismo ciclo no se pisan.
  const setFrags = (f: (x: Fragment[]) => Fragment[]) => { const next = { ...latest.current, fragments: f(latest.current.fragments), updatedAt: Date.now() }; latest.current = next; onChange(next); };
  const patch = (id: string, p: Partial<Fragment>) => setFrags(fs => fs.map(x => x.id === id ? { ...x, ...p } : x));
  const busy = report.fragments.some(f => f.state === 'subiendo');

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (rec.recording || busy || blobs.current.size) e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  });

  const send = async (id: string, blob: Blob) => {
    blobs.current.set(id, blob);
    patch(id, { state: 'subiendo', error: undefined });
    try {
      const r = await api.transcribe(blob);
      blobs.current.delete(id);
      patch(id, { text: r.text, state: 'ok' });
    } catch (e) { patch(id, { state: 'error', error: errText(e) }); }
  };

  const addFragment = (kind: Fragment['kind'], blob?: Blob) => {
    const id = uid();
    setFrags(fs => [...fs, { id, text: '', kind, state: blob ? 'subiendo' : 'ok' }]);
    if (blob) void send(id, blob);
  };

  const toggle = async (target?: string) => {
    setMsg('');
    if (!rec.recording) { replacing.current = target ?? null; await rec.start(); return; }
    const blob = await rec.stop();
    if (!blob) { setMsg('No se grabó audio. Inténtalo otra vez.'); return; }
    if (replacing.current) { const id = replacing.current; replacing.current = null; patch(id, { text: '', kind: 'voz' }); void send(id, blob); }
    else addFragment('voz', blob);
  };

  const upload = (f?: File) => {
    if (!f) return;
    if (!f.type.startsWith('audio/')) { setMsg('Ese archivo no es un audio.'); return; }
    addFragment('audio', f);
  };

  const sections = template.sections.filter(s => !s.container && !s.attach && s.hint);
  return (
    <div className={`dict ${guide ? 'with-guide' : ''}`}>
      <div className="flow">
        <h1 className="text-5xl">Cuenta la visita</h1>
        <p className="opacity-75">{template.name}</p>
        <div className="drop !items-stretch">
          <div className="flex flex-wrap gap-2 justify-center">
            <button className={`mic ${rec.recording ? 'on' : ''}`} aria-pressed={rec.recording} aria-label={rec.recording ? `Detener (${rec.seconds}s)` : 'Grabar'} onClick={() => toggle()}>
              {rec.recording ? <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
                : <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
            </button>
            <span className="basis-full" aria-live="polite">{rec.recording ? `Grabando ${rec.seconds}s. Toca para detener.` : 'Toca el micrófono para dictar'}</span>
            <button aria-expanded={guide} aria-controls="guia" onClick={() => setGuide(!guide)}>{guide ? 'Ocultar guía' : 'Ver guía de dictado'}</button>
            <button onClick={() => addFragment('escrito')}>Escribir</button>
            <label className="btn">Subir audio<input type="file" accept="audio/*" onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
            <a className="btn" href={api.wordUrl(template.id)}>Word base</a>
          </div>
          <p role="status" aria-live="polite" className="min-h-6 text-center">{rec.recording ? 'Grabando… puedes abrir la guía sin cortar la grabación.' : rec.error || msg}</p>
          {report.fragments.map((f, i) => (
            <div key={f.id} className="flex flex-col gap-2 text-left">
              <label htmlFor={`f${f.id}`} className="font-bold">Fragmento {i + 1} {f.kind === 'escrito' ? '(escrito)' : ''}</label>
              <textarea id={`f${f.id}`} rows={4} value={f.state === 'subiendo' ? 'Transcribiendo…' : f.text} disabled={f.state === 'subiendo'} onChange={e => patch(f.id, { text: e.target.value })} placeholder={f.state === 'error' ? '' : 'Escribe aquí'} />
              {f.state === 'error' && <p role="alert">{f.error} {blobs.current.has(f.id) ? <button onClick={() => send(f.id, blobs.current.get(f.id)!)}>Reintentar</button> : 'Vuelve a grabar este fragmento.'}</p>}
              {blobs.current.get(f.id) && f.state !== 'subiendo' && <audio controls src={URL.createObjectURL(blobs.current.get(f.id)!)} />}
              <div className="flex gap-2">
                <button disabled={f.state === 'subiendo'} onClick={() => toggle(f.id)}>{rec.recording && replacing.current === f.id ? 'Detener y reemplazar' : 'Reemplazar con voz'}</button>
                <button disabled={f.state === 'subiendo'} onClick={() => { blobs.current.delete(f.id); setFrags(fs => fs.filter(x => x.id !== f.id)); }}>Eliminar</button>
              </div>
            </div>
          ))}
          {!report.fragments.length && <p className="text-center">Graba, sube un audio o escribe tu relato.</p>}
        </div>
        <div className="flex gap-3 flex-wrap">
          <button onClick={onExit}>Guardar y salir</button>
          <button className="pri" disabled={busy || !story(report).trim() || rec.recording} onClick={onNext}>Continuar</button>
        </div>
        {report.fragments.some(f => f.state === 'error') && <p>Los fragmentos con error no se incluirán hasta que los repitas.</p>}
      </div>
      {guide && <aside id="guia" className="guide" aria-label="Guía de dictado">
        <header><h2 className="text-2xl">Guía de dictado</h2><button aria-label="Cerrar guía" onClick={() => setGuide(false)}>✕</button></header>
        <p>Informe: {report.mode === 'sola' ? 'trabajaste sola' : `acompañada de ${report.team.map(m => m.name).filter(Boolean).join(', ') || 'otras profesionales'}`}.</p>
        <ol tabIndex={0} className="list-decimal pl-5 flex flex-col gap-2">{sections.map(s => <li key={s.id}><b>{s.title}.</b> {s.hint}</li>)}</ol>
      </aside>}
    </div>
  );
}
