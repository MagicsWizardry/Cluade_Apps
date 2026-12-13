import { ReactNode, useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useStore } from '../store';

export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [props.onClose]);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={'modal' + (props.wide ? ' wide' : '')} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="btn ghost icon" onClick={props.onClose} aria-label="Close">
            <X />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

let confirmResolver: ((v: boolean) => void) | null = null;
const confirmListeners = new Set<(s: { text: string; danger?: boolean; ok?: string } | null) => void>();

/** Promise-based confirm dialog. */
export function confirmDialog(text: string, opts: { danger?: boolean; ok?: string } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    confirmResolver = resolve;
    confirmListeners.forEach((l) => l({ text, ...opts }));
  });
}

export function ConfirmHost() {
  const [state, setState] = useState<{ text: string; danger?: boolean; ok?: string } | null>(null);
  useEffect(() => {
    confirmListeners.add(setState);
    return () => void confirmListeners.delete(setState);
  }, []);
  if (!state) return null;
  const done = (v: boolean) => {
    setState(null);
    confirmResolver?.(v);
  };
  return (
    <Modal
      title="Are you sure?"
      onClose={() => done(false)}
      footer={
        <>
          <button className="btn" onClick={() => done(false)}>
            Cancel
          </button>
          <button className={'btn ' + (state.danger ? 'danger' : 'primary')} onClick={() => done(true)} autoFocus>
            {state.ok ?? 'OK'}
          </button>
        </>
      }
    >
      <p>{state.text}</p>
    </Modal>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toast-wrap" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Seg<T extends string>(props: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} className={o.value === props.value ? 'on' : ''} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty(props: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      {props.icon}
      <div style={{ fontWeight: 600, color: 'var(--text)' }}>{props.title}</div>
      {props.children}
    </div>
  );
}

export function Field(props: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={'field ' + (props.className ?? '')}>
      <label>{props.label}</label>
      {props.children}
      {props.error ? <div className="err">{props.error}</div> : props.hint ? <div className="hint">{props.hint}</div> : null}
    </div>
  );
}

/** Text input that commits on blur/enter, so typing doesn't spam the undo history. */
export function TextInput(props: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  live?: boolean;
  multiline?: boolean;
  autoFocus?: boolean;
  onEnter?: () => void;
  ariaLabel?: string;
}) {
  const [v, setV] = useState(props.value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setV(props.value);
  }, [props.value]);
  const common = {
    className: 'input ' + (props.className ?? ''),
    value: v,
    placeholder: props.placeholder,
    autoFocus: props.autoFocus,
    'aria-label': props.ariaLabel,
    onFocus: () => (focused.current = true),
    onBlur: () => {
      focused.current = false;
      if (v !== props.value) props.onChange(v);
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setV(e.target.value);
      if (props.live) props.onChange(e.target.value);
    },
  };
  return props.multiline ? (
    <textarea {...common} rows={3} />
  ) : (
    <input
      {...common}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (v !== props.value) props.onChange(v);
          props.onEnter?.();
        }
      }}
    />
  );
}

export function NumberInput(props: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; className?: string }) {
  return (
    <input
      type="number"
      className={'input sm narrow ' + (props.className ?? '')}
      value={Number.isFinite(props.value) ? props.value : 0}
      min={props.min}
      max={props.max}
      step={props.step ?? 1}
      onChange={(e) => props.onChange(Number(e.target.value))}
    />
  );
}

/** Popover anchored to an element. */
export function Popover(props: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: -9999, left: -9999 });
  useLayoutEffect(() => {
    if (!props.anchor || !ref.current) return;
    const r = props.anchor.getBoundingClientRect();
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    let left = Math.min(r.left, window.innerWidth - w - 12);
    left = Math.max(12, left);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
    setPos({ top, left });
  }, [props.anchor]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node) || props.anchor?.contains(e.target as Node)) return;
      props.onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [props.anchor, props.onClose]);
  return createPortal(
    <div className="popover" ref={ref} style={pos}>
      {props.children}
    </div>,
    document.body,
  );
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function download(name: string, data: Blob | string, type = 'application/json') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = () => resolve(inp.files?.[0] ?? null);
    inp.click();
  });
}
