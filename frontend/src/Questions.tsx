import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { mergePending, story, teamPayload, factsOf } from './model';
import type { AnswerStatus, Case, QA, Report, Template } from './types';

const OPTS: [AnswerStatus, string][] = [['respondido', 'Respondida'], ['por_confirmar', 'Por confirmar'], ['no_se_obtuvo', 'No se obtuvo'], ['no_se_realizo', 'No se realizó'], ['no_aplica', 'No aplica']];

export const requestOf = (r: Report, c: Case | undefined, only?: string[]) => ({
  template: r.templateId, mode: r.mode, team: teamPayload(r), story: story(r), facts: factsOf(r, c), only,
  answers: r.answers.map(a => ({ q: a.q, a: a.a, status: a.status === 'respondido' && !a.a.trim() ? 'por_confirmar' : a.status })),
});

export function Questions({ report, template, caseData, onChange, onGenerated, onBack }: { report: Report; template: Template; caseData: Case | undefined; onChange: (r: Report) => void; onGenerated: (r: Report) => void; onBack: () => void }) {
  const [state, setState] = useState<'cargando' | 'listo' | 'generando'>(report.asked ? 'listo' : 'cargando');
  const [err, setErr] = useState('');
  const asked = useRef(false);
  const latest = useRef(report); latest.current = report;

  const generate = async (r: Report) => {
    setState('generando'); setErr('');
    try {
      const d = await api.draft(requestOf(r, caseData));
      const skipped = r.answers.filter(a => a.status === 'por_confirmar' || (a.status === 'respondido' && !a.a.trim())).map(a => `Pregunta sin responder: ${a.q}`);
      onGenerated({ ...r, sections: d.sections, demo: d.demo, pending: mergePending([], [...d.pending, ...skipped]), status: 'borrador', updatedAt: Date.now() });
    } catch (e) { setErr(e instanceof Error ? e.message : 'No se pudo generar.'); setState('listo'); }
  };

  const load = async () => {
    setState('cargando'); setErr('');
    try {
      const r = await api.questions(requestOf(latest.current, caseData));
      const qa: QA[] = r.questions.map(q => ({ q, a: '', status: 'respondido' }));
      const next = { ...latest.current, asked: true, answers: qa, status: 'preguntas' as const, updatedAt: Date.now() };
      onChange(next);
      if (!qa.length) await generate(next); else setState('listo');
    } catch (e) { setErr(e instanceof Error ? e.message : 'No se pudieron generar las preguntas.'); setState('listo'); }
  };

  useEffect(() => { if (!report.asked && !asked.current) { asked.current = true; void load(); } }, []); // eslint-disable-line

  const set = (i: number, p: Partial<QA>) => onChange({ ...report, answers: report.answers.map((a, j) => j === i ? { ...a, ...p } : a), updatedAt: Date.now() });

  if (state !== 'listo') return <div role="status" className="flow items-center"><div className="orb" aria-hidden><div className="core"><div className="wave">{Array.from({ length: 24 }, (_, i) => <i key={i} />)}</div></div></div><h2 className="text-3xl">{state === 'cargando' ? 'Revisando tu relato' : 'Armando tu informe'}</h2></div>;

  return (
    <div className="flow !max-w-3xl">
      <h1 className="text-5xl">Unas preguntas sobre el caso</h1>
      <p>{template.name}</p>
      <div className="drop !items-stretch !text-left">
        {report.answers.map((a, i) => (
          <div key={a.q} className="flex flex-col gap-2">
            <label htmlFor={`q${i}`} className="font-bold">{a.q}</label>
            <textarea id={`q${i}`} rows={2} value={a.a} onChange={e => set(i, { a: e.target.value })} />
            <select className="field" aria-label={`Estado de la respuesta ${i + 1}`} value={a.status} onChange={e => set(i, { status: e.target.value as AnswerStatus })}>{OPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
        ))}
        {!report.answers.length && <p>Tu relato es suficiente. Puedes generar el informe.</p>}
      </div>
      <p role="alert" className="min-h-6">{err}</p>
      <div className="flex gap-3 flex-wrap">
        <button onClick={onBack}>Volver al relato</button>
        {!report.asked && <button onClick={load}>Reintentar preguntas</button>}
        <button onClick={() => generate({ ...report, answers: report.answers.map(a => a.a.trim() ? a : { ...a, status: 'por_confirmar' }) })}>Omitir preguntas</button>
        <button className="pri" onClick={() => generate(report)}>Generar informe</button>
      </div>
    </div>
  );
}
