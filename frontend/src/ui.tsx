import { useEffect, useRef, useState, type ReactNode } from 'react';

type Opt = { value: string; label: string };
function Pop({ label, text, empty, icon, disabled, hide, children }: { label: string; text: string; empty: string; icon: string; disabled?: boolean; hide?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    (box.current?.querySelector<HTMLElement>('.ui-pop [aria-selected=true], .ui-pop [aria-pressed=true]') ?? box.current?.querySelector<HTMLElement>('.ui-pop button'))?.focus();
    const pop = box.current?.querySelector<HTMLElement>('.ui-pop');
    if (pop && pop.getBoundingClientRect().bottom > window.innerHeight) pop.classList.add('up');
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', out); return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  return <div className="ui" ref={box} onKeyDown={e => {
    if (!open) return;
    if (e.key === 'Escape') close();
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>('.ui-pop button')];
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  }}>
    {!hide && <span className="ui-label">{label}</span>}
    <button type="button" ref={btn} className="ui-trigger" disabled={disabled} aria-label={`${label}: ${text || empty}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className={text ? '' : 'ui-empty'}>{text || empty}</span><i aria-hidden>{icon}</i>
    </button>
    {open && <div className="ui-pop">{children(close)}</div>}
  </div>;
}

export function Select({ label, value, options, onChange, disabled, hide, empty = 'Selecciona una opción' }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void; disabled?: boolean; hide?: boolean; empty?: string }) {
  return <Pop label={label} text={options.find(o => o.value === value)?.label ?? ''} empty={empty} icon="▾" disabled={disabled} hide={hide}>
    {close => <div role="listbox" aria-label={label} className="ui-list">{options.map(o =>
      <button type="button" role="option" aria-selected={o.value === value} key={o.value} onClick={() => { onChange(o.value); close(); }}>{o.label}<i aria-hidden>{o.value === value ? '✓' : ''}</i></button>)}</div>}
  </Pop>;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function Calendar({ value, pick }: { value: string; pick: (v: string) => void }) {
  const [view, setView] = useState(() => value ? new Date(value + 'T00:00') : new Date());
  const y = view.getFullYear(), m = view.getMonth();
  const move = (n: number) => setView(new Date(y, m + n, 1));
  const today = iso(new Date());
  return <div className="ui-cal">
    <header>
      <button type="button" aria-label="Año anterior" onClick={() => move(-12)}>«</button>
      <button type="button" aria-label="Mes anterior" onClick={() => move(-1)}>‹</button>
      <strong aria-live="polite">{MONTHS[m]} {y}</strong>
      <button type="button" aria-label="Mes siguiente" onClick={() => move(1)}>›</button>
      <button type="button" aria-label="Año siguiente" onClick={() => move(12)}>»</button>
    </header>
    <div className="ui-days">
      {['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'].map(d => <small key={d}>{d}</small>)}
      {Array.from({ length: (new Date(y, m, 1).getDay() + 6) % 7 }, (_, i) => <span key={'x' + i} />)}
      {Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => { const d = iso(new Date(y, m, i + 1)); return <button type="button" key={d} className={d === today ? 'today' : ''} aria-pressed={d === value} aria-label={`${i + 1} de ${MONTHS[m]} de ${y}`} onClick={() => pick(d)}>{i + 1}</button>; })}
    </div>
    <button type="button" className="ui-today" onClick={() => pick(today)}>Elegir hoy</button>
  </div>;
}

export function DatePicker({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const text = value ? new Date(value + 'T00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return <Pop label={label} text={text} empty="Elige una fecha" icon="▦">{close => <Calendar value={value} pick={v => { onChange(v); close(); }} />}</Pop>;
}

export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return <div className="ui" role="group" aria-label={label}><span className="ui-label">{label}</span><div className="ui-step">
    <button type="button" aria-label="Quitar uno" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button><output>{value}</output>
    <button type="button" aria-label="Agregar uno" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
  </div></div>;
}
