import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ApiError, api } from './api';
import { Dictate } from './Dictate';
import { Home } from './Home';
import { Login } from './Login';
import { loadStore, newReport, saveStore } from './model';
import { NewReport, type NewData } from './NewReport';
import { Questions } from './Questions';
import { Review } from './Review';
import type { Report, Store, Template, TemplateInfo } from './types';

type Screen = 'home' | 'new' | 'dictate' | 'questions' | 'review';

export default function App() {
  const [user, setUser] = useState<{ email: string; demo: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [store, setStore] = useState<Store>({ cases: [], reports: [] });
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [cache, setCache] = useState<Record<string, Template>>({});
  const [screen, setScreen] = useState<Screen>('home');
  const [curId, setCurId] = useState('');
  const [note, setNote] = useState('');
  const loading = useRef('');

  const enter = useCallback(async (email: string, demo: boolean) => {
    setUser({ email, demo }); setStore(loadStore(email)); setScreen('home');
    try { setTemplates(await api.templates()); } catch (e) { setNote(e instanceof Error ? e.message : 'No se pudo cargar el catálogo.'); }
  }, []);

  useEffect(() => { api.me().then(m => enter(m.email, m.demo)).catch(() => undefined).finally(() => setReady(true)); }, [enter]);

  const cur = store.reports.find(r => r.id === curId);
  useEffect(() => {
    if (!cur || cache[cur.templateId] || loading.current === cur.templateId) return;
    loading.current = cur.templateId;
    api.template(cur.templateId).then(t => setCache(c => ({ ...c, [t.id]: t }))).catch(e => setNote(e instanceof ApiError ? e.message : 'No se pudo cargar la plantilla.')).finally(() => { loading.current = ''; });
  }, [cur, cache]);

  const persist = (s: Store) => {
    setStore(s);
    if (user && !saveStore(user.email, s)) setNote('Este navegador se quedó sin espacio y no pudo guardar. Descarga el Word para no perder el trabajo.');
  };
  const setReport = (r: Report) => persist({ ...store, reports: store.reports.map(x => x.id === r.id ? r : x) });

  const open = (r: Report) => { setCurId(r.id); setNote(''); setScreen(r.status === 'dictado' ? 'dictate' : r.status === 'preguntas' ? 'questions' : 'review'); };
  const logout = async () => { await api.logout().catch(() => undefined); setUser(null); setStore({ cases: [], reports: [] }); setCache({}); };

  const create = async (d: NewData) => {
    const t = await api.template(d.templateId);
    setCache(c => ({ ...c, [t.id]: t }));
    const r = newReport(d.caseData, t, d.mode, d.me, d.team, d.informants, user?.demo ?? false);
    persist({ cases: d.isNew ? [...store.cases, d.caseData] : store.cases, reports: [r, ...store.reports] });
    setCurId(r.id); setScreen('dictate');
  };

  const tpl = cur ? cache[cur.templateId] : undefined;
  const view = !user ? 'login' : screen + curId;

  return (
    <MotionConfig reducedMotion="user">
      <div className="app">
        <div className="sky" aria-hidden><b /><b /><b /></div>
        <main className="main" style={{ flex: 1 }}>
          {user?.demo && <p role="note" className="opt on">Modo demostración: los textos no son reales y no se usa OpenAI.</p>}
          <AnimatePresence mode="wait">
            <motion.div key={view} className="w-full flex flex-col items-center gap-5" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}>
              {!ready ? <p role="status">Cargando…</p>
                : !user ? <Login onLogin={enter} />
                : screen === 'home' ? <Home store={store} templates={templates} onNew={() => setScreen('new')} onOpen={open} onLogout={logout} />
                : screen === 'new' ? <NewReport cases={store.cases} templates={templates} onBack={() => setScreen('home')} onDone={d => { void create(d); }} />
                : !cur || !tpl ? <p role="status">Cargando informe…</p>
                : screen === 'dictate' ? <Dictate report={cur} template={tpl} onChange={setReport} onExit={() => setScreen('home')} onNext={() => { setScreen('questions'); }} />
                : screen === 'questions' ? <Questions report={cur} template={tpl} caseData={store.cases.find(c => c.id === cur.caseId)} onChange={setReport} onGenerated={r => { setReport(r); setScreen('review'); }} onBack={() => { setReport({ ...cur, status: 'dictado' }); setScreen('dictate'); }} />
                : <Review report={cur} template={tpl} caseData={store.cases.find(c => c.id === cur.caseId)} onChange={setReport} onBack={() => setScreen('home')} />}
            </motion.div>
          </AnimatePresence>
          <p role="status" className="min-h-6">{note}</p>
        </main>
      </div>
    </MotionConfig>
  );
}
