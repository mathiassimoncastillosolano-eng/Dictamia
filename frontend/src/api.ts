import raw from './templates.json';
import type { DraftOut, Template, TemplateInfo } from './types';

const catalog = raw as unknown as Template[];
const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public code: string, message: string, public status = 0, public body: any = null) { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const raw = await send(path, init);
  return (raw.status === 204 ? ({} as T) : raw.json()) as Promise<T>;
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { credentials: 'include', ...init, headers: { 'X-Dictamia': '1', ...(init.headers as object) } });
  } catch {
    throw new ApiError('conexion', 'Se interrumpió la conexión. Revisa tu internet e inténtalo de nuevo.');
  }
  if (!res.ok) {
    const b = await res.json().catch(() => ({} as { error?: string; code?: string }));
    throw new ApiError(b.code ?? 'error', b.error ?? 'El servidor no pudo responder.', res.status, b);
  }
  return res;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export interface DraftRequest {
  template: string; mode: string; team: unknown[]; story: string; answers: unknown[]; facts: Record<string, string>; only?: string[];
}

export interface ServerReport { id: string; caseId: string; rev: number; updatedAt: string; data: Record<string, unknown> }

const annexes = new Map<string, Blob>();
export const api = {
  cases: async (): Promise<{ id: string; alias: string; expediente: string }[]> => [],
  reports: async (): Promise<ServerReport[]> => [],
  deleteReport: async (_id: string) => {},
  putAnnex: async (rid: string, aid: string, file: Blob) => { annexes.set(rid + aid, file); },
  deleteAnnex: async (rid: string, aid: string) => { annexes.delete(rid + aid); },
  annexBlob: async (rid: string, aid: string) => { const b = annexes.get(rid + aid); if (!b) throw new ApiError('no_encontrado', 'La imagen ya no está disponible.'); return b; },
  login: (email: string, password: string) => call<{ email: string; demo: boolean }>('/api/login', json({ email, password })),
  logout: () => call<{ ok: boolean }>('/api/logout', json({})),
  me: () => call<{ email: string; demo: boolean; open?: boolean }>('/api/me'),
  templates: async (): Promise<TemplateInfo[]> => catalog.map(t => ({ id: t.id, number: t.number, name: t.name, version: t.version, aliases: t.aliases, sections: t.sections.length })),
  template: async (id: string): Promise<Template> => catalog.find(t => t.id === id)!,
  wordUrl: (id: string) => `${BASE}/api/templates/${id}/word`,
  questions: (r: DraftRequest) => call<{ questions: string[]; demo: boolean }>('/api/questions', json(r)),
  draft: (r: DraftRequest) => call<DraftOut>('/api/draft', json(r)),
  transcribe: (audio: Blob) => { const f = new FormData(); f.append('audio', audio, 'audio'); return call<{ text: string; demo: boolean }>('/api/transcribe', { method: 'POST', body: f }); },
};
