import type { Case, Member, PendingItem, Report, Status, Store, Template } from './types';

export const TOKEN = /\[Por confirmar\]|\[Pendiente de validación profesional\]/g;
const ORDER: Record<Status, Status[]> = { dictado: ['preguntas', 'borrador'], preguntas: ['dictado', 'borrador'], borrador: ['dictado', 'revisado'], revisado: ['borrador'] };

/** Transiciones explícitas entre estados del informe. */
export function transition(r: Report, to: Status): Report {
  if (r.status === to) return r;
  if (!ORDER[r.status].includes(to)) throw new Error(`Transición no permitida: ${r.status} → ${to}`);
  return { ...r, status: to, updatedAt: Date.now() };
}

export const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

export const emptyMember = (): Member => ({ id: uid(), name: '', discipline: '', role: '', actions: '', contribution: '', signs: false, status: 'confirmado' });

export function newReport(c: Case, t: Template | { id: string; version: string }, mode: Report['mode'], me: Report['me'], team: Member[], informants: string[], demo: boolean): Report {
  return { id: uid(), caseId: c.id, templateId: t.id, templateVersion: t.version, mode, me, team, informants, fragments: [], asked: false, answers: [], number: '', sections: null, pending: [], annexes: [], savry: { responsable: '', fecha: '', version: '', validado: false }, status: 'dictado', updatedAt: Date.now(), demo, rev: 0 };
}

export const story = (r: Report) => r.fragments.filter(f => f.state === 'ok' && f.text.trim()).map(f => f.text.trim()).join('\n\n');

/** Equipo que se envía al servidor: la usuaria siempre firma; en intervención acompañada se suman las demás. */
export function teamPayload(r: Report) {
  const me = { name: r.me.name, discipline: r.me.discipline, role: 'Responsable del informe', actions: '', contribution: '', signs: true, status: 'confirmado' };
  return [me, ...(r.mode === 'acompanada' ? r.team.map(({ id: _id, ...m }) => m) : [])];
}

export function factsOf(r: Report, c: Case | undefined): Record<string, string> {
  const f: Record<string, string> = {};
  if (c?.expediente) f.expediente = c.expediente;
  r.informants.filter(Boolean).forEach((n, i) => { f[`informante.${i + 1}`] = n; });
  if (r.templateId === 'infraccion-con-savry' && r.savry.validado && r.savry.responsable.trim()) {
    f['savry.validado'] = 'sí'; f['savry.responsable'] = r.savry.responsable.trim();
    if (r.savry.fecha) f['savry.fecha'] = r.savry.fecha;
    if (r.savry.version) f['savry.version'] = r.savry.version;
  }
  return f;
}

export const countTokens = (s: string) => (s.match(TOKEN) ?? []).length;

/** Todo lo que impide marcar el informe como revisado. */
export function unresolved(r: Report, t: Template): string[] {
  const out: string[] = [];
  if (!r.number.trim()) out.push('Falta el número de informe');
  for (const s of r.sections ?? []) {
    const title = t.sections.find(x => x.id === s.id)?.title ?? s.id;
    const n = countTokens(s.text) + Object.values(s.fields).reduce((a, v) => a + countTokens(v), 0) + s.rows.flat().reduce((a, v) => a + countTokens(v), 0);
    if (n) out.push(`${title}: ${n} dato(s) por confirmar`);
  }
  r.pending.filter(p => !p.done).forEach(p => out.push(p.text));
  if (r.mode === 'acompanada' && r.team.some(m => m.status === 'pendiente')) out.push('Hay aportes de otras profesionales pendientes');
  if (!r.me.name.trim()) out.push('Falta tu nombre para la firma');
  if (r.templateId === 'infraccion-con-savry' && !(r.savry.validado && r.savry.responsable.trim())) out.push('La valoración SAVRY está pendiente de validación profesional');
  return out;
}

export function mergePending(old: PendingItem[], incoming: string[]): PendingItem[] {
  const seen = new Set(old.map(p => p.text));
  return [...old, ...incoming.filter(t => !seen.has(t)).map(text => ({ text, done: false }))];
}

export const key = (email: string) => `dictamia:v2:${email}`;
export function loadStore(email: string, storage: Storage = localStorage): Store {
  try {
    const s = JSON.parse(storage.getItem(key(email)) ?? 'null') as Store | null;
    if (s && Array.isArray(s.cases) && Array.isArray(s.reports)) return s;
  } catch { /* datos dañados: empezar vacío sin romper */ }
  return { cases: [], reports: [] };
}
export function saveStore(email: string, s: Store, storage: Storage = localStorage): boolean {
  try { storage.setItem(key(email), JSON.stringify(s)); return true; } catch { return false; }
}

/** Completa los campos que un informe guardado antes de una versión nueva pudiera no traer. */
export function normalize(r: Partial<Report> & { id: string }): Report {
  return { fragments: [], asked: false, answers: [], number: '', sections: null, pending: [], annexes: [], team: [], informants: [], demo: false, rev: 0,
    savry: { responsable: '', fecha: '', version: '', validado: false }, ...r } as Report;
}
