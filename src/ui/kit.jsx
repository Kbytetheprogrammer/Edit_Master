// Small pieces shared by every screen.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, X } from 'lucide-react';
import { clamp } from '../core/time.js';
import { lab } from '../lab.js';
import { setState, useStore } from './store.js';
import { t } from './text.js';

export const cx = (...names) => names.filter(Boolean).join(' ');

export function Button({ icon: Icon, children, kind = '', className, ...rest }) {
  return <button type="button" className={cx('btn', kind, !children && 'only-icon', className)} {...rest}>{Icon && <Icon size="1.15em" aria-hidden/>}{children && <span>{children}</span>}</button>;
}
/** Button with only a drawing; the name appears as a tip and to screen readers. */
export const Tool = ({ icon, label, keys, active, ...rest }) => <Button icon={icon} aria-label={label} title={keys ? `${label} (${keys})` : label} className={cx('tool', active && 'active')} aria-pressed={active === undefined ? undefined : Boolean(active)} {...rest}/>;

export function Row({ label, hint, children, stacked }) {
  return <div className={cx('row', stacked && 'stacked')}><div className="row-label"><span>{label}</span>{hint && <small>{hint}</small>}</div><div className="row-control">{children}</div></div>;
}

export function Toggle({ value, onChange, label, disabled }) {
  return <button type="button" role="switch" aria-checked={Boolean(value)} aria-label={label} disabled={disabled} className={cx('toggle', value && 'on')} onClick={() => onChange(!value)}><i/></button>;
}

export function Select({ value, onChange, options, label, ...rest }) {
  return <span className="select"><select value={value ?? ''} aria-label={label} onChange={event => onChange(event.target.value)} {...rest}>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><ChevronDown size="1em" aria-hidden/></span>;
}

export function Chips({ value, onChange, options, label, className }) {
  return <div className={cx('chips', className)} role="radiogroup" aria-label={label}>{options.map(([id, name]) => <button type="button" key={id} role="radio" aria-checked={value === id} className={cx(value === id && 'active')} onClick={() => onChange(id)}>{name}</button>)}</div>;
}

/** Number typed by hand; accepts comma and small sums such as 10+5. */
export function Number_({ value, onChange, min = -Infinity, max = Infinity, step = 1, unit = '', label }) {
  const [text, setText] = useState(null);
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const shown = `${(+value || 0).toFixed(digits).replace(/\.0+$/, '')}${unit}`;
  const commit = () => {
    if (text === null) return;
    const parts = text.replace(',', '.').match(/^\s*(-?[\d.]+)\s*(?:([+\-*/])\s*(-?[\d.]+))?/);
    setText(null);
    if (!parts) return;
    const [a, b] = [Number(parts[1]), Number(parts[3])];
    const result = parts[2] === '+' ? a + b : parts[2] === '-' ? a - b : parts[2] === '*' ? a * b : parts[2] === '/' && b ? a / b : a;
    if (Number.isFinite(result)) onChange(clamp(result, min, max));
  };
  return <input className="number" inputMode="decimal" aria-label={label} value={text ?? shown} onFocus={event => { setText(String(+(+value || 0).toFixed(digits))); requestAnimationFrame(() => event.target.select?.()); }} onChange={event => setText(event.target.value)}
    onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setText(null); event.currentTarget.blur(); } if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); const next = clamp((+value || 0) + (event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1), min, max); setText(String(+next.toFixed(digits))); onChange(next); } }}/>;
}

/** Slider with number and reset. `extra` goes at the end (the keyframe button). */
export function Slider({ label, value, onChange, min, max, step = 1, base = 0, unit = '', extra, disabled }) {
  const share = (clamp(value, min, max) - min) / (max - min) * 100;
  const zero = (clamp(base, min, max) - min) / (max - min) * 100;
  return <div className={cx('slider', disabled && 'disabled')}>
    <span className="slider-label" title={label}>{label}</span>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={clamp(value, min, max)} disabled={disabled} onChange={event => onChange(Number(event.target.value))} onDoubleClick={() => onChange(base)}
      style={{ '--from': `${Math.min(share, zero)}%`, '--to': `${Math.max(share, zero)}%` }}/>
    <Number_ label={label} value={value} min={min} max={max} step={step} unit={unit} onChange={onChange}/>
    <button type="button" className="slider-reset" title={t('Voltar ao padrão')} aria-label={t('Voltar ao padrão')} disabled={Math.abs(value - base) < 1e-6} onClick={() => onChange(base)}><RotateCcw size="0.95em"/></button>
    {extra}
  </div>;
}

export function Color({ value, onChange, label }) {
  const plain = /^#[0-9a-f]{6}/i.test(value || '') ? value.slice(0, 7) : '#000000';
  const [text, setText] = useState(null);
  return <span className="color"><input type="color" list="cores-da-marca" aria-label={label} value={plain} onChange={event => onChange(event.target.value)}/>
    <input className="hex" aria-label={label} value={text ?? plain} onChange={event => { setText(event.target.value); const typed = event.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(typed)) onChange(typed.startsWith('#') ? typed : `#${typed}`); }} onBlur={() => setText(null)}/></span>;
}

const LEAVING = {
  dialog: [[{ opacity: 1 }, { opacity: 0, transform: 'scale(.96) translateY(8px)' }], 170],
  menu: [[{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], 110], toast: [[{ opacity: 1 }, { opacity: 0, transform: 'translateX(40px)' }], 200],
};
/** What closes says goodbye: a still copy fades out while the real one is already gone. */
export function useGoodbye(box, kind) {
  useLayoutEffect(() => {
    const node = box.current;
    return () => {
      const { motion } = document.documentElement.dataset;
      if (!node || lab.on || !['normal', 'full'].includes(motion) || !node.isConnected) return;
      const place = node.getBoundingClientRect(); const { scrollTop } = node.querySelector('.settings-page, .dialog-body') || node;
      const copy = node.cloneNode(true); copy.removeAttribute('role'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; copy.classList.add('leaving');
      Object.assign(copy.style, { position: 'fixed', margin: 0, left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px`, height: `${place.height}px`, right: 'auto', bottom: 'auto', maxHeight: 'none', maxWidth: 'none', zIndex: 65 });
      queueMicrotask(() => {
        if (node.isConnected) return;
        document.body.append(copy);
        const inner = copy.querySelector('.settings-page, .dialog-body'); if (inner) inner.scrollTop = scrollTop;
        const [frames, duration] = LEAVING[kind];
        copy.animate(frames, { duration, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {}).then(() => copy.remove());
      });
    };
  }, [box, kind]);
}

export function Section({ title, children, open = true, action, enabled, onEnable }) {
  const [shown, setShown] = useState(open);
  return <section className={cx('section', !shown && 'closed')}>
    <header><button type="button" className="section-title" aria-expanded={shown} onClick={() => setShown(!shown)}><ChevronDown size="1.1em" aria-hidden/><span>{title}</span></button>{action}{onEnable && <Toggle value={enabled} label={title} onChange={value => { onEnable(value); if (value) setShown(true); }}/>}</header>
    {shown && (enabled === undefined || enabled) && <div className="section-body">{children}</div>}
  </section>;
}

export const Empty = ({ icon: Icon, title, children }) => <div className="empty">{Icon && <Icon size="1.8em" aria-hidden/>}<b>{title}</b>{children && <p>{children}</p>}</div>;

export function Dialog({ title, onClose, children, size = 'medium', footer }) {
  const box = useRef(null); useGoodbye(box, 'dialog');
  useEffect(() => {
    const before = document.activeElement;
    (box.current.querySelector('[autofocus], input:not([type=range], [type=checkbox], [type=color])') || box.current).focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  const onKeyDown = event => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose?.(); }
    if (event.key !== 'Tab') return;
    const items = [...box.current.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex="0"]')].filter(item => !item.disabled && item.offsetParent);
    if (!items.length) return;
    if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1).focus(); } else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
  };
  return <div className="backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose?.(); }}>
    <div className={cx('dialog', size)} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box} onKeyDown={onKeyDown}>
      <header className="dialog-head"><h2>{title}</h2>{onClose && <button type="button" className="close" aria-label={t('Fechar')} onClick={() => onClose()}><X size="1.2em"/></button>}</header>
      <div className="dialog-body">{children}</div>
      {footer && <footer className="dialog-foot">{footer}</footer>}
    </div>
  </div>;
}

/** Menu at a point of the screen. Items: [label, run, { keys, disabled, checked, danger }] or null for a line. */
export const openMenu = (event, items) => {
  event.preventDefault(); event.stopPropagation();
  const box = event.type === 'contextmenu' ? null : event.currentTarget.getBoundingClientRect();
  setState({ menu: { x: box ? box.left : event.clientX, y: box ? box.bottom + 4 : event.clientY, items } });
};
export function MenuLayer() {
  const menu = useStore(s => s.menu);
  return menu ? <Menu key={`${menu.x}:${menu.y}`} {...menu} onClose={() => setState({ menu: null })}/> : null;
}
function Menu({ x, y, items, onClose }) {
  const box = useRef(null); useGoodbye(box, 'menu');
  const [place, setPlace] = useState({ left: x, top: y, visibility: 'hidden' });
  useLayoutEffect(() => {
    const { width, height } = box.current.getBoundingClientRect();
    setPlace({ left: Math.max(6, Math.min(x, innerWidth - width - 6)), top: Math.max(6, y + height > innerHeight - 6 ? Math.max(6, innerHeight - height - 6) : y) });
    box.current.querySelector('button:not(:disabled)')?.focus();
  }, [x, y]);
  useEffect(() => {
    const away = event => { if (!box.current?.contains(event.target)) onClose(); };
    window.addEventListener('pointerdown', away, true); window.addEventListener('blur', onClose);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('blur', onClose); };
  }, [onClose]);
  const onKeyDown = event => {
    event.stopPropagation();
    if (event.key === 'Escape') onClose();
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const list = [...box.current.querySelectorAll('button:not(:disabled)')];
    list[(list.indexOf(document.activeElement) + step + list.length) % list.length]?.focus();
  };
  return <div className="menu" role="menu" ref={box} style={place} onKeyDown={onKeyDown}>
    {items.filter(item => item !== undefined).map((item, index) => (item === null ? <hr key={index}/> : <button type="button" role="menuitem" key={index} disabled={item[2]?.disabled} className={cx(item[2]?.danger && 'danger')} onClick={() => { onClose(); item[1](); }}>
      <i>{item[2]?.checked ? '✓' : ''}</i><span>{item[0]}{item[2]?.note && <small>{item[2].note}</small>}</span>{item[2]?.keys && <kbd>{item[2].keys}</kbd>}</button>))}
  </div>;
}

/** Bar between two panels. `value` in pixels; `sign` tells which side grows. */
export function Splitter({ value, onChange, sign = 1, vertical, min = 160, max = 900, label, area }) {
  const start = event => {
    event.preventDefault();
    const origin = vertical ? event.clientY : event.clientX;
    const move = next => onChange(clamp(value + sign * ((vertical ? next.clientY : next.clientX) - origin), min, max));
    follow(event, move);
  };
  return <div className={cx('splitter', vertical && 'vertical')} style={{ gridArea: area }} role="separator" tabIndex={0} aria-label={label} aria-orientation={vertical ? 'horizontal' : 'vertical'} aria-valuenow={Math.round(value)} onPointerDown={start}
    onKeyDown={event => { const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]; if (step) { event.preventDefault(); onChange(clamp(value + sign * step * 16, min, max)); } }}/>;
}

/** Follow the pointer until it is released. */
export function follow(event, onMove, onEnd) {
  const { pointerId } = event;
  const move = next => { if (next.pointerId === pointerId) onMove(next); };
  const end = next => {
    if (next.pointerId !== undefined && next.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    onEnd?.(next);
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
}

/** Drag something from the library to the timeline. A plain click calls `onClick`. */
export function dragOut(event, payload, name, onClick) {
  if (event.button !== 0 || event.target.closest('button, input')) return;
  const [x, y] = [event.clientX, event.clientY];
  let started = false;
  follow(event, next => {
    if (!started && Math.hypot(next.clientX - x, next.clientY - y) < 6) return;
    started = true;
    setState({ drag: { payload, name, x: next.clientX, y: next.clientY } });
  }, next => {
    if (!started) { onClick?.(next); return; }
    const target = document.elementFromPoint(next.clientX, next.clientY)?.closest('[data-drop]');
    setState({ drag: null });
    target?.dispatchEvent(new CustomEvent('soltar', { detail: { payload, x: next.clientX, y: next.clientY } }));
  });
}
export function DragGhost() {
  const drag = useStore(s => s.drag);
  return drag ? <div className="drag-ghost" style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 8}px)` }}>{drag.name}</div> : null;
}
