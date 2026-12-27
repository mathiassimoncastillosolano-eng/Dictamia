import { useRef, useState } from 'react';
import { api } from './api';
import { downloadWord } from './exportWord';
import { mergePending, transition, uid, unresolved } from './model';
import { requestOf } from './Questions';
import type { Annex, Case, Report, SectionOut, Template } from './types';

const MAX_IMG = 4 * 1024 * 1024;

export function Review({ report, template, caseData, onChange, onBack }: { report: Report; template: Template; caseData: Case | undefined; onChange: (r: Report) => void; onBack: () => void }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const left = unresolved(report, template);
  const ref = useRef(report); ref.current = report;
  const touch = (r: Report): Report => ({ ...r, status: r.status === 'revisado' ? 'borrador' : r.status, updatedAt: Date.now() });
  // commit parte siempre del último estado, así varios cambios seguidos (p. ej. subir varias fotos) no se pisan.
  const commit = (fn: (r: Report) => Report) => { const next = touch(fn(ref.current)); ref.current = next; onChange(next); };
  const upd = (id: string, fn: (s: SectionOut) => SectionOut) => commit(r => ({ ...r, sections: (r.sections ?? []).map(s => s.id === id ? fn(s) : s) }));

  const regenerate = async (id: string) => {
    setConfirm(''); setBusy(id); setMsg('');
    try {
      const d = await api.draft(requestOf(report, caseData, [id]));
      const fresh = d.sections[0];
      commit(r => ({ ...r, sections: (r.sections ?? []).map(s => s.id === id ? fresh : s), pending: mergePending(r.pending, d.pending) }));
    } catch (e) { setMsg(e instanceof Error ? e.message : 'No se pudo regenerar la sección.'); }
    setBusy('');
  };

  const addAnnexes = (files: FileList | null) => {
    [...(files ?? [])].forEach(f => {
      if (!/^image\/(png|jpeg)$/.test(f.type)) { setMsg('Solo se admiten fotos PNG o JPG.'); return; }
      if (f.size > MAX_IMG) { setMsg('La foto supera 4 MB.'); return; }
      const rd = new FileReader();
      rd.onload = () => commit(r => ({ ...r, annexes: [...r.annexes, { id: uid(), caption: f.name.replace(/\.\w+$/, ''), date: '', action: '', type: 'foto', dataUrl: rd.result as string }] }));
      rd.readAsDataURL(f);
    });
  };
  const setAnnex = (id: string, p: Partial<Annex>) => commit(r => ({ ...r, annexes: r.annexes.map(a => a.id === id ? { ...a, ...p } : a) }));
  const move = (i: number, d: number) => commit(r => { const a = [...r.annexes]; [a[i], a[i + d]] = [a[i + d], a[i]]; return { ...r, annexes: a }; });

  const hasAnnex = template.sections.some(s => s.attach);
  return (
    <div className="flow !max-w-3xl">
      <h1 className="text-5xl">Revisa tu informe</h1>
      <p>{template.name} · v{template.version} {report.demo && <b>· Demostración: texto no real</b>}</p>

      <div className="drop !items-stretch !text-left" aria-label="Pendientes">
        <h2 className="text-2xl">{left.length ? `Pendientes (${left.length})` : 'Todo revisado'}</h2>
        <label htmlFor="num" className="font-bold">N.º de informe</label>
        <input id="num" className="field" value={report.number} onChange={e => commit(r => ({ ...r, number: e.target.value }))} />
        {left.length > 0 && <ul className="list-disc pl-5">{left.map(l => <li key={l}>{l}</li>)}</ul>}
        {report.pending.map((p, i) => <label key={p.text}><input type="checkbox" checked={p.done} onChange={e => commit(r => ({ ...r, pending: r.pending.map((x, j) => j === i ? { ...x, done: e.target.checked } : x) }))} /> {p.text}</label>)}
      </div>

      {template.sections.map(sec => {
        const o = report.sections?.find(s => s.id === sec.id);
        if (!o || sec.attach) return null;
        const Tag = (sec.level === 1 ? 'h2' : 'h3') as 'h2';
        return (
          <section key={sec.id} className="drop !items-stretch !text-left" style={{ marginLeft: Math.max(0, sec.level - 1) * 12 }} aria-labelledby={`h-${sec.id}`}>
            <Tag id={`h-${sec.id}`} className="text-2xl">{sec.title}</Tag>
            {!sec.container && !sec.table && !sec.attach && <textarea aria-label={`Texto de ${sec.title}`} rows={5} value={o.text} onChange={e => upd(sec.id, s => ({ ...s, text: e.target.value }))} />}
            {sec.table?.kind === 'ficha' && sec.table.fields?.map(f => (
              <div key={f.key} className="flex flex-col gap-1"><label htmlFor={`${sec.id}-${f.key}`}>{f.label}</label>
                <input id={`${sec.id}-${f.key}`} className="field" value={o.fields[f.key] ?? ''} onChange={e => upd(sec.id, s => ({ ...s, fields: { ...s.fields, [f.key]: e.target.value } }))} /></div>
            ))}
            {sec.table?.kind === 'grid' && Array.isArray(sec.table.columns) && <div className="overflow-x-auto"><table className="w-full">
              <thead><tr>{sec.table.columns.map(c => <th key={c} scope="col">{c}</th>)}<th><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>{o.rows.map((row, ri) => <tr key={ri}>{(sec.table!.columns as string[]).map((c, ci) => <td key={c}><input className="field" aria-label={`${c}, fila ${ri + 1}`} value={row[ci] ?? ''} onChange={e => upd(sec.id, s => ({ ...s, rows: s.rows.map((r, k) => k === ri ? r.map((v, m) => m === ci ? e.target.value : v) : r) }))} /></td>)}
                <td><button aria-label={`Quitar fila ${ri + 1}`} onClick={() => upd(sec.id, s => ({ ...s, rows: s.rows.filter((_, k) => k !== ri) }))}>×</button></td></tr>)}</tbody></table>
              <button onClick={() => upd(sec.id, s => ({ ...s, rows: [...s.rows, (sec.table!.columns as string[]).map(() => '')] }))}>Agregar fila</button></div>}
            {o.sources.length > 0 && <small>Fuentes: {o.sources.join(' · ')}</small>}
            {!sec.container && !sec.attach && (confirm === sec.id
              ? <p role="alertdialog">Se reemplazará el contenido de esta sección, incluidas tus ediciones. <button className="pri" onClick={() => regenerate(sec.id)}>Sí, reemplazar</button> <button onClick={() => setConfirm('')}>Cancelar</button></p>
              : <button disabled={!!busy} onClick={() => setConfirm(sec.id)}>{busy === sec.id ? 'Regenerando…' : 'Regenerar esta sección'}</button>)}
          </section>
        );
      })}

      {hasAnnex && <section className="drop !items-stretch !text-left" aria-label="Administrar anexos">
        <h2 className="text-2xl">Anexos</h2>
        <label className="btn">Agregar fotos<input type="file" accept="image/png,image/jpeg" multiple onChange={e => { addAnnexes(e.target.files); e.target.value = ''; }} /></label>
        {report.annexes.map((a, i) => (
          <div key={a.id} className="flex flex-col gap-2 border border-white/20 rounded-2xl p-3">
            <b>Anexo {i + 1}</b>
            {a.dataUrl && <img src={a.dataUrl} alt={a.caption} style={{ maxHeight: 140, objectFit: 'contain' }} />}
            <input className="field" aria-label={`Leyenda del anexo ${i + 1}`} placeholder="Leyenda" value={a.caption} onChange={e => setAnnex(a.id, { caption: e.target.value })} />
            <input className="field" aria-label={`Fecha del anexo ${i + 1}`} placeholder="Fecha" value={a.date} onChange={e => setAnnex(a.id, { date: e.target.value })} />
            <input className="field" aria-label={`Diligencia del anexo ${i + 1}`} placeholder="Diligencia asociada" value={a.action} onChange={e => setAnnex(a.id, { action: e.target.value })} />
            <div className="flex gap-2"><button disabled={i === 0} onClick={() => move(i, -1)}>Subir</button><button disabled={i === report.annexes.length - 1} onClick={() => move(i, 1)}>Bajar</button>
              <button onClick={() => commit(r => ({ ...r, annexes: r.annexes.filter(x => x.id !== a.id) }))}>Quitar</button></div>
          </div>
        ))}
      </section>}

      <p role="alert" className="min-h-6">{msg}</p>
      <div className="flex gap-3 flex-wrap">
        <button onClick={onBack}>Volver</button>
        <button onClick={() => downloadWord(template, report, true)}>Descargar borrador</button>
        {report.status !== 'revisado'
          ? <button className="pri" disabled={left.length > 0} onClick={() => onChange(transition(report, 'revisado'))}>Marcar como revisado</button>
          : <button className="pri" onClick={() => downloadWord(template, report, false)}>Descargar final</button>}
      </div>
    </div>
  );
}
