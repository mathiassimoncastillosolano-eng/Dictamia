import { Select } from './ui';
import { useState } from 'react';
import { norm } from './search';
import type { Case, Report, Store, TemplateInfo } from './types';

export const STATUS: Record<Report['status'], string> = { dictado: 'En dictado', preguntas: 'Con preguntas', borrador: 'Borrador', revisado: 'Revisado' };

export function Home({ store, templates, onNew, onOpen, onLogout }: { store: Store; templates: TemplateInfo[]; onNew: () => void; onOpen: (r: Report) => void; onLogout?: () => void }) {
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const caseOf = (r: Report): Case | undefined => store.cases.find(c => c.id === r.caseId);
  const nameOf = (r: Report) => templates.find(t => t.id === r.templateId)?.name ?? r.templateId;
  const sorted = [...store.reports].sort((a, b) => b.updatedAt - a.updatedAt);
  const list = sorted.filter(r => (!st || r.status === st) && (!q || norm(`${caseOf(r)?.alias} ${caseOf(r)?.expediente} ${nameOf(r)}`).includes(norm(q))));
  const last = sorted.find(r => r.status !== 'revisado');
  return (
    <div className="flow !max-w-3xl">
      <h1 className="text-5xl">¿Qué haremos hoy?</h1>
      <div className="flex flex-wrap gap-3">
        <button className="pri" onClick={onNew}>Nuevo informe</button>
        {last && <button onClick={() => onOpen(last)}>Continuar borrador</button>}
        {onLogout && <button onClick={onLogout}>Cerrar sesión</button>}
      </div>
      <div className="drop !items-stretch !text-left">
        <h2 className="text-2xl">Historial</h2>
        <div className="flex flex-wrap gap-2">
          <input className="field" aria-label="Buscar por expediente o tipo" placeholder="Buscar expediente o tipo" value={q} onChange={e => setQ(e.target.value)} />
          <Select hide label="Filtrar por estado" empty="Todos" value={st} onChange={setSt} options={[{ value: '', label: 'Todos' }, ...Object.entries(STATUS).map(([k, v]) => ({ value: k, label: String(v) }))]} />
        </div>
        {!list.length && <p>{store.reports.length ? 'Ningún informe coincide con la búsqueda.' : 'Aún no tienes informes. Empieza con «Nuevo informe».'}</p>}
        {list.map(r => (
          <button key={r.id} className="hist" onClick={() => onOpen(r)}>
            <span className="grow"><b>{caseOf(r)?.alias ?? 'Caso'}</b><br /><small>{nameOf(r)}</small></span>
            <small>{STATUS[r.status]}<br />{new Date(r.updatedAt).toLocaleDateString('es-PE')}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
