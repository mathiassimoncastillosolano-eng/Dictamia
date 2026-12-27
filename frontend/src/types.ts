export interface TableSpec { kind: 'ficha' | 'grid'; columns: number | string[]; rows?: string[][]; blankRows?: number; fields?: { key: string; label: string }[] }
export interface Section { id: string; title: string; level: number; kind: 'section' | 'block'; hint: string; table: TableSpec | null; fields: string[]; attach: boolean; container: boolean }
export interface Template { id: string; version: string; number: number; name: string; title: string; aliases: string[]; notes: string[]; sections: Section[] }
export interface TemplateInfo { id: string; number: number; name: string; version: string; aliases: string[]; sections: number }
export interface SectionOut { id: string; text: string; fields: Record<string, string>; rows: string[][]; sources: string[] }
export interface DraftOut { template: string; version: string; sections: SectionOut[]; pending: string[]; demo: boolean }

export type Mode = 'sola' | 'acompanada';
export type Status = 'dictado' | 'preguntas' | 'borrador' | 'revisado';
export type AnswerStatus = 'respondido' | 'por_confirmar' | 'no_se_obtuvo' | 'no_se_realizo' | 'no_aplica';

export interface Member { id: string; name: string; discipline: string; role: string; actions: string; contribution: string; signs: boolean; status: 'confirmado' | 'pendiente' }
export interface Fragment { id: string; text: string; kind: 'voz' | 'escrito' | 'audio'; state: 'ok' | 'subiendo' | 'error'; error?: string }
export interface QA { q: string; a: string; status: AnswerStatus }
export interface Annex { id: string; caption: string; date: string; action: string; type: 'foto'; size: number }
export interface Savry { responsable: string; fecha: string; version: string; validado: boolean }
export interface Case { id: string; alias: string; expediente: string }
export interface PendingItem { text: string; done: boolean }

export interface Report {
  id: string; caseId: string; templateId: string; templateVersion: string; mode: Mode;
  me: { name: string; discipline: string }; team: Member[]; informants: string[];
  facts?: Record<string, string>;
  fragments: Fragment[]; asked: boolean; answers: QA[];
  number: string; sections: SectionOut[] | null; pending: PendingItem[]; annexes: Annex[];
  savry: Savry; status: Status; updatedAt: number; demo: boolean;
  /** Revisión en el servidor (0 = aún no guardado). No viaja dentro de `data`. */
  rev: number;
}
export interface Store { cases: Case[]; reports: Report[]; dirty?: string[] }
