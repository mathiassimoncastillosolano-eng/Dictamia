import type { DraftOut, Template, TemplateInfo } from './types';

const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public code: string, message: string, public status = 0) { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { credentials: 'include', ...init, headers: { 'X-Dictamia': '1', ...(init.headers as object) } });
  } catch {
    throw new ApiError('conexion', 'Se interrumpió la conexión. Revisa tu internet e inténtalo de nuevo.');
  }
  if (!res.ok) {
    const b = await res.json().catch(() => ({} as { error?: string; code?: string }));
    throw new ApiError(b.code ?? 'error', b.error ?? 'El servidor no pudo responder.', res.status);
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export interface DraftRequest {
  template: string; mode: string; team: unknown[]; story: string; answers: unknown[]; facts: Record<string, string>; only?: string[];
}

export const api = {
  login: (email: string, password: string) => call<{ email: string; demo: boolean }>('/api/login', json({ email, password })),
  logout: () => call<{ ok: boolean }>('/api/logout', json({})),
  me: () => call<{ email: string; demo: boolean }>('/api/me'),
  templates: () => call<TemplateInfo[]>('/api/templates'),
  template: (id: string) => call<Template>(`/api/templates/${id}`),
  wordUrl: (id: string) => `${BASE}/api/templates/${id}/word`,
  questions: (r: DraftRequest) => call<{ questions: string[]; demo: boolean }>('/api/questions', json(r)),
  draft: (r: DraftRequest) => call<DraftOut>('/api/draft', json(r)),
  transcribe: (audio: Blob) => { const f = new FormData(); f.append('audio', audio, 'audio'); return call<{ text: string; demo: boolean }>('/api/transcribe', { method: 'POST', body: f }); },
};
