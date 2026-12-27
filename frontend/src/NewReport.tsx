import { useMemo, useState } from 'react';
import { api } from './api';
import { emptyMember, uid } from './model';
import { searchTemplates } from './search';
import type { Case, Member, Mode, TemplateInfo } from './types';

export interface NewData { caseData: Case; isNew: boolean; templateId: string; mode: Mode; me: { name: string; discipline: string }; team: Member[]; informants: string[] }

export function NewReport({ cases, templates, onDone, onBack }: { cases: Case[]; templates: TemplateInfo[]; onDone: (d: NewData) => void; onBack: () => void }) {
  const [step, setStep] = useState(1);
  const [caseId, setCaseId] = useState(cases[0]?.id ?? 'new');
  const [alias, setAlias] = useState('');
  const [exp, setExp] = useState('');
  const [q, setQ] = useState('');
  const [tpl, setTpl] = useState('');
  const [mode, setMode] = useState<Mode>('sola');
  const [me, setMe] = useState({ name: '', discipline: 'Trabajo social' });
  const [team, setTeam] = useState<Member[]>([]);
  const [inf, setInf] = useState('');
  const found = useMemo(() => searchTemplates(templates, q), [templates, q]);
  const isNew = caseId === 'new';
  const patch = (id: string, p: Partial<Member>) => setTeam(t => t.map(m => m.id === id ? { ...m, ...p } : m));
  const ok1 = isNew ? alias.trim() && exp.trim() : true;
  const ok3 = me.name.trim() && (mode === 'sola' || (team.length > 0 && team.every(m => m.name.trim() && m.discipline.trim())));

  const finish = () => {
    const c = isNew ? { id: uid(), alias: alias.trim(), expediente: exp.trim() } : cases.find(x => x.id === caseId)!;
    onDone({ caseData: c, isNew, templateId: tpl, mode, me, team: mode === 'acompanada' ? team : [], informants: inf.split('\n').map(s => s.trim()).filter(Boolean) });
  };

  return (
    <div className="flow !max-w-3xl">
      <h1 className="text-5xl">Nuevo informe</h1>
      <ol className="steps">{['Caso', 'Documento', 'Participación'].map((s, i) => <li key={s} className={step > i ? 'on' : ''} aria-current={step === i + 1 ? 'step' : undefined}>{s}</li>)}</ol>

      {step === 1 && <div className="drop !items-stretch !text-left">
        <h2 className="text-2xl">¿Para qué caso?</h2>
        <label htmlFor="case" className="font-bold">Caso</label>
        <select id="case" className="field" value={caseId} onChange={e => setCaseId(e.target.value)}>
          {cases.map(c => <option key={c.id} value={c.id}>{c.alias} · {c.expediente}</option>)}<option value="new">Crear un caso nuevo</option>
        </select>
        {isNew && <>
          <label htmlFor="alias" className="font-bold">Nombre corto (es el que verás en el historial)</label>
          <input id="alias" className="field" value={alias} onChange={e => setAlias(e.target.value)} placeholder="Ej.: Caso 2026-04" />
          <label htmlFor="exp" className="font-bold">N.º de expediente</label>
          <input id="exp" className="field" value={exp} onChange={e => setExp(e.target.value)} />
        </>}
      </div>}

      {step === 2 && <div className="drop !items-stretch !text-left">
        <h2 className="text-2xl">¿Qué documento entregarás?</h2>
        <input className="field" type="search" aria-label="Buscar tipo de informe" placeholder="Busca: visitas, SAVRY, exhorto, bienes…" value={q} onChange={e => setQ(e.target.value)} />
        <div role="radiogroup" aria-label="Tipo de informe" className="flex flex-col gap-2">
          {found.map(t => (
            <label key={t.id} className={`opt !h-auto !py-3 !justify-start ${tpl === t.id ? 'on' : ''}`}>
              <input type="radio" name="tpl" className="sr-only" checked={tpl === t.id} onChange={() => setTpl(t.id)} />
              <span><b>{t.number}. {t.name}</b><br /><small>{t.sections} apartados · <a href={api.wordUrl(t.id)} onClick={e => e.stopPropagation()}>Word base</a></small></span>
            </label>
          ))}
          {!found.length && <p>No hay informes con «{q}». Prueba con otra palabra.</p>}
        </div>
      </div>}

      {step === 3 && <div className="drop !items-stretch !text-left">
        <h2 className="text-2xl">¿Cómo trabajaste?</h2>
        <div className="flex gap-2" role="group" aria-label="Modalidad">
          <button className={`opt grow ${mode === 'sola' ? 'on' : ''}`} aria-pressed={mode === 'sola'} onClick={() => setMode('sola')}>Trabajé sola</button>
          <button className={`opt grow ${mode === 'acompanada' ? 'on' : ''}`} aria-pressed={mode === 'acompanada'} onClick={() => setMode('acompanada')}>Trabajé acompañada</button>
        </div>
        <label htmlFor="me" className="font-bold">Tu nombre (firma el informe)</label>
        <input id="me" className="field" value={me.name} onChange={e => setMe({ ...me, name: e.target.value })} />
        <label htmlFor="md" className="font-bold">Tu disciplina</label>
        <input id="md" className="field" value={me.discipline} onChange={e => setMe({ ...me, discipline: e.target.value })} />
        {mode === 'acompanada' && <>
          <h3 className="text-xl">Profesionales que participaron</h3>
          {team.map((m, i) => (
            <fieldset key={m.id} className="flex flex-col gap-2 border border-white/20 rounded-2xl p-3">
              <legend>Profesional {i + 1}</legend>
              <input className="field" aria-label={`Nombre de la profesional ${i + 1}`} placeholder="Nombre" value={m.name} onChange={e => patch(m.id, { name: e.target.value })} />
              <input className="field" aria-label={`Disciplina de la profesional ${i + 1}`} placeholder="Disciplina (psicología, derecho…)" value={m.discipline} onChange={e => patch(m.id, { discipline: e.target.value })} />
              <input className="field" aria-label={`Rol de la profesional ${i + 1}`} placeholder="Rol (apoyó la visita, evaluó…)" value={m.role} onChange={e => patch(m.id, { role: e.target.value })} />
              <input className="field" aria-label={`Acciones de la profesional ${i + 1}`} placeholder="Qué hizo en la diligencia" value={m.actions} onChange={e => patch(m.id, { actions: e.target.value })} />
              <label><input type="checkbox" checked={m.signs} onChange={e => patch(m.id, { signs: e.target.checked })} /> Firmará el informe</label>
              <label><input type="checkbox" checked={m.status === 'pendiente'} onChange={e => patch(m.id, { status: e.target.checked ? 'pendiente' : 'confirmado' })} /> Su aporte está pendiente</label>
              <button onClick={() => setTeam(team.filter(x => x.id !== m.id))}>Quitar</button>
            </fieldset>
          ))}
          <button onClick={() => setTeam([...team, emptyMember()])}>Agregar profesional</button>
        </>}
        <label htmlFor="inf" className="font-bold">Personas entrevistadas o informantes (una por línea)</label>
        <textarea id="inf" rows={3} value={inf} onChange={e => setInf(e.target.value)} />
      </div>}

      <div className="flex gap-3 flex-wrap">
        <button onClick={() => step === 1 ? onBack() : setStep(step - 1)}>Volver</button>
        {step < 3 && <button className="pri" disabled={step === 1 ? !ok1 : !tpl} onClick={() => setStep(step + 1)}>Continuar</button>}
        {step === 3 && <button className="pri" disabled={!ok3} onClick={finish}>Empezar</button>}
      </div>
    </div>
  );
}
