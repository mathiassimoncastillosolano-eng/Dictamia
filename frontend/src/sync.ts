import type { ApiError } from './api';
import type { Report } from './types';
export type SaveState = 'idle' | 'guardando' | 'guardado' | 'sin_conexion' | 'conflicto' | 'error';
export interface Conflict { id: string; serverRev: number; serverData: Record<string, unknown> }
export interface SyncHooks {
  cases: () => unknown; onRev: (id: string, rev: number) => void; onState: (s: SaveState, d?: string) => void;
  onConflict: (c: Conflict) => void; onRejected: (id: string, e: ApiError) => void; onDirty: (id: string, d: boolean) => void;
}
/** Modo temporal: nada se guarda fuera de la memoria de la pestaña. */
export class Sync {
  constructor(_h: SyncHooks) {}
  schedule(_r: Report) {}
  block(_c: Conflict, _r?: Report) {}
  async flush(_id: string) {}
  forget(_id: string) {}
  useServer(_id: string, _rev: number) {}
  keepMine(_id: string, _rev: number) {}
  dispose() {}
}
export type { ApiError };
