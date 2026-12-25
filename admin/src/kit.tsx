import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useDeferredValue, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type List } from './api';
import { Alert, Button, Card, cx, Dialog, errorText, inputClass, LoadError, Loading, useToast } from './ui';

export const Head = ({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) => <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-bold">{title}</h1>{sub && <p className="mt-1 max-w-2xl text-muted">{sub}</p>}</div>{children}</div>;
const tones: Record<string, string> = { good: 'bg-success/15 text-success', bad: 'bg-danger/15 text-danger', warn: 'bg-warn/15 text-warn', info: 'bg-secondary/20 text-text', off: 'bg-raised text-muted' };
const map: Record<string, keyof typeof tones> = { ACTIVE: 'good', PAID: 'good', COMPLETED: 'good', ANSWERED: 'good', SUSPENDED: 'bad', FAILED: 'bad', BLOCKED: 'bad', QUEUED: 'info', PROCESSING: 'info', OPEN: 'warn', REFUND_PENDING: 'warn' };
export const words = (s: string) => (s[0] + s.slice(1).toLowerCase()).replaceAll('_', ' ');
export const Badge = ({ s, tone }: { s: string; tone?: string }) => <span className={cx('inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', tones[tone ?? map[s] ?? 'off'])}>{words(s)}</span>;

export interface Col<T> { head: string; cell: (r: T) => ReactNode; right?: boolean }
export function DataTable<T extends { id: string }>({ name, path, cols, filters, search, onRow, params = '', refetch }: { name: string; path: string; cols: Col<T>[]; filters?: { label: string; param: string; options: (string | [string, string])[] }[]; search?: string; onRow?: (r: T) => void; params?: string; refetch?: number }) {
  const [page, setPage] = useState(1), [text, setText] = useState(''), [f, setF] = useState<Record<string, string>>({});
  const term = useDeferredValue(text.trim());
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(term && search ? { search: term } : {}), ...f }).toString() + params;
  const q = useQuery({ queryKey: [path.split('/')[1], path, qs], queryFn: () => api<List<T>>(`${path}?${qs}`), placeholderData: keepPreviousData, refetchInterval: refetch });
  const last = Math.max(1, Math.ceil((q.data?.total ?? 0) / 25));
  return (
    <>
      {(search || filters) && <div className="mb-4 flex flex-wrap gap-3">{search && <label className="relative min-w-56 flex-1 sm:max-w-sm"><span className="sr-only">{search}</span><Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted" aria-hidden /><input type="search" value={text} placeholder={search} onChange={(e) => { setText(e.target.value); setPage(1); }} className={cx(inputClass, 'pl-9')} /></label>}{filters?.map((x) => <select key={x.param} aria-label={x.label} value={f[x.param] ?? ''} onChange={(e) => { const { [x.param]: _, ...rest } = f; setF(e.target.value ? { ...rest, [x.param]: e.target.value } : rest); setPage(1); }} className={cx(inputClass, 'sm:!w-auto')}><option value="">{x.label}: all</option>{x.options.map((o) => { const [v, l] = typeof o === 'string' ? [o, words(o)] : o; return <option key={v} value={v}>{l}</option>; })}</select>)}</div>}
      {q.isPending ? <Loading /> : q.error ? <LoadError error={q.error} retry={q.refetch} /> : (
        <Card className="overflow-hidden p-0"><div className="relative overflow-x-auto overflow-y-hidden" tabIndex={0} role="region" aria-label={name}><table className="w-full text-left text-sm"><caption className="sr-only">{name}</caption><thead className="border-b border-line text-muted"><tr>{cols.map((c) => <th key={c.head} scope="col" className={cx('whitespace-nowrap px-4 py-3 font-medium', c.right && 'text-right')}>{c.head}</th>)}{onRow && <th scope="col"><span className="sr-only">Open</span></th>}</tr></thead>
          <tbody className="stagger divide-y divide-line">{q.data.items.map((r) => <tr key={r.id} className="transition-colors hover:bg-raised/50">{cols.map((c) => <td key={c.head} className={cx('max-w-72 px-4 py-3 align-middle', c.right && 'text-right tabular-nums')}>{c.cell(r)}</td>)}{onRow && <td className="px-4 py-2 text-right"><Button small variant="quiet" onClick={() => onRow(r)}>Open</Button></td>}</tr>)}</tbody></table></div>
          {!q.data.items.length && <p className="px-4 py-12 text-center text-muted">Nothing to show{term || Object.keys(f).length ? ' for this filter' : ' yet'}.</p>}
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted"><span>{q.data.total.toLocaleString('en-IN')} in total</span>{last > 1 && <span className="flex items-center gap-3"><Button small variant="quiet" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>{page} of {last}<Button small variant="quiet" disabled={page >= last} onClick={() => setPage(page + 1)}>Next</Button></span>}</div>
        </Card>)}
    </>
  );
}
/** Runs a change, reports the outcome and refreshes everything on screen. */
export function useAction(done?: () => void) {
  const qc = useQueryClient(), toast = useToast();
  return useMutation({ mutationFn: (a: { path: string; body?: unknown; method?: string; ok: string }) => api(a.path, a.body ?? {}, a.method), onSuccess: (_r, a) => { toast(a.ok); qc.invalidateQueries(); done?.(); }, onError: (e) => toast(errorText(e)) });
}
export function FormDialog({ title, submit, danger, onClose, send, children }: { title: string; submit: string; danger?: boolean; onClose: () => void; send: (v: Record<string, string>) => { path: string; body?: unknown; method?: string; ok: string }; children: ReactNode }) {
  const a = useAction(onClose);
  const go = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); a.mutate(send(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>)); };
  return <Dialog title={title} onClose={onClose}><form className="grid gap-4" onSubmit={go}>{a.error && <Alert>{errorText(a.error)}</Alert>}{children}<Button type="submit" variant={danger ? 'danger' : 'primary'} busy={a.isPending}>{submit}</Button></form></Dialog>;
}
export function Select({ label, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) { return <label className="block text-sm font-medium">{label}<select {...p} className={cx(inputClass, 'mt-1.5 font-normal')}>{children}</select></label>; }
export function Area({ label, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) { return <label className="block text-sm font-medium">{label}<textarea rows={4} {...p} className={cx(inputClass, 'mt-1.5 font-normal')} /></label>; }
export function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <label className="flex min-h-11 items-center justify-between gap-4 font-medium"><span>{label}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" /><span aria-hidden className="relative h-7 w-12 shrink-0 rounded-full bg-line transition duration-300 ease-soft after:absolute after:left-1 after:top-1 after:size-5 after:rounded-full after:bg-white after:transition after:duration-300 after:ease-soft peer-checked:bg-primary peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:opacity-50" /></label>;
}
export function useNow(ms = 5000) { const [n, set] = useState(Date.now); useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]); return n; }
export const bySource = (p: { name: string } | null | undefined) => p?.name ?? 'Direct link';
