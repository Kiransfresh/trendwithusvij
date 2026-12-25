import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Minus, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, type Plan } from '../api';
import { date, dateTime, plural, rupees } from '../format';
import { Title } from '../Layout';
import { loadScript } from '../script';
import { useConfig, useMe } from '../session';
import { Alert, Button, Card, cx, errorText, inputClass, LoadError, Loading, useToast } from '../ui';

export function planPoints(p: Plan) {
  const n = (v: number | null, what: string) => (v === null ? `Unlimited ${what}` : `${v} ${what} a day`);
  return [
    p.videoLifetimeLimit !== null ? `First ${p.videoLifetimeLimit} video downloads` : p.videoDailyLimit === null && p.fairUseDailyVideos ? `Unlimited eligible videos (fair use: ${p.fairUseDailyVideos} a day)` : n(p.videoDailyLimit, 'video downloads'),
    n(p.imageDailyLimit, 'images'), n(p.audioDailyLimit, 'music files'), p.showAds ? 'Shows advertisements' : 'No advertisements',
    ...(p.bulkImport ? ['Bulk downloader'] : []), ...(p.priorityProcessing ? ['Priority processing'] : []), p.advancedGallery ? 'Advanced gallery' : 'Basic gallery',
  ];
}
interface Order { orderId: string; keyId: string; amountPaise: number; currency: string; planName: string; days: number }
interface Quote { amountPaise: number; discountPaise: number; percentOff: number }
interface Done { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
declare global { interface Window { Razorpay?: new (o: object) => { open: () => void } } }
interface Sub { id: string; planCode: string; planName: string; startsAt: string; expiresAt: string; cancelledAt: string | null; status: string }
interface Pay { id: string; planName: string; days: number; amountPaise: number; status: string; createdAt: string }
const payLabel: Record<string, string> = { PAID: 'Paid', FAILED: 'Failed', REFUND_PENDING: 'Refund in progress', REFUNDED: 'Refunded' };

export function Premium() {
  const { data: config, error, refetch } = useConfig(), { data: me } = useMe();
  const qc = useQueryClient(), toast = useToast();
  const [days, setDays] = useState(1), [note, setNote] = useState(''), [code, setCode] = useState(''), [coupon, setCoupon] = useState('');
  const subs = useQuery({ queryKey: ['subs'], queryFn: () => api<{ items: Sub[] }>('/subscriptions') });
  const pays = useQuery({ queryKey: ['payments'], queryFn: () => api<{ items: Pay[] }>('/payments') });
  /** The server prices every order. A coupon that does not fit a plan leaves its price unchanged. */
  const paid = config?.plans.filter((p) => p.pricePaise > 0) ?? [];
  const quotes = useQuery({ queryKey: ['quotes', coupon, days, paid.map((p) => p.code).join()], enabled: !!coupon && paid.length > 0, retry: false, queryFn: async () => { const r = await Promise.allSettled(paid.map((p) => api<Quote>('/payments/quote', { body: { planCode: p.code, days, couponCode: coupon } }))); const ok = new Map(r.flatMap((x, i) => (x.status === 'fulfilled' ? [[paid[i]!.code, x.value] as const] : []))); if (!ok.size) throw (r[0] as PromiseRejectedResult).reason; return ok; } });
  const reload = () => { for (const k of ['me', 'subs', 'payments']) qc.invalidateQueries({ queryKey: [k] }); };
  const buy = useMutation({
    mutationFn: async (p: Plan) => {
      setNote('');
      const [o] = await Promise.all([api<Order>('/payments/orders', { body: { planCode: p.code, days, ...(quotes.data?.has(p.code) ? { couponCode: coupon } : {}) } }), loadScript('https://checkout.razorpay.com/v1/checkout.js').catch(() => { throw new Error('checkout'); })]);
      const paid = await new Promise<Done | null>((ok) => new window.Razorpay!({ key: o.keyId, order_id: o.orderId, amount: o.amountPaise, currency: o.currency, name: 'TREND WITH US', description: `${o.planName}, ${plural(o.days, 'day')}`, prefill: { name: me?.user.name, email: me?.user.email }, theme: { color: '#941EFF' }, handler: ok, modal: { ondismiss: () => ok(null) } }).open());
      if (!paid) return;
      const r = await api<{ status: string }>('/payments/verify', { body: { orderId: paid.razorpay_order_id, paymentId: paid.razorpay_payment_id, signature: paid.razorpay_signature } });
      if (r.status === 'PAID') toast(`${o.planName} is active.`); else setNote('Your payment is still being confirmed. Your plan will start as soon as it is.');
    }, onSettled: reload,
  });
  const cancel = useMutation({ mutationFn: (id: string) => api(`/subscriptions/${id}/cancel`, { method: 'POST' }), onSuccess: () => { toast('Cancelled. Your paid time still runs to the end.'); reload(); }, onError: (e) => toast(errorText(e)) });
  if (error) return <LoadError error={error} retry={refetch} />;
  if (!config || !me) return <Loading />;
  const max = Number(config.settings['subscriptions.maxDays']);
  const live = subs.data?.items.filter((s) => s.status === 'ACTIVE' || s.status === 'SCHEDULED') ?? [];
  return (
    <>
      <Title sub="Buy one day or several. Nothing renews by itself.">Premium</Title>
      {buy.error && <div className="mb-4"><Alert>{(buy.error as Error).message === 'checkout' ? 'The payment window could not be loaded. Check your connection or ad blocker.' : errorText(buy.error)}</Alert></div>}
      {note && <div className="mb-4"><Alert tone="info">{note}</Alert></div>}
      {!config.features.payments && <div className="mb-4"><Alert tone="info">Payments are not available yet.</Alert></div>}
      <div className="mb-5 flex flex-wrap items-start gap-x-8 gap-y-4"><div className="flex items-center gap-3"><span id="days" className="font-medium">Days</span><div role="group" aria-labelledby="days" className="flex items-center rounded-xl bg-raised"><button type="button" aria-label="One day fewer" disabled={days <= 1} onClick={() => setDays(days - 1)} className="grid size-11 place-items-center disabled:opacity-40"><Minus className="size-4" /></button><output className="w-8 text-center font-semibold tabular-nums">{days}</output><button type="button" aria-label="One day more" disabled={days >= max} onClick={() => setDays(days + 1)} className="grid size-11 place-items-center disabled:opacity-40"><Plus className="size-4" /></button></div></div>
        <form className="min-w-64" onSubmit={(e: FormEvent) => { e.preventDefault(); setCoupon(code.trim().toUpperCase()); }}><div className="flex gap-2"><input aria-label="Coupon code" placeholder="Coupon code" maxLength={40} autoCapitalize="characters" value={code} onChange={(e) => { setCode(e.target.value); setCoupon(''); }} className={cx(inputClass, 'uppercase placeholder:normal-case')} /><Button type="submit" variant="quiet" disabled={!code.trim()} busy={quotes.isFetching}>Apply</Button></div>{coupon && !quotes.isFetching && <p role="status" className={cx('mt-1.5 text-sm', quotes.error ? 'text-danger' : 'text-success')}>{quotes.error ? errorText(quotes.error) : quotes.data && `${[...quotes.data.values()][0]!.percentOff}% off is included in the price.`}</p>}</form></div>
      <div className="stagger grid gap-4 md:grid-cols-3">{config.plans.map((p) => { const current = me.usage.plan.code === p.code, off = quotes.data?.get(p.code); return (
        <Card key={p.id} className={cx('flex flex-col p-6', p.tier === 2 && 'border-secondary')}>
          <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">{p.name}</h2>{current && <span className="rounded-full bg-success/15 px-2.5 py-1 text-xs font-semibold text-success">Current</span>}</div>
          <p className="mt-3 text-4xl font-extrabold">{rupees(p.pricePaise)}{p.pricePaise > 0 && <span className="text-base font-medium text-muted"> a day</span>}</p>
          <ul className="mb-6 mt-5 grid gap-2.5 text-sm">{planPoints(p).map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{x}</li>)}</ul>
          {p.pricePaise > 0 && <Button className="mt-auto" variant={p.tier === 2 ? 'primary' : 'quiet'} busy={buy.isPending && buy.variables?.code === p.code} disabled={buy.isPending || !config.features.payments} onClick={() => buy.mutate(p)}>{current ? 'Extend' : 'Buy'} for {off && <s className="font-normal opacity-75">{rupees(p.pricePaise * days)}</s>} {rupees(off?.amountPaise ?? p.pricePaise * days)}</Button>}
        </Card>); })}</div>
      <p className="mt-4 text-sm text-muted">Plans raise your limits on media you have the right to use. They never unlock sources that forbid downloading.</p>
      {live.length > 0 && <section className="mt-10"><h2 className="mb-3 text-xl font-semibold">Your time</h2><ul className="grid gap-2">{live.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-4"><div className="flex-1"><p className="font-medium">{s.planName}</p><p className="text-sm text-muted">{s.status === 'SCHEDULED' ? `Starts ${dateTime(s.startsAt)}, ends ${dateTime(s.expiresAt)}` : `Ends ${dateTime(s.expiresAt)}`}{s.cancelledAt && '. Cancelled'}</p></div>{!s.cancelledAt && <Button small variant="ghost" onClick={() => cancel.mutate(s.id)}>Cancel plan</Button>}</li>)}</ul></section>}
      {!!pays.data?.items.length && <section className="mt-10"><h2 className="mb-3 text-xl font-semibold">Payments</h2><ul className="divide-y divide-line rounded-xl border border-line bg-card">{pays.data.items.map((p) => <li key={p.id} className="flex items-center justify-between gap-4 p-4"><div><p className="font-medium">{p.planName}, {plural(p.days, 'day')}</p><p className="text-sm text-muted">{date(p.createdAt)}</p></div><div className="text-right"><p className="font-semibold tabular-nums">{rupees(p.amountPaise)}</p><p className="text-sm text-muted">{payLabel[p.status]}</p></div></li>)}</ul></section>}
    </>
  );
}
