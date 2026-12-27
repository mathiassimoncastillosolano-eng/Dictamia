import { describe, expect, it } from 'vitest';
import { searchTemplates } from '../src/search';
import cat from '../../backend/templates/templates.json';
import type { TemplateInfo } from '../src/types';

const list: TemplateInfo[] = (cat as any[]).map(t => ({ id: t.id, number: t.number, name: t.name, version: t.version, aliases: t.aliases, sections: t.sections.length }));

describe('selector de informes', () => {
  it('sin texto muestra las 15', () => expect(searchTemplates(list, '')).toHaveLength(15));
  const first = (q: string) => searchTemplates(list, q)[0]?.id;
  it('encuentra alias sin tildes ni mayúsculas', () => {
    expect(first('SAVRY')).toBe('infraccion-con-savry');
    expect(first('razon')).toBe('regimen-visitas-razon');
    expect(first('Razón')).toBe('regimen-visitas-razon');
    expect(first('bienes')).toBe('disposicion-bienes-menores');
    expect(first('patria potestad')).toBe('suspension-patria-potestad');
    expect(first('adopcion')).toBe('adopcion-evaluacion');
    expect(first('salvaguardias')).toBe('apoyos-salvaguardias');
    expect(first('violencia')).toBe('violencia-familiar-exhorto');
    expect(first('tutelar')).toBe('tutelar-informe-tecnico');
    expect(first('seguimiento')).toBe('seguimiento-caso');
  });
  it('no confunde materia, documento y referencia', () => {
    const ids = searchTemplates(list, 'tenencia').map(t => t.id);
    expect(ids).toEqual(expect.arrayContaining(['tenencia-exhorto', 'variacion-tenencia-evaluacion', 'conciliacion-variacion-tenencia']));
    expect(searchTemplates(list, 'conciliacion visitas')[0].id).toBe('conciliacion-regimen-visitas');
    expect(searchTemplates(list, 'zzzzz')).toHaveLength(0);
  });
});
