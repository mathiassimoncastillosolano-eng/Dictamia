import * as d from 'docx';
import type { Annex, Report, Section, SectionOut, Template } from './types';

type Block = d.Paragraph | d.Table;
const HEAD = [d.HeadingLevel.TITLE, d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3] as const;
const border = { style: d.BorderStyle.SINGLE, size: 4, color: '999999' };
const borders = { top: border, bottom: border, left: border, right: border };

const para = (text: string, o: { bold?: boolean } = {}) => new d.Paragraph({ spacing: { after: 120 }, alignment: d.AlignmentType.JUSTIFIED, children: [new d.TextRun({ text, bold: o.bold })] });
const cell = (text: string, bold = false, fill?: string, span = 1) => new d.TableCell({ borders, columnSpan: span, shading: fill ? { type: d.ShadingType.CLEAR, fill } : undefined, margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: [new d.Paragraph({ children: [new d.TextRun({ text, bold })] })] });

function dataBytes(url: string): { data: Uint8Array; type: 'png' | 'jpg' } {
  const bin = atob(url.split(',')[1] ?? '');
  return { data: Uint8Array.from(bin, c => c.charCodeAt(0)), type: url.startsWith('data:image/png') ? 'png' : 'jpg' };
}

function size(data: Uint8Array, type: 'png' | 'jpg'): { w: number; h: number } {
  if (type === 'png' && data.length > 24) { const v = new DataView(data.buffer, data.byteOffset); return { w: v.getUint32(16), h: v.getUint32(20) }; }
  for (let i = 2; i + 9 < data.length;) { // JPEG: buscar el marcador SOF
    if (data[i] !== 0xff) { i++; continue; }
    const m = data[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (data[i + 5] << 8) | data[i + 6], w: (data[i + 7] << 8) | data[i + 8] };
    i += 2 + ((data[i + 2] << 8) | data[i + 3]);
  }
  return { w: 4, h: 3 };
}

function annexBlocks(annexes: Annex[], images: Record<string, string>): Block[] {
  const out: Block[] = [];
  annexes.forEach((a, i) => {
    out.push(para(`Anexo ${i + 1}. ${a.caption}${a.action ? ` — ${a.action}` : ''}${a.date ? ` (${a.date})` : ''}`, { bold: true }));
    if (a.type === 'foto' && images[a.id]?.startsWith('data:image/')) {
      const { data, type } = dataBytes(images[a.id]); const s = size(data, type);
      const w = Math.min(420, s.w);
      out.push(new d.Paragraph({ alignment: d.AlignmentType.CENTER, spacing: { after: 200 }, children: [new d.ImageRun({ type, data, transformation: { width: w, height: Math.round(w * s.h / s.w) } })] }));
    }
  });
  return out;
}

function signatures(r: Report): Block[] {
  const signers = [{ name: r.me.name, role: r.me.discipline }, ...(r.mode === 'acompanada' ? r.team.filter(m => m.signs && m.status === 'confirmado').map(m => ({ name: m.name, role: m.discipline })) : [])];
  const none = { style: d.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const nb = { top: none, bottom: none, left: none, right: none };
  const cells = signers.map(s => new d.TableCell({ borders: nb, children: [
    new d.Paragraph({ spacing: { before: 700 }, alignment: d.AlignmentType.CENTER, children: [new d.TextRun('______________________')] }),
    new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: s.name || '[Por confirmar]', bold: true })] }),
    new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun(s.role || '')] }),
  ] }));
  return [new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: [new d.TableRow({ cantSplit: true, children: cells })] }), new d.Paragraph({ spacing: { after: 240 }, children: [] })];
}

function sectionBlocks(sec: Section, o: SectionOut | undefined, r: Report, images: Record<string, string>): Block[] {
  const out: Block[] = [];
  if (sec.attach && !r.annexes.length) return out;
  if (sec.kind === 'section' && sec.title) out.push(new d.Paragraph({ heading: HEAD[Math.min(sec.level, 3)], keepNext: true, children: [new d.TextRun(sec.title)] }));
  if (sec.attach) return [...out, ...annexBlocks(r.annexes, images)];
  if (!o) return out;
  if (sec.id === 'factores-de-riesgo-historicos' && r.savry.validado) {
    const s = r.savry;
    out.push(para(`Instrumento SAVRY${s.version ? `, versión ${s.version}` : ''}, aplicado por ${s.responsable}${s.fecha ? ` el ${s.fecha}` : ''}. Los registros fueron validados por la profesional responsable.`));
  }
  if (!sec.container) for (const t of o.text.split(/\n{2,}/)) if (t.trim()) out.push(para(t.trim()));
  const tb = sec.table;
  if (tb?.kind === 'ficha' && tb.rows && tb.fields) {
    const byLabel = new Map(tb.fields.map(f => [f.label, f.key]));
    out.push(new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: tb.rows.map(row => new d.TableRow({ cantSplit: true, children: row.map((v, i) => {
      if (i % 2 === 0) return cell(v, true, 'F2F2F2');
      const k = byLabel.get(row[i - 1]); return cell(k ? (o.fields[k] ?? '') : '');
    }) })) }));
    out.push(new d.Paragraph({ spacing: { after: 120 }, children: [] }));
  }
  if (tb?.kind === 'grid' && Array.isArray(tb.columns)) {
    const rows = o.rows.length ? o.rows : [tb.columns.map(() => '')];
    out.push(new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: [
      new d.TableRow({ tableHeader: true, children: tb.columns.map(c => cell(c, true, 'D9E2F3')) }),
      ...rows.map(row => new d.TableRow({ cantSplit: true, children: (tb.columns as string[]).map((_, i) => cell(row[i] ?? '')) })),
    ] }));
    out.push(new d.Paragraph({ spacing: { after: 120 }, children: [] }));
  }
  if (sec.id.startsWith('cierre')) out.push(...signatures(r));
  return out;
}

/** Construye el Word final desde la misma plantilla y versión con que se redactó. */
export function buildDocument(t: Template, r: Report, opts: { draft: boolean; images?: Record<string, string> }): d.Document {
  const children: Block[] = [new d.Paragraph({ heading: d.HeadingLevel.TITLE, alignment: d.AlignmentType.CENTER, spacing: { after: 240 }, children: [new d.TextRun(t.title.replace('[número de informe]', r.number.trim() || '[Por confirmar]'))] })];
  for (const sec of t.sections) children.push(...sectionBlocks(sec, r.sections?.find(s => s.id === sec.id), r, opts.images ?? {}));
  return new d.Document({
    creator: 'Dictamia', title: t.name,
    styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
    sections: [{
      headers: opts.draft ? { default: new d.Header({ children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: 'BORRADOR — pendiente de revisión profesional', bold: true, color: 'C00000' })] })] }) } : undefined,
      footers: { default: new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ children: ['Página ', d.PageNumber.CURRENT] })] })] }) },
      children,
    }],
  });
}

const asDataUrl = (b: Blob) => new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result as string); f.onerror = () => no(f.error); f.readAsDataURL(b); });

export async function downloadWord(t: Template, r: Report, draft: boolean, loadImage: (annexId: string) => Promise<Blob>) {
  const images: Record<string, string> = {};
  for (const a of r.annexes) images[a.id] = await asDataUrl(await loadImage(a.id));
  const blob = await d.Packer.toBlob(buildDocument(t, r, { draft, images }));
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: `${t.id}${draft ? '-borrador' : ''}.docx` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
