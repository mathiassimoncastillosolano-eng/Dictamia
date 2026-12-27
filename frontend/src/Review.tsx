import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { downloadWord } from './exportWord';
import { mergePending, transition, uid, unresolved } from './model';
import { requestOf } from './Questions';
import type { Annex, Case, Report, SectionOut, Template } from './types';

const MAX_IMG = 4 * 1024 * 1024;

function AnnexImage({ rid, a }: { rid: string; a: Annex }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true, made = '';
    api.annexBlob(rid, a.id).then(b => { if (live) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => undefined);
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [rid, a.id]);
  return url ? <img src={url} alt={a.caption} style={{ maxHeight: 140, objectFit: 'contain' }} /> : <p role="status">Cargando foto…</p>;
}

export function Review({ report, template, caseData, onChange, onBack, onDelete, ensureSaved }: { report: Report; template: Template; caseData: Case | undefined; onChange: (r: Report) => void; onBack: () => void; onDelete: () => void; ensureSaved: () => Promise<void> }) {
  const [askDelete, setAskDelete] = useState(false);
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

  const addAnnexes = async (files: FileList | null) => {
    for (const f of [...(files ?? [])]) {
      if (!/^image\/(png|jpeg)$/.test(f.type)) { setMsg('Solo se admiten fotos PNG o JPG.'); continue; }
      if (f.size > MAX_IMG) { setMsg('La foto supera 4 MB.'); continue; }
      const id = uid();
      try {
        await ensureSaved();                                   // el informe debe existir en el servidor antes de recibir anexos
        await api.putAnnex(ref.current.id, id, f);
        commit(r => ({ ...r, annexes: [...r.annexes, { id, caption: f.name.replace(/\.\w+$/, ''), date: '', action: '', type: 'foto', size: f.size }] }));
        setMsg('');
      } catch (e) { setMsg(e instanceof Error ? e.message : 'No se pudo subir la foto.'); }
    }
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

      {template.id === 'infraccion-con-savry' && <fieldset className="drop !items-stretch !text-left">
        <legend className="text-2xl">Registro SAVRY</legend>
        <p>Dictamia no puntúa ni aplica el SAVRY. Escribe aquí solo los registros ya validados por la profesional que aplicó el instrumento.</p>
        <label htmlFor="sv-r" className="font-bold">Profesional que aplicó el instrumento</label>
        <input id="sv-r" className="field" value={report.savry.responsable} onChange={e => commit(r => ({ ...r, savry: { ...r.savry, responsable: e.target.value } }))} />
        <label htmlFor="sv-f" className="font-bold">Fecha de aplicación</label>
        <input id="sv-f" className="field" value={report.savry.fecha} onChange={e => commit(r => ({ ...r, savry: { ...r.savry, fecha: e.target.value } }))} />
        <label htmlFor="sv-v" className="font-bold">Versión del instrumento</label>
        <input id="sv-v" className="field" value={report.savry.version} onChange={e => commit(r => ({ ...r, savry: { ...r.savry, version: e.target.value } }))} />
        <label><input type="checkbox" disabled={!report.savry.responsable.trim()} checked={report.savry.validado} onChange={e => commit(r => ({ ...r, savry: { ...r.savry, validado: e.target.checked } }))} /> Estos registros están validados por la profesional responsable</label>
      </fieldset>}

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
            <AnnexImage rid={report.id} a={a} />
            <input className="field" aria-label={`Leyenda del anexo ${i + 1}`} placeholder="Leyenda" value={a.caption} onChange={e => setAnnex(a.id, { caption: e.target.value })} />
            <input className="field" aria-label={`Fecha del anexo ${i + 1}`} placeholder="Fecha" value={a.date} onChange={e => setAnnex(a.id, { date: e.target.value })} />
            <input className="field" aria-label={`Diligencia del anexo ${i + 1}`} placeholder="Diligencia asociada" value={a.action} onChange={e => setAnnex(a.id, { action: e.target.value })} />
            <div className="flex gap-2"><button disabled={i === 0} onClick={() => move(i, -1)}>Subir</button><button disabled={i === report.annexes.length - 1} onClick={() => move(i, 1)}>Bajar</button>
              <button onClick={() => { commit(r => ({ ...r, annexes: r.annexes.filter(x => x.id !== a.id) })); void api.deleteAnnex(report.id, a.id).catch(() => undefined); }}>Quitar</button></div>
          </div>
        ))}
      </section>}

      <p role="alert" className="min-h-6">{msg}</p>
      <div className="flex gap-3 flex-wrap">
        <button onClick={onBack}>Volver</button>
        {askDelete
          ? <span role="alertdialog">Se borrarán el informe, sus versiones y sus anexos del servidor. <button className="pri" onClick={onDelete}>Sí, eliminar</button> <button onClick={() => setAskDelete(false)}>Cancelar</button></span>
          : <button onClick={() => setAskDelete(true)}>Eliminar informe</button>}
        <button onClick={() => downloadWord(template, report, true, id => api.annexBlob(report.id, id))}>Descargar borrador</button>
        {report.status !== 'revisado'
          ? <button className="pri" disabled={left.length > 0} onClick={() => onChange(transition(report, 'revisado'))}>Marcar como revisado</button>
          : <button className="pri" onClick={() => downloadWord(template, report, false, id => api.annexBlob(report.id, id))}>Descargar final</button>}
      </div>
    </div>
  );
}
