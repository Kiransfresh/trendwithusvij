import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, type Allowance, type BatchHead, type Me, type Stats } from '../api';
import { dateTime, plural } from '../format';
import { Title } from '../Layout';
import { Count } from '../motion';
import { Row, useJobActions } from '../queue';
import { useMe } from '../session';
import { Bar, Button, buttonClass, Card, cx, inputClass, LoadError, Loading } from '../ui';
import { BatchCard } from './Downloads';

function Limit({ name, a }: { name: string; a: Allowance }) {
  const life = a.lifetimeLimit !== null, limit = life ? a.lifetimeLimit : a.dailyLimit, used = life ? a.usedLifetime ?? 0 : a.usedToday;
  return <div><div className="mb-2 flex items-baseline justify-between gap-3"><span className="font-medium">{name}</span><span className="text-sm tabular-nums text-muted">{limit === null ? `${used} today, no limit` : `${used} of ${limit} ${life ? 'in total' : 'today'}`}{a.isFairUse && ' (fair use)'}</span></div>{limit !== null && <Bar label={`${name} used`} value={limit ? (used / limit) * 100 : 100} />}</div>;
}
const Ad = ({ ad }: { ad: NonNullable<Me['ad']> }) => (
  <aside aria-label="Advertisement" className="mt-6 flex items-center gap-4 rounded-2xl border border-line p-4">{ad.imageUrl && <img src={ad.imageUrl} alt="" className="size-16 rounded-xl object-cover" />}<div className="min-w-0 flex-1"><p className="text-xs text-muted">Advertisement</p><p className="font-semibold">{ad.title}</p><p className="text-sm text-muted">{ad.body}</p></div>{ad.linkUrl && <a href={ad.linkUrl} target="_blank" rel="noopener noreferrer sponsored" className={buttonClass('quiet', true)}>Visit</a>}</aside>
);
/** One bar a day; the value stands above it, so no axis is needed. */
function Week({ days }: { days: Stats['days'] }) {
  const top = Math.max(1, ...days.map((d) => d.completed));
  return <ol className="grid h-40 grid-cols-7 gap-2">{days.map((d) => { const at = new Date(`${d.date}T00:00:00Z`); return <li key={d.date} className="flex h-full flex-col items-center justify-end gap-1.5 text-xs" title={`${at.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' })}: ${d.completed}`}><span className="font-semibold tabular-nums">{d.completed || ''}</span><span className={cx('w-full max-w-9 rounded-t-md transition-[height] duration-700 ease-soft', d.completed ? 'bg-secondary' : 'bg-raised')} style={{ height: `${Math.max(3, (d.completed / top) * 100)}px` }} /><span className="text-muted">{at.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' })}</span></li>; })}</ol>;
}
export function Home() {
  const me = useMe(), nav = useNavigate(), actions = useJobActions(), box = useId();
  const [text, setText] = useState('');
  const q = useQuery({ queryKey: ['usage'], queryFn: () => api<Stats>('/usage'), refetchInterval: (s) => (s.state.data?.totals.active || s.state.data?.activeBatches ? 3000 : 30_000) });
  const busy = !!q.data?.activeBatches;
  const batches = useQuery({ queryKey: ['batches', 'active'], queryFn: () => api<{ items: BatchHead[] }>('/media/batches?view=active&pageSize=3'), enabled: busy, refetchInterval: busy ? 2000 : false });
  if (me.isPending || q.isPending) return <Loading />;
  if (me.error || q.error) return <LoadError error={me.error ?? q.error} retry={() => { me.refetch(); q.refetch(); }} />;
  const u = q.data, left = u.video.remaining;
  const tiles = [['Downloads', u.totals.all, ''], ['Successful', u.totals.completed, 'text-success'], ['Failed', u.totals.failed, u.totals.failed ? 'text-danger' : ''], [u.video.lifetimeLimit !== null ? 'Videos left' : 'Videos left today', left, '']] as const;
  return (
    <>
      <Title>Hello, {me.data.user.name.split(' ')[0]}</Title>
      <div className="stagger grid gap-5">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); nav('/add', { state: { text } }); }} className="flex flex-col gap-3 rounded-2xl bg-linear-to-r from-primary/35 to-accent/25 p-4 sm:flex-row sm:items-end sm:p-5"><div className="flex-1"><label htmlFor={box} className="mb-1.5 block font-semibold">Add media from links</label><textarea id={box} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste one link or many" className={cx(inputClass, 'field-sizing-content block max-h-40 resize-none')} /></div><Button type="submit">Continue<ArrowRight className="size-4" /></Button></form>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{tiles.map(([n, v, tone]) => <div key={n} className="flex flex-col-reverse justify-end rounded-2xl border border-line bg-card p-4"><dt className="text-sm text-muted">{n}</dt><dd className={cx('text-3xl font-bold', tone)}>{v === null ? 'No limit' : <Count value={v} format={String} />}</dd></div>)}</dl>
        {busy && !!batches.data?.items.length && <section><h2 className="mb-3 text-lg font-semibold">Working on now</h2><ul className="grid gap-2">{batches.data.items.map((b) => <BatchCard key={b.id} b={b} />)}</ul></section>}
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="grid content-start gap-5"><div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">{u.plan.name}</h2><p className="text-sm text-muted">{u.expiresAt ? `Ends ${dateTime(u.expiresAt)}` : 'No end date'}</p></div><Link to="/premium" className={buttonClass(u.plan.tier ? 'quiet' : 'primary', true)}>{u.plan.tier ? 'Manage' : 'Upgrade'}</Link></div><Limit name="Videos" a={u.video} /><Limit name="Images" a={u.image} /><Limit name="Music" a={u.audio} /><p className="text-sm text-muted">Daily limits reset {dateTime(u.resetsAt)}. Only successful downloads count.</p></Card>
          <Card className="flex flex-col justify-between gap-6"><div><h2 className="font-semibold">Last 7 days</h2><p className="text-sm text-muted">{plural(u.days.reduce((s, d) => s + d.completed, 0), 'successful download')}</p></div><Week days={u.days} /></Card>
        </div>
        <section><div className="mb-3 flex items-baseline justify-between"><h2 className="text-lg font-semibold">Recent activity</h2>{u.recent.length > 0 && <Link to="/downloads" className="text-sm font-medium text-muted underline hover:text-text">All downloads</Link>}</div>
          {u.recent.length ? <ul className="grid gap-2">{u.recent.map((j) => <Row key={j.id} item={j} job={j} actions={actions} />)}</ul> : <p className="flex items-center gap-3 rounded-2xl border border-dashed border-line p-6 text-muted"><Download className="size-5 shrink-0" aria-hidden />Your first download will appear here.</p>}</section>
      </div>
      {me.data.ad && <Ad ad={me.data.ad} />}
    </>
  );
}
