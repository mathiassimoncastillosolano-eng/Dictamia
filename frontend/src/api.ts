import type { DraftOut, Template, TemplateInfo } from './types';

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

const put = (body: unknown): RequestInit => ({ ...json(body), method: 'PUT' });
export interface ServerReport { id: string; caseId: string; rev: number; updatedAt: string; data: Record<string, unknown> }

export const api = {
  cases: () => call<{ id: string; alias: string; expediente: string }[]>('/api/cases'),
  putCase: (c: { id: string; alias: string; expediente: string }) => call<unknown>(`/api/cases/${c.id}`, put({ alias: c.alias, expediente: c.expediente })),
  reports: () => call<ServerReport[]>('/api/reports'),
  putReport: (id: string, caseId: string, baseRev: number, data: unknown) => call<{ rev: number }>(`/api/reports/${id}`, put({ baseRev, caseId, data })),
  deleteReport: (id: string) => call<unknown>(`/api/reports/${id}`, { method: 'DELETE' }),
  putAnnex: (rid: string, aid: string, file: Blob) => { const f = new FormData(); f.append('file', file, 'foto'); return call<unknown>(`/api/reports/${rid}/annexes/${aid}`, { method: 'PUT', body: f }); },
  deleteAnnex: (rid: string, aid: string) => call<unknown>(`/api/reports/${rid}/annexes/${aid}`, { method: 'DELETE' }),
  annexBlob: async (rid: string, aid: string) => (await send(`/api/reports/${rid}/annexes/${aid}`)).blob(),
  login: (email: string, password: string) => call<{ email: string; demo: boolean }>('/api/login', json({ email, password })),
  logout: () => call<{ ok: boolean }>('/api/logout', json({})),
  me: () => call<{ email: string; demo: boolean; open?: boolean }>('/api/me'),
  templates: () => call<TemplateInfo[]>('/api/templates'),
  template: (id: string) => call<Template>(`/api/templates/${id}`),
  wordUrl: (id: string) => `${BASE}/api/templates/${id}/word`,
  questions: (r: DraftRequest) => call<{ questions: string[]; demo: boolean }>('/api/questions', json(r)),
  draft: (r: DraftRequest) => call<DraftOut>('/api/draft', json(r)),
  transcribe: (audio: Blob) => { const f = new FormData(); f.append('audio', audio, 'audio'); return call<{ text: string; demo: boolean }>('/api/transcribe', { method: 'POST', body: f }); },
};
