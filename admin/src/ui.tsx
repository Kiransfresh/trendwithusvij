import { CircleAlert, LoaderCircle, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react';
import { ApiError } from './api';
import { cx } from './cx';
import { Pill } from './motion';

export { cx };
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const styles = {
  primary: 'bg-linear-to-r from-primary to-secondary text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_12px_28px_-14px_rgb(192_38_255/0.9)] hover:brightness-110 active:brightness-95',
  quiet: 'border border-line bg-raised text-text hover:bg-line',
  ghost: 'text-muted hover:bg-raised hover:text-text',
  danger: 'bg-danger/15 text-danger hover:bg-danger/25',
};
type Variant = keyof typeof styles;
export const buttonClass = (v: Variant = 'primary', small = false) => cx('inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50', small ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-5', styles[v]);
export function Button({ variant, small, busy, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; small?: boolean; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={cx(buttonClass(variant, small), className)}>{busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}{children}</button>;
}
export function Field({ label, hint, error, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <input id={id} aria-describedby={hint || error ? `${id}-h` : undefined} aria-invalid={!!error} {...p} className={inputClass} />
      {(error || hint) && <p id={`${id}-h`} className={cx('mt-1.5 text-sm', error ? 'text-danger' : 'text-muted')}>{error || hint}</p>}
    </div>
  );
}
export const inputClass = 'w-full min-h-11 rounded-xl border border-line bg-bg/45 px-3.5 py-2.5 text-base text-text placeholder:text-muted/70 focus:border-secondary focus:outline-none focus:ring-2 focus:ring-secondary/40';
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div {...p} className={cx('rounded-2xl border border-line bg-card p-5', className)} />;
export const Alert = ({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'info' }) => (
  <p role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex items-start gap-2 rounded-xl px-3.5 py-3 text-sm', tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-raised text-text')}><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{children}</p>
);
export function Bar({ value, label, live }: { value: number; label: string; live?: boolean }) {
  return <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-raised"><div className="relative h-full w-(--to) overflow-hidden rounded-full bg-linear-to-r from-primary to-accent transition-[width] duration-700 ease-soft starting:w-0" style={{ '--to': `${Math.min(100, Math.max(0, value))}%` } as CSSProperties}>{live && <span className="absolute inset-0 animate-sheen bg-linear-to-r from-transparent via-white/45 to-transparent" />}</div></div>;
}
export const Loading = ({ label = 'Loading' }) => <div role="status" className="grid animate-appear place-items-center py-16 text-muted"><LoaderCircle className="size-7 animate-spin" aria-hidden /><span className="sr-only">{label}</span></div>;
export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className="grid animate-rise place-items-center rounded-2xl border border-dashed border-line px-6 py-14 text-center"><div className="mb-4 grid size-12 place-items-center rounded-2xl bg-raised text-secondary" aria-hidden>{icon}</div><h3 className="text-lg font-semibold">{title}</h3><div className="mt-1.5 max-w-sm text-muted">{children}</div></div>;
}
export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return <Card className="grid justify-items-start gap-3"><Alert>{errorText(error)}</Alert><Button variant="quiet" small onClick={retry}>Try again</Button></Card>;
}
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[]; label: string }) {
  return <div role="group" aria-label={label} className="relative flex gap-1 overflow-x-auto rounded-xl bg-bg/45 p-1 [scrollbar-width:none]"><Pill watch={value} className="rounded-lg bg-raised" />{items.map((i) => <button key={i.id} type="button" aria-pressed={i.id === value} onClick={() => onChange(i.id)} className={cx('relative min-h-10 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition', i.id === value ? 'text-text' : 'text-muted hover:text-text')}>{i.label}</button>)}</div>;
}
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }} className={cx('m-auto w-[calc(100%-2rem)] frost rounded-3xl border border-line p-0 text-text backdrop:bg-black/55', wide ? 'max-w-4xl' : 'max-w-md')}>
      <div className="p-5"><div className="mb-4 flex items-center justify-between gap-4"><h2 id={id} className="min-w-0 truncate text-lg font-semibold">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"><X className="size-5" /></button></div>{children}</div>
    </dialog>
  );
}
const ToastContext = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; n: number } | null>(null);
  const show = useCallback((text: string) => setMsg((m) => ({ text, n: (m?.n ?? 0) + 1 })), []);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t); }, [msg]);
  return <ToastContext.Provider value={show}>{children}<div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 grid justify-items-center lg:bottom-8">{msg && <p key={msg.n} className="max-w-md animate-rise frost rounded-xl border border-line px-4 py-3 text-sm font-medium">{msg.text}</p>}</div></ToastContext.Provider>;
}
const logos = import.meta.glob<string>('./assets/kvkm-logo.*', { eager: true, query: '?url', import: 'default' });
const logo = Object.values(logos)[0];
export const Brand = ({ large }: { large?: boolean }) => (
  <span className="inline-flex items-center gap-2.5">{logo && <img src={logo} alt="KVKM SOLUTIONS" className={cx('w-auto', large ? 'h-12' : 'h-8')} />}<span className={cx('whitespace-nowrap font-extrabold', large ? 'text-2xl' : 'text-lg')}>TREND WITH US</span></span>
);
