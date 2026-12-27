import { useState, type ReactNode } from 'react';
import { emptyMember, uid } from './model';
import { DatePicker, Select, Stepper } from './ui';
import type { Case, Member, Mode, TemplateInfo } from './types';

export interface NewData { caseData: Case; isNew: boolean; templateId: string; mode: Mode; me: { name: string; discipline: string }; team: Member[]; informants: string[]; number: string; facts: Record<string, string> }

const STEPS = ['Informe', 'Expediente', 'Profesionales', 'Personas'];
const split = (n: string) => { const [type, ...rest] = n.split(' · '); return [type, rest.join(' · ')]; };
const dmy = (d: string) => d.split('-').reverse().join('/');
const rolesFor = (id: string) =>
  id.startsWith('infraccion') || id.startsWith('tutelar') ? ['Persona adolescente', 'Madre', 'Padre', 'Responsable del cuidado']
  : id.startsWith('apoyos') ? ['Persona que requiere apoyo', 'Persona propuesta como apoyo', 'Familiar']
  : id.startsWith('adopcion') ? ['Solicitante', 'Niña, niño o adolescente', 'Familiar']
  : id.startsWith('violencia') ? ['Persona denunciante', 'Persona denunciada', 'Niña, niño o adolescente']
  : ['Demandante', 'Demandado', 'Niña, niño o adolescente', 'Familiar'];

const F = ({ label, children }: { label: string; children: ReactNode }) => <label className="flex flex-col gap-1 font-bold">{label}{children}</label>;

export function NewReport({ templates, onDone, onBack }: { cases: Case[]; templates: TemplateInfo[]; onDone: (d: NewData) => void; onBack: () => void }) {
  const [step, setStep] = useState(0);
  const [type, setType] = useState('');
  const [tpl, setTpl] = useState('');
  const [v, setV] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<Mode>('sola');
  const [me, setMe] = useState({ name: '', discipline: 'Trabajo social' });
  const [meRole, setMeRole] = useState('');
  const [meSigns, setMeSigns] = useState(false);
  const [team, setTeam] = useState<Member[]>([]);
  const [who, setWho] = useState(0);
  const [page, setPage] = useState(0);
  const [people, setPeople] = useState([{ name: '', role: '' }]);

  const exhorto = tpl.includes('exhorto');
  const memo = /^(conciliacion|regimen-visitas-razon|seguimiento|violencia|tutelar)/.test(tpl);
  const input = (k: string, label: string, kind = 'text') => <F label={label}><input className="field" type={kind} maxLength={300} value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: e.target.value })} /></F>;
  const patch = (i: number, p: Partial<Member>) => setTeam(t => t.map((m, j) => j === i ? { ...m, ...p } : m));
  const resize = (total: number) => { const n = Math.min(8, Math.max(1, total - 1)); setTeam(t => Array.from({ length: n }, (_, i) => t[i] ?? { ...emptyMember(), signs: false })); };

  const dates = !!v.diligencia && !!v.emision && v.emision >= v.diligencia;
  const ok = [
    !!tpl,
    ['expediente', 'numero', 'autoridad', 'motivo', ...(exhorto ? ['origen', 'exhorto'] : [])].every(k => v[k]?.trim()) && dates,
    !!me.name.trim() && !!meRole.trim() && (mode === 'sola' ? meSigns : team.every(m => m.name.trim() && m.discipline.trim() && m.role.trim()) && (meSigns || team.some(m => m.signs))),
    people.every(p => p.name.trim() && p.role.trim()),
  ];
  const signers = [...(meSigns ? [me.name] : []), ...(mode === 'acompanada' ? team.filter(m => m.signs).map(m => m.name) : [])].filter(Boolean).join(', ');

  const finish = () => {
    const [kind, sub] = split(templates.find(t => t.id === tpl)!.name);
    const exp = v.expediente.trim(), day = dmy(v.diligencia);
    const facts: Record<string, string> = {
      tipo_de_informe: kind, subtipo_de_informe: sub, numero_de_informe: v.numero,
      numero_de_expediente: exp, expediente: exp, juzgado: v.autoridad, motivo_de_intervencion: v.motivo, asunto: v.motivo,
      fecha: dmy(v.emision), fecha_de_emision: dmy(v.emision), fecha_de_diligencia: day,
      fecha_de_entrevista_y_visita: day, fecha_de_visita: day, fecha_de_evaluacion: day,
      profesional_responsable: `${me.name}, ${me.discipline}, ${meRole}`, firmantes_confirmados: signers,
      ...(memo && v.ref ? { ref: v.ref } : {}),
      ...(exhorto ? { autoridad_de_origen: v.origen, referencia_del_exhorto: v.exhorto } : {}),
    };
    people.forEach((p, i) => { facts[`persona_evaluada.${i + 1}`] = `${p.name} (${p.role})`; });
    onDone({ caseData: { id: uid(), alias: exp, expediente: exp }, isNew: true, templateId: tpl, mode, me, team: mode === 'acompanada' ? team : [], informants: people.map(p => `${p.name} (${p.role})`), number: v.numero.trim(), facts });
  };

  return (
    <div className="flow wiz">
      <h1 className="text-5xl">Nuevo informe</h1>
      <ol className="steps">{STEPS.map((s, i) => <li key={s} className={step >= i ? 'on' : ''} aria-current={step === i ? 'step' : undefined}>{s}</li>)}</ol>
      <div className={`drop wiz-grid !text-left ${step === 1 ? 'three' : ''}`}>
        {step === 0 && <>
          <Select label="Tipo de informe" value={type} onChange={x => { setType(x); setTpl(''); }} options={[...new Set(templates.map(t => split(t.name)[0]))].map(x => ({ value: x, label: x }))} />
          <Select label="Subtipo de informe" value={tpl} disabled={!type} onChange={setTpl} options={templates.filter(t => split(t.name)[0] === type).map(t => ({ value: t.id, label: split(t.name)[1] }))} />
        </>}
        {step === 1 && <>
          {input('expediente', 'Número de expediente')}
          {input('numero', 'Número de informe')}
          <DatePicker label="Fecha de diligencia" value={v.diligencia ?? ''} onChange={x => setV({ ...v, diligencia: x })} />
          <DatePicker label="Fecha de emisión" value={v.emision ?? ''} onChange={x => setV({ ...v, emision: x })} />
          {v.diligencia && v.emision && !dates && <p role="alert">La emisión no puede ser anterior a la diligencia.</p>}
          {input('autoridad', 'Juzgado o autoridad')}
          {exhorto && <>{input('origen', 'Autoridad de origen')}{input('exhorto', 'Referencia del exhorto')}</>}
          {memo && input('ref', 'Referencia (opcional)')}
          <div className="wide"><F label="Motivo de intervención"><textarea rows={3} maxLength={1000} value={v.motivo ?? ''} onChange={e => setV({ ...v, motivo: e.target.value })} /></F></div>
        </>}
        {step === 2 && <>
          <Select label="Modalidad de trabajo" value={mode} onChange={x => { setMode(x as Mode); if (x === 'acompanada' && !team.length) resize(2); }} options={[{ value: 'sola', label: 'Individual' }, { value: 'acompanada', label: 'Acompañado' }]} />
          {mode === 'acompanada' && <Stepper label="Cantidad de profesionales (contándote)" value={team.length + 1} min={2} max={9} onChange={resize} />}
          <F label="Tu nombre"><input className="field" value={me.name} onChange={e => setMe({ ...me, name: e.target.value })} /></F>
          <F label="Tu disciplina"><input className="field" value={me.discipline} onChange={e => setMe({ ...me, discipline: e.target.value })} /></F>
          <F label="Tu función"><input className="field" value={meRole} onChange={e => setMeRole(e.target.value)} /></F>
          <label><input type="checkbox" checked={meSigns} onChange={e => setMeSigns(e.target.checked)} /> Confirmo que firmo el informe</label>
          {mode === 'acompanada' && <div className="chips">{team.map((m, i) => <button key={m.id} aria-pressed={i === Math.min(who, team.length - 1)} onClick={() => setWho(i)}>Profesional {i + 2}{m.name && m.discipline && m.role ? ' ✓' : ''}</button>)}</div>}
          {mode === 'acompanada' && team.map((m, i) => i === Math.min(who, team.length - 1) && <fieldset key={m.id} className="grid gap-2 sm:grid-cols-3 border border-white/20 rounded-2xl p-3">
            <legend>Profesional {i + 2}</legend>
            {(['name', 'discipline', 'role'] as const).map((k, n) => { const label = ['Nombre', 'Disciplina', 'Función'][n]; return <input key={k} className="field" aria-label={`${label} del profesional ${i + 2}`} placeholder={label} value={m[k]} onChange={e => patch(i, { [k]: e.target.value })} />; })}
            <label><input type="checkbox" checked={m.signs} onChange={e => patch(i, { signs: e.target.checked })} /> Firma confirmada</label>
          </fieldset>)}
          <p>Firmantes confirmados: {signers || 'ninguno todavía'}</p>
        </>}
        {step === 3 && <>
          {people.map((p, i) => Math.floor(i / 3) === page && <div key={i} className="person">
            <input className="field grow" aria-label={`Nombre de la persona evaluada ${i + 1}`} placeholder="Nombre" value={p.name} onChange={e => setPeople(people.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
            <div className="grow"><Select hide label={`Rol de la persona evaluada ${i + 1}`} empty="Rol" value={p.role} options={[...rolesFor(tpl), 'Otra persona informante'].map(r => ({ value: r, label: r }))} onChange={r => setPeople(people.map((x, j) => j === i ? { ...x, role: r } : x))} /></div>
            {people.length > 1 && <button onClick={() => { setPeople(people.filter((_, j) => j !== i)); setPage(Math.floor(Math.max(0, people.length - 2) / 3)); }}>Quitar</button>}
          </div>)}
          <button className="add" disabled={people.length >= 20} onClick={() => { setPeople([...people, { name: '', role: '' }]); setPage(Math.floor(people.length / 3)); }}>+ Agregar persona</button>
          {people.length > 3 && <div className="chips wide">{Array.from({ length: Math.ceil(people.length / 3) }, (_, i) => <button key={i} aria-pressed={i === page} onClick={() => setPage(i)}>Página {i + 1}</button>)}</div>}
        </>}
      </div>
      <div className="flex gap-3 flex-wrap">
        <button onClick={() => step ? setStep(step - 1) : onBack()}>Volver</button>
        <button className="pri" disabled={!ok[step]} onClick={() => step < 3 ? setStep(step + 1) : finish()}>{step < 3 ? 'Continuar' : 'Ir al dictado'}</button>
      </div>
    </div>
  );
}
