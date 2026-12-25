import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronLeft, ChevronRight, LifeBuoy, LogOut, Settings as Gear, Shield } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ConnectedAccounts } from '../Accounts';
import { api } from '../api';
import { date, dateTime } from '../format';
import { useConfig, useMe, useSession } from '../session';
import { Alert, Button, Card, cx, Dialog, Empty, errorText, Field, inputClass, LoadError, Loading, useToast } from '../ui';

const Page = ({ title, children }: { title: string; children: ReactNode }) => <div className="max-w-2xl"><Link to="/profile" className="mb-3 inline-flex min-h-10 items-center gap-1 text-sm text-muted hover:text-text"><ChevronLeft className="size-4" />Profile</Link><h1 className="mb-6 text-2xl font-bold sm:text-3xl">{title}</h1><div className="grid gap-5">{children}</div></div>;
const form = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };

export function Profile() {
  const { data: me } = useMe(), { signOut } = useSession();
  if (!me) return <Loading />;
  const links = [['notifications', 'Notifications', Bell], ['settings', 'Settings', Gear], ['support', 'Support', LifeBuoy], ['privacy', 'Privacy and your data', Shield]] as const;
  return (
    <div className="max-w-2xl"><h1 className="mb-6 text-2xl font-bold sm:text-3xl">Profile</h1>
      <Card className="flex items-center gap-4"><span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-linear-to-br from-primary to-accent text-xl font-bold">{me.user.name[0]?.toUpperCase()}</span><div className="min-w-0"><p className="truncate text-lg font-semibold">{me.user.name}</p><p className="truncate text-muted">{me.user.email}</p><p className="text-sm text-muted">Member since {date(me.user.createdAt)}</p></div></Card>
      <nav aria-label="Account" className="mt-5 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">{links.map(([to, label, Icon]) => <Link key={to} to={`/profile/${to}`} className="flex min-h-14 items-center gap-3 px-5 font-medium hover:bg-raised"><Icon className="size-5 text-muted" aria-hidden /><span className="flex-1">{label}</span>{to === 'notifications' && me.unreadNotifications > 0 && <span className="rounded-full bg-primary px-2 text-sm font-semibold">{me.unreadNotifications}</span>}<ChevronRight className="size-4 text-muted" aria-hidden /></Link>)}</nav>
      <Button variant="ghost" className="mt-5" onClick={signOut}><LogOut className="size-4" />Sign out</Button>
    </div>
  );
}
interface Note { id: string; title: string; body: string; readAt: string | null; createdAt: string }
export function Notifications() {
  const qc = useQueryClient();
  const q = useInfiniteQuery({ queryKey: ['notifications'], initialPageParam: 1, queryFn: ({ pageParam }) => api<{ total: number; unread: number; items: Note[] }>(`/notifications?page=${pageParam}`), getNextPageParam: (l, all) => (all.length * 20 < l.total ? all.length + 1 : undefined) });
  const unread = q.data?.pages[0]?.unread ?? 0;
  const read = useMutation({ mutationFn: () => api('/notifications/read', { body: {} }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['me'] }); qc.invalidateQueries({ queryKey: ['notifications'] }); } });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return <Page title="Notifications">{unread > 0 && <Button small variant="quiet" className="justify-self-start" busy={read.isPending} onClick={() => read.mutate()}>Mark all as read</Button>}{q.isPending ? <Loading /> : q.error ? <LoadError error={q.error} retry={q.refetch} /> : !items.length ? <Empty icon={<Bell />} title="Nothing new">Updates about payments, plans and support appear here.</Empty> : <ul className="grid gap-2">{items.map((n) => <li key={n.id} className={cx('rounded-xl border bg-card p-4', n.readAt ? 'border-line' : 'border-secondary')}><p className="font-semibold">{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</p><p className="text-muted">{n.body}</p><p className="mt-1 text-sm text-muted">{dateTime(n.createdAt)}</p></li>)}</ul>}{q.hasNextPage && <Button variant="quiet" busy={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Show more</Button>}</Page>;
}
interface Device { id: string; client: string; userAgent: string | null; lastUsedAt: string; current: boolean }
export function Settings() {
  const { data: me } = useMe();
  const qc = useQueryClient(), toast = useToast();
  const onError = (e: unknown) => toast(errorText(e));
  const devices = useQuery({ queryKey: ['sessions'], queryFn: () => api<{ items: Device[] }>('/me/sessions') });
  const name = useMutation({ mutationFn: (b: object) => api('/me', { method: 'PATCH', body: b }), onSuccess: () => { toast('Name saved.'); qc.invalidateQueries({ queryKey: ['me'] }); }, onError });
  const pw = useMutation({ mutationFn: (b: Record<string, string>) => api('/me/password', { body: b.currentPassword ? b : { newPassword: b.newPassword } }), onSuccess: () => { toast('Password saved. Other devices were signed out.'); qc.invalidateQueries({ queryKey: ['sessions'] }); qc.invalidateQueries({ queryKey: ['me'] }); }, onError });
  const out = useMutation({ mutationFn: (id: string) => api(`/me/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }), onError });
  if (!me) return <Loading />;
  return (
    <Page title="Settings">
      <Card><form className="grid gap-4" onSubmit={(e) => name.mutate(form(e))}><Field label="Name" name="name" defaultValue={me.user.name} required maxLength={120} autoComplete="name" /><Button type="submit" small variant="quiet" className="justify-self-start" busy={name.isPending}>Save name</Button></form></Card>
      <Card><h2 className="mb-4 font-semibold">{me.user.hasPassword ? 'Change password' : 'Add a password'}</h2><form className="grid gap-4" onSubmit={(e) => { const el = e.currentTarget; pw.mutate(form(e), { onSuccess: () => el.reset() }); }}>{me.user.hasPassword && <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />}<Field label="New password" name="newPassword" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." /><Button type="submit" small variant="quiet" className="justify-self-start" busy={pw.isPending}>Save password</Button></form></Card>
      <ConnectedAccounts />
      <Card><h2 className="mb-4 font-semibold">Signed-in devices</h2><ul className="grid gap-3">{devices.data?.items.map((d) => <li key={d.id} className="flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate">{d.client === 'mobile' ? 'Mobile app' : 'Web browser'}{d.current && ' (this device)'}</p><p className="truncate text-sm text-muted">Last used {dateTime(d.lastUsedAt)}</p></div>{!d.current && <Button small variant="ghost" onClick={() => out.mutate(d.id)}>Sign out</Button>}</li>)}</ul></Card>
    </Page>
  );
}
export function ConnectCallback() {
  const [p] = useSearchParams(); const nav = useNavigate(), qc = useQueryClient(), toast = useToast(); const once = useRef(false);
  const m = useMutation({ mutationFn: () => api('/accounts/meta/complete', { body: { code: p.get('code'), state: p.get('state') } }), onSuccess: () => { toast('Account connected. Choose Browse to import.'); qc.invalidateQueries({ queryKey: ['accounts'] }); nav('/add', { replace: true }); } });
  useEffect(() => { if (!once.current && p.get('code')) { once.current = true; m.mutate(); } });
  if (!p.get('code')) return <Page title="Not connected"><Alert>The connection was cancelled, so nothing was shared.</Alert><Link to="/add" className="underline">Back to Add media</Link></Page>;
  return m.error ? <Page title="Connection failed"><Alert>{errorText(m.error)}</Alert><Link to="/add" className="underline">Back to Add media</Link></Page> : <Loading />;
}
interface Ticket { id: string; subject: string; message: string; reply: string | null; status: string; createdAt: string }
export function Support() {
  const { data: config } = useConfig(); const qc = useQueryClient(), toast = useToast();
  const q = useQuery({ queryKey: ['tickets'], queryFn: () => api<{ items: Ticket[] }>('/support/tickets') });
  const add = useMutation({ mutationFn: (b: object) => api('/support/tickets', { body: b }), onSuccess: () => { toast('Sent. We will reply here.'); qc.invalidateQueries({ queryKey: ['tickets'] }); } });
  const mail = config?.settings['support.email'] as string, phone = config?.settings['support.phone'] as string;
  return (
    <Page title="Support">
      <Card><form className="grid gap-4" onSubmit={(e) => { const el = e.currentTarget; add.mutate(form(e), { onSuccess: () => el.reset() }); }}>{add.error && <Alert>{errorText(add.error)}</Alert>}<Field label="Subject" name="subject" required minLength={3} maxLength={150} /><div><label htmlFor="msg" className="mb-1.5 block text-sm font-medium">How can we help?</label><textarea id="msg" name="message" required minLength={10} maxLength={5000} rows={5} className={inputClass} /></div><Button type="submit" busy={add.isPending} className="justify-self-start">Send</Button></form>{(mail || phone) && <p className="mt-4 text-sm text-muted">You can also reach us at {mail && <a className="underline" href={`mailto:${mail}`}>{mail}</a>}{mail && phone && ' or '}{phone && <a className="underline" href={`tel:${phone}`}>{phone}</a>}.</p>}</Card>
      {q.data?.items.map((t) => <Card key={t.id}><div className="flex justify-between gap-3"><h2 className="font-semibold">{t.subject}</h2><span className="shrink-0 text-sm text-muted">{{ OPEN: 'Waiting for reply', ANSWERED: 'Answered', CLOSED: 'Closed' }[t.status]}</span></div><p className="mt-1 whitespace-pre-wrap text-muted">{t.message}</p>{t.reply && <div className="mt-4 rounded-xl bg-raised p-4"><p className="text-sm font-semibold">Our reply</p><p className="mt-1 whitespace-pre-wrap">{t.reply}</p></div>}<p className="mt-3 text-sm text-muted">{dateTime(t.createdAt)}</p></Card>)}
    </Page>
  );
}
export function Data() {
  const { data: me } = useMe(), { dropped } = useSession(); const [open, setOpen] = useState(false); const toast = useToast();
  const save = useMutation({ mutationFn: async () => { const url = URL.createObjectURL(new Blob([JSON.stringify(await api<object>('/me/export'), null, 2)], { type: 'application/json' })); Object.assign(document.createElement('a'), { href: url, download: 'trend-with-us-data.json' }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); }, onError: (e) => toast(errorText(e)) });
  const del = useMutation({ mutationFn: (b: Record<string, string>) => api('/me', { method: 'DELETE', body: b }), onSuccess: dropped });
  return (
    <Page title="Privacy and your data">
      <Card><h2 className="font-semibold">Get a copy</h2><p className="mb-4 mt-1 text-muted">Your profile, links, downloads, payments and messages in one file.</p><Button small variant="quiet" busy={save.isPending} onClick={() => save.mutate()}>Download my data</Button></Card>
      <Card><h2 className="font-semibold">Delete your account</h2><p className="mb-4 mt-1 text-muted">Your files, history and personal details are erased, and any paid time left is lost. Payment records are kept without your name, as accounting requires.</p><Button small variant="danger" onClick={() => setOpen(true)}>Delete account</Button></Card>
      <p className="text-sm text-muted"><Link to="/privacy-policy" className="underline">Privacy Policy</Link> and <Link to="/terms" className="underline">Terms</Link></p>
      {open && <Dialog title="Delete your account?" onClose={() => setOpen(false)}><form className="grid gap-4" onSubmit={(e) => del.mutate(form(e))}><p className="text-muted">This cannot be undone.</p>{del.error && <Alert>{errorText(del.error)}</Alert>}<Field label="Type DELETE to confirm" name="confirm" required pattern="DELETE" autoComplete="off" />{me?.user.hasPassword && <Field label="Your password" name="password" type="password" autoComplete="current-password" required />}<Button type="submit" variant="danger" busy={del.isPending}>Delete my account</Button></form></Dialog>}
    </Page>
  );
}
