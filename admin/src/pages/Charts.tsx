import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { rupees } from '../format';
import { Head } from '../kit';
import { Count } from '../motion';
import { useAdmin } from '../session';
import { Card, cx, inputClass, LoadError, Loading } from '../ui';

const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const axis = { stroke: '#b9afcb', fontSize: 12, tickLine: false, axisLine: false } as const;
const tip = { contentStyle: { background: '#1b1230', border: '1px solid #ffffff22', borderRadius: 12 }, labelStyle: { color: '#fff' }, itemStyle: { color: '#fff' }, cursor: { fill: '#ffffff10' } };
const whole = (x: number) => x.toLocaleString('en-IN');
const Stat = ({ label, value, money, sub }: { label: string; value: number; money?: boolean; sub?: string }) => <Card><p className="text-sm text-muted">{label}</p><p className="mt-2 text-3xl font-bold"><Count value={value} format={money ? rupees : whole} step={money ? 100 : 1} /></p>{sub && <p className="mt-1 text-sm text-muted">{sub}</p>}</Card>;
interface Dash { users: number; newUsersToday: number; activeSubscriptions: number; revenueTodayPaise: number; revenueTotalPaise: number; openTickets: number; downloadsToday: Partial<Record<string, number>>; downloadsByDay: { date: string; videos: number; images: number; music: number }[]; activeUsers: number; premiumUsers: number; freeUsers: number; activeBatches: number; revenueMonthPaise: number; downloadsTotal: Partial<Record<string, number>> }
export function Dashboard() {
  const { can } = useAdmin();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('/dashboard'), refetchInterval: 30_000 });
  if (q.isPending) return <Loading />;
  if (q.error) return <LoadError error={q.error} retry={q.refetch} />;
  const d = q.data, t = d.downloadsToday, all = d.downloadsTotal, n = whole;
  return (
    <>
      <Head title="Dashboard" sub="Today runs from midnight, India time." />
      <div className={cx('stagger grid gap-4 sm:grid-cols-2', 'xl:grid-cols-4')}>
        <Stat label="Users" value={d.users} sub={`${n(d.newUsersToday)} new today, ${n(d.activeUsers)} active in 30 days`} /><Stat label="Premium users" value={d.premiumUsers} sub={`${n(d.freeUsers)} on the Free plan`} /><Stat label="Active subscriptions" value={d.activeSubscriptions} />
        {can('payments.read') && <Stat label="Revenue today" money value={d.revenueTodayPaise} sub={`${rupees(d.revenueMonthPaise)} this month, ${rupees(d.revenueTotalPaise)} in total, after refunds`} />}
        <Stat label="Completed downloads today" value={t.COMPLETED ?? 0} sub={`${n(t.FAILED ?? 0)} failed, ${n((t.QUEUED ?? 0) + (t.PROCESSING ?? 0))} in progress`} /><Stat label="All downloads" value={Object.values(all).reduce<number>((s, x) => s + (x ?? 0), 0)} sub={`${n(all.COMPLETED ?? 0)} successful, ${n(all.FAILED ?? 0)} failed`} /><Stat label="Bulk downloads running" value={d.activeBatches} /><Stat label="Open support requests" value={d.openTickets} />
      </div>
      <Card className="mt-5"><h2 className="mb-4 font-semibold">Completed downloads, last 7 days</h2><div className="h-72"><ResponsiveContainer><BarChart data={d.downloadsByDay} accessibilityLayer><CartesianGrid vertical={false} stroke="#33264f" /><XAxis dataKey="date" tickFormatter={short} {...axis} /><YAxis allowDecimals={false} width={40} {...axis} /><Tooltip labelFormatter={(l) => short(String(l))} {...tip} /><Legend formatter={(v) => <span className="text-sm text-muted">{v}</span>} /><Bar dataKey="videos" name="Videos" stackId="a" fill="#a94bff" stroke="#171027" /><Bar dataKey="images" name="Images" stackId="a" fill="#38d996" stroke="#171027" /><Bar dataKey="music" name="Music" stackId="a" fill="#ffc46b" stroke="#171027" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Card>
    </>
  );
}
interface Rev { from: string; to: string; totalPaise: number; payments: number; refundedPaise: number; refunds: number; daily: { date: string; amountPaise: number; payments: number }[]; byPlan: { plan: string; amountPaise: number; payments: number }[] }
export function Revenue() {
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const q = useQuery({ queryKey: ['revenue', from, to], queryFn: () => api<Rev>(`/analytics/revenue?${new URLSearchParams({ ...(from && { from }), ...(to && { to }) })}`) });
  const d = q.data;
  return (
    <>
      <Head title="Revenue" sub="Paid orders by day, India time. Refunded payments are left out of the totals."><div className="flex flex-wrap gap-3">{([['From', from || d?.from, setFrom], ['To', to || d?.to, setTo]] as const).map(([l, v, set]) => <label key={l} className="text-sm font-medium">{l}<input type="date" value={v ?? ''} onChange={(e) => set(e.target.value)} className={cx(inputClass, 'mt-1')} /></label>)}</div></Head>
      {q.isPending ? <Loading /> : q.error ? <LoadError error={q.error} retry={q.refetch} /> : <>
        <div className="stagger grid gap-4 sm:grid-cols-3"><Stat label="Revenue" money value={d!.totalPaise} /><Stat label="Paid orders" value={d!.payments} /><Stat label="Refunded" money value={d!.refundedPaise} sub={`${d!.refunds} refunds`} /></div>
        <Card className="mt-5"><h2 className="mb-4 font-semibold">Revenue by day</h2><div className="h-72"><ResponsiveContainer><BarChart data={d!.daily} accessibilityLayer><CartesianGrid vertical={false} stroke="#33264f" /><XAxis dataKey="date" tickFormatter={short} minTickGap={24} {...axis} /><YAxis tickFormatter={(v: number) => rupees(v)} width={64} {...axis} /><Tooltip labelFormatter={(l) => short(String(l))} formatter={(v) => [rupees(Number(v)), 'Revenue']} {...tip} /><Bar dataKey="amountPaise" fill="#a94bff" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Card>
        <Card className="mt-5"><h2 className="mb-3 font-semibold">By plan</h2>{!d!.byPlan.length && <p className="text-muted">No paid orders in this period.</p>}<dl className="divide-y divide-line">{d!.byPlan.map((p) => <div key={p.plan} className="flex justify-between gap-4 py-3"><dt>{p.plan} <span className="text-muted">({p.payments} orders)</span></dt><dd className="font-semibold tabular-nums">{rupees(p.amountPaise)}</dd></div>)}</dl></Card></>}
    </>
  );
}
