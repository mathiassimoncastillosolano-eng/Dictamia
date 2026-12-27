import { vi } from 'vitest';
import cat from '../../backend/templates/templates.json';
import type { Template } from '../src/types';

const templates = cat as unknown as Template[];
export interface Fake { calls: { path: string; body?: any }[]; loggedIn: boolean; failTranscribe: number; draftText: string; failDraft: boolean; unauthorized: boolean }

const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } }));

export function installFakeApi(): Fake {
  const f: Fake = { calls: [], loggedIn: false, failTranscribe: 0, draftText: 'Texto redactado', failDraft: false, unauthorized: false };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    let body: any; if (typeof init?.body === 'string') body = JSON.parse(init.body);
    f.calls.push({ path, body });
    if (path === '/api/login') return body.password === 'clave-correcta' ? (f.loggedIn = true, json({ email: body.email, demo: false })) : json({ error: 'correo o contraseña incorrectos', code: 'credenciales' }, 401);
    if (path === '/api/logout') { f.loggedIn = false; return json({ ok: true }); }
    if (!f.loggedIn || f.unauthorized) return json({ error: 'inicia sesión', code: 'sesion' }, 401);
    if (path === '/api/me') return json({ email: 'ana@x.pe', demo: false });
    if (path === '/api/templates') return json(templates.map(t => ({ id: t.id, number: t.number, name: t.name, version: t.version, aliases: t.aliases, sections: t.sections.length })));
    const m = path.match(/^\/api\/templates\/([a-z-]+)$/); if (m) return json(templates.find(t => t.id === m[1]));
    if (path === '/api/transcribe') {
      if (f.failTranscribe > 0) { f.failTranscribe--; throw new TypeError('network'); }
      return json({ text: 'texto transcrito', demo: false });
    }
    if (path === '/api/questions') return json({ questions: ['¿Qué fecha fue la visita?', '¿Quién estuvo presente?', '¿Hay acuerdos?'], demo: false });
    if (path === '/api/draft') {
      if (f.failDraft) return json({ error: 'no se pudo redactar el informe', code: 'proveedor' }, 502);
      const t = templates.find(x => x.id === body.template)!;
      const only: string[] = body.only ?? [];
      const sections = t.sections.filter(s => !only.length || only.includes(s.id)).map((s, i) => ({
        id: s.id, text: !s.container && !s.table && !s.attach ? f.draftText : '',
        fields: Object.fromEntries((s.table?.kind === 'ficha' ? s.table.fields! : []).map((x, k) => [x.key, i === 0 && k === 0 ? '[Por confirmar]' : `v-${x.key}`])),
        rows: s.table?.kind === 'grid' ? [(s.table.columns as string[]).map(() => 'c')] : [], sources: ['relato'],
      }));
      return json({ template: t.id, version: t.version, sections, pending: only.length ? [] : ['Dato dudoso'], demo: false });
    }
    return json({ error: 'no existe', code: 'x' }, 404);
  }));
  return f;
}

export function installMedia() {
  const stopped: boolean[] = [];
  class MR {
    static isTypeSupported = () => true; state = 'inactive'; mimeType = 'audio/webm'; ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null;
    constructor(public s: unknown) {}
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])]) }); this.onstop?.(); }
  }
  vi.stubGlobal('MediaRecorder', MR);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: () => stopped.push(true) }] })) } });
  return stopped;
}
