import { ApiError, api } from './api';
import type { Case, Report } from './types';

export type SaveState = 'idle' | 'guardando' | 'guardado' | 'sin_conexion' | 'conflicto' | 'error';
export interface Conflict { id: string; serverRev: number; serverData: Record<string, unknown> }
export const syncConfig = { delay: 700, retry: 4000 };

interface Entry { report: Report; baseRev: number; timer?: ReturnType<typeof setTimeout>; running?: Promise<void>; again: boolean; blocked: boolean; tries: number; dirty: boolean }

export interface SyncHooks {
  cases: () => Case[];
  onRev: (id: string, rev: number) => void;
  onState: (s: SaveState, detail?: string) => void;
  onConflict: (c: Conflict) => void;
  onRejected: (id: string, e: ApiError) => void;
  onDirty: (id: string, dirty: boolean) => void;
}

/** Datos que viajan al servidor: todo el informe menos `rev`, que es de la base de datos. */
export const toData = (r: Report) => { const { rev: _rev, ...data } = r; return data; };

/** Guarda cada informe en orden, con una sola petición a la vez y con revisión base (control de concurrencia). */
export class Sync {
  private entries = new Map<string, Entry>();
  private casesSent = new Set<string>();
  constructor(private h: SyncHooks) {}

  private entry(r: Report): Entry {
    let e = this.entries.get(r.id);
    if (!e) { e = { report: r, baseRev: r.rev, again: false, blocked: false, tries: 0, dirty: false }; this.entries.set(r.id, e); }
    return e;
  }

  schedule(r: Report) {
    const e = this.entry(r);
    e.report = r; e.dirty = true;
    this.h.onDirty(r.id, true);
    if (e.blocked) return;
    clearTimeout(e.timer);
    if (e.running) { e.again = true; return; }
    e.timer = setTimeout(() => void this.run(r.id), syncConfig.delay);
  }

  /** Marca un informe en conflicto sin intentar guardarlo (p. ej. detectado al volver a entrar). */
  block(c: Conflict, mine: Report) {
    const e = this.entry(mine); e.report = mine; e.dirty = true; e.blocked = true; e.baseRev = c.serverRev;
    this.h.onState('conflicto'); this.h.onConflict(c);
  }

  /** Conserva mi versión: se guarda encima de la del servidor. */
  keepMine(id: string, serverRev: number) {
    const e = this.entries.get(id); if (!e) return;
    e.blocked = false; e.baseRev = serverRev; e.tries = 0; void this.run(id);
  }

  /** Descarta mi versión y se queda con la del servidor. */
  useServer(id: string, serverRev: number) {
    const e = this.entries.get(id); if (e) { clearTimeout(e.timer); e.blocked = false; e.baseRev = serverRev; e.again = false; }
    if (e) e.dirty = false;
    this.h.onDirty(id, false); this.h.onState('guardado');
  }

  /** Cancela los temporizadores pendientes (al cerrar la pantalla). */
  dispose() { for (const e of this.entries.values()) clearTimeout(e.timer); }

  forget(id: string) { const e = this.entries.get(id); if (e) clearTimeout(e.timer); this.entries.delete(id); this.h.onDirty(id, false); }

  async flush(id: string) {
    const e = this.entries.get(id);
    if (!e || e.blocked || (!e.dirty && !e.running)) return;
    clearTimeout(e.timer);
    await (e.running ?? this.run(id));
  }

  run(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e) return Promise.resolve();
    if (e.running) { e.again = true; return e.running; }
    e.running = this.loop(id, e).finally(() => { e.running = undefined; });
    return e.running;
  }

  private async loop(id: string, e: Entry) {
    do {
      e.again = false;
      const r = e.report;
      this.h.onState('guardando');
      try {
        const c = this.h.cases().find(x => x.id === r.caseId);
        if (c && !this.casesSent.has(c.id)) { await api.putCase(c); this.casesSent.add(c.id); }
        const res = await api.putReport(r.id, r.caseId, e.baseRev, toData(r));
        e.baseRev = res.rev; e.tries = 0;
        this.h.onRev(r.id, res.rev);
        if (!e.again) { e.dirty = false; this.h.onDirty(id, false); this.h.onState('guardado'); }
      } catch (x) {
        const err = x instanceof ApiError ? x : new ApiError('error', 'No se pudo guardar.');
        if (err.status === 409 && err.body?.current) {
          e.blocked = true;
          this.h.onState('conflicto');
          this.h.onConflict({ id, serverRev: err.body.current.rev, serverData: err.body.current.data });
        } else if (err.code === 'conexion' || err.status >= 500 || err.code === 'anexo' && e.tries < 3) {
          e.tries++;
          this.h.onState(err.code === 'conexion' ? 'sin_conexion' : 'guardando');
          e.timer = setTimeout(() => void this.run(id), syncConfig.retry);
        } else {
          this.h.onState('error', err.message);
          this.h.onRejected(id, err);
        }
        return;
      }
    } while (e.again && !e.blocked);
  }
}
