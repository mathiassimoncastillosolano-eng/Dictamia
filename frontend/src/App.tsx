import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ApiError, api, type ServerReport } from './api';
import { Dictate } from './Dictate';
import { Login } from './Login';
import { loadStore, newReport, normalize, saveStore } from './model';
import { Boot, Loader } from './Boot';
import { NewReport, type NewData } from './NewReport';
import { Questions } from './Questions';
import { Review } from './Review';
import { Sync, type Conflict, type SaveState } from './sync';
import type { Case, Report, Store, Template, TemplateInfo } from './types';

type Screen = 'home' | 'new' | 'dictate' | 'questions' | 'review';
const SAVE_TEXT: Record<SaveState, string> = {
  idle: '', guardando: 'Guardando…', guardado: 'Guardado en el servidor',
  sin_conexion: 'Sin conexión: tus cambios están a salvo en este equipo y se guardarán al volver.', conflicto: 'Resuelve el conflicto para seguir guardando.', error: 'No se pudo guardar.',
};
const fromServer = (sr: ServerReport): Report => normalize({ ...(sr.data as unknown as Report), id: sr.id, rev: sr.rev });

export default function App() {
  const [user, setUser] = useState<{ email: string; demo: boolean; open: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [store, setStore] = useState<Store>({ cases: [], reports: [] });
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [cache, setCache] = useState<Record<string, Template>>({});
  const [screen, setScreen] = useState<Screen>('home');
  const [booted, setBooted] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [curId, setCurId] = useState('');
  const [note, setNote] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [conflicts, setConflicts] = useState<Record<string, Conflict>>({});
  const loading = useRef('');
  const storeRef = useRef(store); storeRef.current = store;
  const dirty = useRef(new Set<string>());
  const email = useRef('');

  const mirror = (s: Store) => { if (email.current && !saveStore(email.current, { ...s, dirty: [...dirty.current] })) setNote('Este navegador se quedó sin espacio para la copia local. Tus datos siguen en el servidor.'); };
  const apply = (fn: (s: Store) => Store) => { const next = fn(storeRef.current); storeRef.current = next; setStore(next); mirror(next); };

  const sync = useRef<Sync | undefined>(undefined);
  if (!sync.current) sync.current = new Sync({
    cases: () => storeRef.current.cases,
    onRev: (id, rev) => apply(s => ({ ...s, reports: s.reports.map(r => r.id === id ? { ...r, rev } : r) })),
    onState: (s, d) => { setSaveState(s); if (s === 'error' && d) setNote(d); },
    onConflict: c => setConflicts(x => ({ ...x, [c.id]: c })),
    onRejected: (id, e) => {
      const pend = (e.body?.pending as string[] | undefined) ?? [];
      setNote(e.code === 'pendientes' ? `El servidor no permite marcarlo como revisado todavía: ${pend.join('; ')}` : e.message);
      apply(s => ({ ...s, reports: s.reports.map(r => r.id === id && r.status === 'revisado' ? { ...r, status: 'borrador' } : r) }));
    },
    onDirty: (id, d) => { if (d) dirty.current.add(id); else dirty.current.delete(id); mirror(storeRef.current); },
  });

  const enter = useCallback(async (mail: string, demo: boolean, open = false) => {
    email.current = mail; setUser({ email: mail, demo, open }); setScreen('home');
    const local = loadStore(mail);
    dirty.current = new Set(local.dirty ?? []);
    let st: Store = { cases: local.cases, reports: local.reports };
    try {
      const [cases, reports] = await Promise.all([api.cases(), api.reports()]);
      const server = reports.map(fromServer);
      const merged: Report[] = [];
      for (const sr of server) {
        const mine = local.reports.find(r => r.id === sr.id);
        if (mine && dirty.current.has(sr.id)) {
          if (mine.rev === sr.rev) { merged.push(mine); sync.current!.schedule(mine); }
          else { merged.push(mine); sync.current!.block({ id: sr.id, serverRev: sr.rev, serverData: reports.find(x => x.id === sr.id)!.data }, mine); }
        } else merged.push(sr);
      }
      for (const mine of local.reports) if (!server.some(r => r.id === mine.id) && dirty.current.has(mine.id)) { merged.push(mine); sync.current!.schedule(mine); }
      const ids = new Set(cases.map(c => c.id));
      st = { cases: [...cases, ...local.cases.filter(c => !ids.has(c.id) && merged.some(r => r.caseId === c.id))], reports: merged.sort((a, b) => b.updatedAt - a.updatedAt) };
    } catch { setNote('Sin conexión con el servidor: se muestran los datos guardados en este equipo.'); }
    storeRef.current = st; setStore(st);
    try { setTemplates(await api.templates()); } catch (e) { setNote(e instanceof Error ? e.message : 'No se pudo cargar el catálogo.'); }
  }, []);

  useEffect(() => { if (!booted) return; api.me().then(m => enter(m.email, m.demo, m.open)).catch(async e => {
    if (e?.status === 401) return;
    await enter('local', false, true); setNote('No hay conexión con el servidor. Puedes llenar el formulario, pero para transcribir y generar debes iniciar el backend.');
  }).finally(() => setReady(true)); }, [enter, booted]);
  useEffect(() => () => sync.current?.dispose(), []);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (storeRef.current.reports.length) e.preventDefault(); };
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h);
  }, []);

  const cur = store.reports.find(r => r.id === curId);
  useEffect(() => {
    if (!cur || cache[cur.templateId] || loading.current === cur.templateId) return;
    loading.current = cur.templateId;
    api.template(cur.templateId).then(t => setCache(c => ({ ...c, [t.id]: t }))).catch(e => setNote(e instanceof ApiError ? e.message : 'No se pudo cargar la plantilla.')).finally(() => { loading.current = ''; });
  }, [cur, cache]);

  const setReport = (r: Report) => { apply(s => ({ ...s, reports: s.reports.map(x => x.id === r.id ? { ...r, rev: x.rev } : x) })); sync.current!.schedule({ ...r, rev: storeRef.current.reports.find(x => x.id === r.id)?.rev ?? r.rev }); };
  const open = (r: Report) => { setCurId(r.id); setNote(''); setScreen(r.status === 'dictado' ? 'dictate' : r.status === 'preguntas' ? 'questions' : 'review'); };

  const logout = async () => {
    await Promise.all(storeRef.current.reports.map(r => sync.current!.flush(r.id)));
    await api.logout().catch(() => undefined);
    email.current = ''; dirty.current.clear(); setUser(null); setStore({ cases: [], reports: [] }); storeRef.current = { cases: [], reports: [] }; setCache({}); setSaveState('idle'); setConflicts({});
  };

  const create = async (d: NewData) => {
    const t = await api.template(d.templateId);
    setCache(c => ({ ...c, [t.id]: t }));
    const r = { ...newReport(d.caseData, t, d.mode, d.me, d.team, d.informants, user?.demo ?? false), number: d.number, facts: d.facts };
    apply(s => ({ cases: d.isNew ? [...s.cases, d.caseData] : s.cases, reports: [r, ...s.reports] }));
    sync.current!.schedule(r);
    setCurId(r.id); setScreen('dictate');
  };

  const remove = async () => {
    if (!cur) return;
    try { await api.deleteReport(cur.id); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) { setNote(e instanceof Error ? e.message : 'No se pudo eliminar.'); return; } }
    sync.current!.forget(cur.id);
    apply(s => ({ ...s, reports: s.reports.filter(r => r.id !== cur.id) }));
    setCurId(''); setScreen('home'); setNote('Informe eliminado del servidor.');
  };

  const conflict = cur ? conflicts[cur.id] : undefined;
  const resolve = (useServer: boolean) => {
    if (!cur || !conflict) return;
    if (useServer) {
      const sr = normalize({ ...(conflict.serverData as unknown as Report), id: cur.id, rev: conflict.serverRev });
      apply(s => ({ ...s, reports: s.reports.map(r => r.id === cur.id ? sr : r) }));
      sync.current!.useServer(cur.id, conflict.serverRev);
    } else sync.current!.keepMine(cur.id, conflict.serverRev);
    setConflicts(({ [cur.id]: _x, ...rest }) => rest);
  };

  const tpl = cur ? cache[cur.templateId] : undefined;
  const view = !user ? 'login' : screen + curId;
  if (!booted || !ready) return <Boot onDone={() => setBooted(true)} />;

  return (
    <MotionConfig reducedMotion="user">
      <div className="app">
        <div className="sky" aria-hidden><b /><b /><b /></div>
        {user && <nav className="side" aria-label="Informes">
          <div className="brand"><svg width="56" height="56" viewBox="0 0 56 56" aria-hidden><path d="M28 1a27 27 0 1 1 0 54H4a3 3 0 0 1-3-3V28A27 27 0 0 1 28 1z" fill="#f5ecd7"/><path d="M19 15h9a13 13 0 0 1 0 26h-9z" fill="none" stroke="#0b1c33" strokeWidth="4"/><path d="M25 25v6M29 22v12M33 25v6" stroke="#a98a4b" strokeWidth="2"/></svg>Dictamia</div>
          <button onClick={() => { setCurId(''); setFormKey(k => k + 1); setScreen('home'); }}>Nuevo informe</button>
          <h3>Historial</h3>
          <div className="hist-list">{store.reports.map(r => <button key={r.id} className="hist" aria-current={r.id === curId ? 'page' : undefined} onClick={() => open(r)}>{store.cases.find(c => c.id === r.caseId)?.expediente ?? 'Informe'}</button>)}</div>
          {!user.open && <div className="side-foot"><button onClick={logout}>Cerrar sesión</button></div>}
        </nav>}
        <main className="main">
          {user?.demo && <p role="note" className="opt on">Modo demostración: los textos no son reales y no se usa OpenAI.</p>}
          {conflict && <div role="alert" className="drop !items-stretch"><b>Este informe cambió en otro lugar (otro equipo o pestaña).</b>
            <div className="flex gap-2 flex-wrap"><button onClick={() => resolve(true)}>Usar la versión del servidor</button><button className="pri" onClick={() => resolve(false)}>Guardar la mía encima</button></div></div>}
          <AnimatePresence mode="wait">
            <motion.div key={view} className="w-full flex flex-col items-center gap-5" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}>
              {!ready ? <p role="status">Cargando…</p>
                : !user ? <Login onLogin={enter} />
                : screen === 'home' || screen === 'new' ? <NewReport key={formKey} cases={store.cases} templates={templates} onBack={() => setScreen('home')} onDone={d => { void create(d); }} />
                : !cur || !tpl ? <Loader title="Preparando tu informe" />
                : screen === 'dictate' ? <Dictate report={cur} template={tpl} onChange={setReport} onExit={() => setScreen('home')} onNext={() => setScreen('questions')} />
                : screen === 'questions' ? <Questions report={cur} template={tpl} caseData={store.cases.find((c: Case) => c.id === cur.caseId)} onChange={setReport} onGenerated={r => { setReport(r); setScreen('review'); }} onBack={() => { setReport({ ...cur, status: 'dictado' }); setScreen('dictate'); }} />
                : <Review report={cur} template={tpl} caseData={store.cases.find((c: Case) => c.id === cur.caseId)} onChange={setReport} onBack={() => setScreen('home')} onDelete={() => void remove()} ensureSaved={() => sync.current!.flush(cur.id)} />}
            </motion.div>
          </AnimatePresence>
          <p role="status" aria-live="polite" className="min-h-6 opacity-80">{user && screen !== 'home' && screen !== 'new' ? SAVE_TEXT[saveState] : ''} {note}</p>
        </main>
      </div>
    </MotionConfig>
  );
}
