import { vi } from 'vitest';
import cat from '../../backend/templates/templates.json';
import type { Template } from '../src/types';

const templates = cat as unknown as Template[];
interface SRep { rev: number; caseId: string; data: any }
export interface Fake {
  calls: { path: string; method: string; body?: any }[]; loggedIn: boolean; failTranscribe: number; draftText: string; failDraft: boolean; unauthorized: boolean;
  open: boolean; offline: boolean; rejectNext: { status: number; body: any } | null; rejectRevisado: boolean;
  server: { cases: Map<string, any>; reports: Map<string, SRep>; annexes: Map<string, Uint8Array> };
}

const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } }));

export function installFakeApi(open = false): Fake {
  const f: Fake = { calls: [], loggedIn: open, open, failTranscribe: 0, draftText: 'Texto redactado', failDraft: false, unauthorized: false, offline: false, rejectNext: null, rejectRevisado: false, server: { cases: new Map(), reports: new Map(), annexes: new Map() } };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    const method = init?.method ?? 'GET';
    let body: any; if (typeof init?.body === 'string') body = JSON.parse(init.body);
    f.calls.push({ path, method, body });
    if (path === '/api/login') return body.password === 'clave-correcta' ? (f.loggedIn = true, json({ email: body.email, demo: false })) : json({ error: 'correo o contraseña incorrectos', code: 'credenciales' }, 401);
    if (path === '/api/logout') { f.loggedIn = false; return json({ ok: true }); }
    if (!f.loggedIn || f.unauthorized) return json({ error: 'inicia sesión', code: 'sesion' }, 401);
    if (path === '/api/me') return json({ email: f.open ? 'acceso-directo' : 'ana@x.pe', demo: false, open: f.open });
    const data = path.startsWith('/api/cases') || path.startsWith('/api/reports');
    if (data && f.offline) throw new TypeError('offline');
    if (path === '/api/cases') return json([...f.server.cases.values()]);
    let m0 = path.match(/^\/api\/cases\/([\w-]+)$/); if (m0) { f.server.cases.set(m0[1], { id: m0[1], ...body }); return json({ id: m0[1], ...body }); }
    if (path === '/api/reports') return json([...f.server.reports].map(([id, r]) => ({ id, caseId: r.caseId, rev: r.rev, updatedAt: new Date().toISOString(), data: r.data })));
    m0 = path.match(/^\/api\/reports\/([\w-]+)$/);
    if (m0 && method === 'PUT') {
      if (f.rejectRevisado && body.data.status === 'revisado') return json({ error: 'aún hay pendientes', code: 'pendientes', pending: ['Falta algo que solo el servidor sabe'] }, 422);
      if (f.rejectNext) { const r = f.rejectNext; f.rejectNext = null; return json(r.body, r.status); }
      const cur = f.server.reports.get(m0[1]);
      if (!cur && body.baseRev !== 0) return json({ error: 'x', code: 'validacion' }, 400);
      if (cur && body.baseRev !== cur.rev) return json({ code: 'conflicto', error: 'el informe cambió en otro lugar', current: { rev: cur.rev, data: cur.data } }, 409);
      const rev = (cur?.rev ?? 0) + 1; f.server.reports.set(m0[1], { rev, caseId: body.caseId, data: body.data });
      return json({ id: m0[1], rev });
    }
    if (m0 && method === 'DELETE') { f.server.reports.delete(m0[1]); return new Response(null, { status: 204 }); }
    m0 = path.match(/^\/api\/reports\/([\w-]+)\/annexes\/([\w-]+)$/);
    if (m0 && method === 'PUT') { f.server.annexes.set(m0[2], new Uint8Array([137, 80, 78, 71])); return json({ id: m0[2] }); }
    if (m0 && method === 'GET') return new Response(f.server.annexes.get(m0[2]) ?? new Uint8Array(), { status: 200, headers: { 'Content-Type': 'image/png' } });
    if (m0 && method === 'DELETE') { f.server.annexes.delete(m0[2]); return new Response(null, { status: 204 }); }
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
