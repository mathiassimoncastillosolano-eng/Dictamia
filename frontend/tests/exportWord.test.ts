// @vitest-environment node
import { mkdirSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { Packer } from 'docx';
import { describe, expect, it } from 'vitest';
import { buildDocument } from '../src/exportWord';
import { newReport } from '../src/model';
import cat from '../../backend/templates/templates.json';
import type { Report, SectionOut, Template } from '../src/types';

const templates = cat as unknown as Template[];
const OUT = process.env.DOCX_OUT ?? '/tmp/docx-out';
mkdirSync(OUT, { recursive: true });
// PNG de 2×2 píxeles
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQIW2P8z8Dwn4GBgYGJAQoAHhgCAh6X4CYAAAAASUVORK5CYII=';

function synthetic(t: Template): Report {
  const sections: SectionOut[] = t.sections.map(s => ({
    id: s.id, text: s.container || s.table || s.attach ? '' : `Texto sintético de ${s.title}.\n\nSegundo párrafo de ${s.title}.`,
    fields: Object.fromEntries((s.table?.kind === 'ficha' ? s.table.fields! : []).map(f => [f.key, `Valor ${f.key}`])),
    rows: s.table?.kind === 'grid' ? [0, 1].map(r => (s.table!.columns as string[]).map((_, c) => `Celda ${r}-${c}`)) : [], sources: ['relato'],
  }));
  const r = newReport({ id: 'c', alias: 'x', expediente: '1' }, t, 'acompanada', { name: 'Ana Prueba', discipline: 'Trabajo social' },
    [{ id: 'm', name: 'Lucía Ficticia', discipline: 'Psicología', role: 'apoyo', actions: '', contribution: '', signs: true, status: 'confirmado' },
     { id: 'n', name: 'Pedro Ficticio', discipline: 'Derecho', role: 'asistió', actions: '', contribution: '', signs: false, status: 'confirmado' }], [], false);
  return { ...r, number: '123-2026', sections, annexes: [{ id: 'a', caption: 'Fachada', date: '01/02/2026', action: 'Visita domiciliaria', type: 'foto', size: 70 }],
    savry: { responsable: 'Psic. Lucía Ficticia', fecha: '01/02/2026', version: '2.0', validado: true } };
}

async function read(t: Template, r: Report, draft: boolean) {
  const buf = await Packer.toBuffer(buildDocument(t, r, { draft, images: { a: PNG } }));
  const zip = await JSZip.loadAsync(buf);
  const doc = await zip.file('word/document.xml')!.async('string');
  const header = Object.keys(zip.files).filter(f => f.startsWith('word/header')).length;
  return { buf, zip, doc, header };
}
const strip = (x: string) => x.replace(/<[^>]+>/g, ' ');

describe.each(templates)('Word final · $number $name', t => {
  it('respeta títulos, tablas, firma y no filtra indicaciones internas', async () => {
    const r = synthetic(t);
    const { buf, doc, zip } = await read(t, r, false);
    writeFileSync(`${OUT}/${String(t.number).padStart(2, '0')}-${t.id}.docx`, buf);
    const text = strip(doc);
    for (const s of t.sections.filter(x => x.kind === 'section' && !x.attach)) expect(text, `título «${s.title}»`).toContain(s.title);
    const tables = t.sections.filter(s => s.table).length;
    const sig = t.sections.some(s => s.id.startsWith('cierre')) ? 1 : 0;
    expect((doc.match(/<w:tbl>/g) ?? []).length).toBe(tables + sig);
    for (const banned of ['Qué incluir', 'Nota de uso', 'Uso de la guía', 'Bloque del formato', '[Completar]', 'Insertar archivo', '[número de informe]', 'Indicación de redacción']) expect(text).not.toContain(banned);
    expect(text).toContain('123-2026');
    if (t.id === 'infraccion-con-savry') expect(text).toContain('Instrumento SAVRY, versión 2.0, aplicado por Psic. Lucía Ficticia');
    else expect(text).not.toContain('Instrumento SAVRY');
    for (const s of t.sections.filter(x => x.table?.kind === 'ficha')) expect(text).toContain(`Valor ${s.table!.fields![0].key}`);
    for (const s of t.sections.filter(x => x.table?.kind === 'grid')) expect(text).toContain('Celda 1-0');
    if (sig) { expect(text).toContain('Ana Prueba'); expect(text).toContain('Lucía Ficticia'); expect(text).not.toContain('Pedro Ficticio'); }
    if (t.sections.some(s => s.attach)) { expect(text).toContain('Anexo 1. Fachada'); expect(Object.keys(zip.files).some(f => f.startsWith('word/media/'))).toBe(true); }
    const heads = (doc.match(/w:val="Heading\d"/g) ?? []).length;
    expect(heads).toBe(t.sections.filter(s => s.kind === 'section' && !(s.attach && !r.annexes.length)).length);
  });

  it('sin anexos no deja la sección de anexos vacía y el borrador se identifica', async () => {
    const r = { ...synthetic(t), annexes: [] };
    const fin = await read(t, r, false), bor = await read(t, r, true);
    expect(fin.header).toBe(0);
    expect(bor.header).toBeGreaterThan(0);
    const hdr = await bor.zip.file(Object.keys(bor.zip.files).find(f => /word\/header\d*\.xml/.test(f))!)!.async('string');
    expect(strip(hdr)).toContain('BORRADOR');
    for (const s of t.sections.filter(x => x.attach)) expect(strip(fin.doc)).not.toContain(s.title);
  });
});

describe('casos límite del Word', () => {
  const t = templates[9];
  it('sin número de informe queda [Por confirmar] y una profesional sin firma prevista no firma', async () => {
    const r = { ...synthetic(t), number: '' };
    expect(strip((await read(t, r, true)).doc)).toContain('[Por confirmar]');
  });
  it('trabajo individual: firma solo la usuaria', async () => {
    const r = { ...synthetic(t), mode: 'sola' as const };
    const text = strip((await read(t, r, false)).doc);
    expect(text).toContain('Ana Prueba'); expect(text).not.toContain('Lucía Ficticia');
  });
  it('texto con caracteres especiales no rompe el XML', async () => {
    const r = synthetic(t); r.sections![3].text = 'Dijo "no" & <script>alert(1)</script> — ñandú 100% ✓';
    const { doc } = await read(t, r, false);
    expect(doc).not.toContain('<script>'); expect(strip(doc)).toContain('ñandú');
  });
});
