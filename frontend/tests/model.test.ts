import { describe, expect, it } from 'vitest';
import { countTokens, loadStore, mergePending, newReport, saveStore, story, teamPayload, transition, unresolved } from '../src/model';
import cat from '../../backend/templates/templates.json';
import type { Report, Template } from '../src/types';

const t = (cat as any[])[9] as Template;
const mk = (p: Partial<Report> = {}): Report => ({ ...newReport({ id: 'c', alias: 'a', expediente: '1' }, t, 'sola', { name: 'Ana', discipline: 'TS' }, [], [], false), ...p });

describe('estados', () => {
  it('permite solo las transiciones definidas', () => {
    let r = mk();
    expect(() => transition(r, 'revisado')).toThrow();
    r = transition(r, 'preguntas'); r = transition(r, 'borrador'); r = transition(r, 'revisado');
    expect(r.status).toBe('revisado');
    expect(() => transition(r, 'dictado')).toThrow();
    expect(transition(r, 'borrador').status).toBe('borrador');
  });
});

describe('pendientes', () => {
  it('cuenta marcadores y bloquea hasta resolverlos', () => {
    expect(countTokens('a [Por confirmar] b [Pendiente de validación profesional]')).toBe(2);
    const r = mk({ sections: [{ id: 'conclusiones', text: '[Por confirmar]', fields: { a: '[Por confirmar]' }, rows: [['x', '[Por confirmar]']], sources: [] }], pending: [{ text: 'Dato dudoso', done: false }] });
    const left = unresolved(r, t);
    expect(left.join('|')).toMatch(/número de informe/);
    expect(left.join('|')).toMatch(/3 dato/);
    expect(left).toContain('Dato dudoso');
    const ok = mk({ number: '1-2026', sections: [{ id: 'conclusiones', text: 'listo', fields: {}, rows: [], sources: [] }], pending: [{ text: 'Dato dudoso', done: true }] });
    expect(unresolved(ok, t)).toEqual([]);
  });
  it('un aporte pendiente de otra profesional impide revisar', () => {
    const r = mk({ number: '1', mode: 'acompanada', team: [{ id: '1', name: 'Lu', discipline: 'Psicología', role: '', actions: '', contribution: '', signs: false, status: 'pendiente' }], sections: [] });
    expect(unresolved(r, t).join()).toMatch(/pendientes/);
  });
  it('mergePending no duplica', () => expect(mergePending([{ text: 'a', done: true }], ['a', 'b'])).toEqual([{ text: 'a', done: true }, { text: 'b', done: false }]));
});

describe('relato y equipo', () => {
  it('solo une fragmentos transcritos', () => {
    const r = mk({ fragments: [{ id: '1', text: 'uno', kind: 'voz', state: 'ok' }, { id: '2', text: '', kind: 'voz', state: 'subiendo' }, { id: '3', text: 'tres', kind: 'escrito', state: 'ok' }, { id: '4', text: 'x', kind: 'voz', state: 'error' }] });
    expect(story(r)).toBe('uno\n\ntres');
  });
  it('estar presente no crea firma: solo firma quien está marcado y confirmado', () => {
    const r = mk({ mode: 'acompanada', team: [{ id: '1', name: 'Lu', discipline: 'Psic', role: 'apoyó', actions: '', contribution: '', signs: false, status: 'confirmado' }] });
    const p = teamPayload(r);
    expect(p[0]).toMatchObject({ name: 'Ana', signs: true });
    expect(p[1]).toMatchObject({ name: 'Lu', signs: false });
    expect(mk({ team: [{ id: '1', name: 'Lu' } as any] }).mode).toBe('sola');
    expect(teamPayload(mk()).length).toBe(1);
  });
});

describe('almacenamiento local', () => {
  it('guarda y recupera por usuaria', () => {
    const r = mk(); expect(saveStore('a@x.pe', { cases: [], reports: [r] })).toBe(true);
    expect(loadStore('a@x.pe').reports[0].id).toBe(r.id);
    expect(loadStore('b@x.pe').reports).toEqual([]);
  });
  it('datos dañados no rompen', () => { localStorage.setItem('dictamia:v2:z@x.pe', '{roto'); expect(loadStore('z@x.pe')).toEqual({ cases: [], reports: [] }); });
  it('avisa si no hay espacio', () => {
    const full = { getItem: () => null, setItem: () => { throw new DOMException('Quota', 'QuotaExceededError'); } } as unknown as Storage;
    expect(saveStore('a@x.pe', { cases: [], reports: [] }, full)).toBe(false);
  });
});
