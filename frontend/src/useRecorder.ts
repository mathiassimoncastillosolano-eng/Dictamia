import { useCallback, useEffect, useRef, useState } from 'react';

export function micMessage(e: unknown): string {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'El micrófono está bloqueado. Permítelo en el candado junto a la dirección.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No se encontró un micrófono conectado.';
  if (n === 'NotReadableError') return 'Otra aplicación está usando el micrófono.';
  return 'No se pudo iniciar la grabación en este navegador.';
}

export function useRecorder() {
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');

  const release = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; };
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);
  useEffect(() => () => { if (rec.current?.state === 'recording') rec.current.stop(); release(); }, []);

  const start = useCallback(async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError('Este navegador no puede grabar. Usa Chrome, Edge o Safari actualizados, o escribe el relato.'); return false; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const r = new MediaRecorder(stream.current);
      r.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      r.start(1000); rec.current = r; setSeconds(0); setRecording(true);
      return true;
    } catch (e) { release(); setError(micMessage(e)); return false; }
  }, []);

  /** Detiene el micrófono y devuelve el audio grabado. */
  const stop = useCallback(() => new Promise<Blob | null>(resolve => {
    const r = rec.current;
    if (!r || r.state === 'inactive') { setRecording(false); release(); resolve(null); return; }
    r.onstop = () => { setRecording(false); release(); resolve(chunks.current.length ? new Blob(chunks.current, { type: r.mimeType || 'audio/webm' }) : null); };
    r.stop();
  }), []);

  return { recording, seconds, error, start, stop };
}
