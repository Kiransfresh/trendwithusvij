import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, type Media, type Queued } from './api';
import { plural } from './format';
import { useQueued } from './pages/Import';
import { useConfig, useMe } from './session';
import { Alert, Button, Card, cx, Dialog, errorText, Loading, useToast } from './ui';

interface Account { id: string; displayName: string; platform: { name: string } }
interface OwnMedia { nextCursor: string | null; items: { id: string; title: string; kind: string; thumbnailUrl: string | null }[] }

const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => api<{ items: Account[] }>('/accounts') });
function ConnectButton({ quiet }: { quiet?: boolean }) {
  const toast = useToast();
  const connect = useMutation({ mutationFn: () => api<{ url: string }>('/accounts/meta/connect', { method: 'POST' }), onSuccess: (r) => location.assign(r.url), onError: (e) => toast(errorText(e)) });
  return <Button small={quiet} variant={quiet ? 'quiet' : undefined} busy={connect.isPending} onClick={() => connect.mutate()}>{quiet ? 'Connect another account' : 'Connect account'}</Button>;
}

/** Lists the person's own accounts, or offers to connect one. */
export function ConnectedAccounts() {
  const { data: config } = useConfig(), accounts = useAccounts();
  const qc = useQueryClient(), toast = useToast();
  const [browse, setBrowse] = useState<Account | null>(null);
  const drop = useMutation({ mutationFn: (id: string) => api(`/accounts/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }), onError: (e) => toast(errorText(e)) });
  const on = config?.features.meta, items = accounts.data?.items ?? [];
  if (!on && !items.length) return null;
  return (
    <Card>
      <h2 className="font-semibold">Your Facebook and Instagram</h2>
      <p className="mt-1 text-sm text-muted">Import media from your own Facebook Pages and linked Instagram professional accounts. After connecting, pasted links to your own posts work too.</p>
      {!!items.length && <ul className="mt-4 grid gap-3">{items.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-2"><span className="min-w-40 flex-1 break-words">{a.platform.name}: {a.displayName}</span><Button small onClick={() => setBrowse(a)} aria-label={`Browse ${a.platform.name} ${a.displayName}`}>Browse</Button><Button small variant="ghost" onClick={() => drop.mutate(a.id)} aria-label={`Disconnect ${a.platform.name} ${a.displayName}`}>Disconnect</Button></li>)}</ul>}
      {on && !accounts.isPending && <div className="mt-4"><ConnectButton quiet={!!items.length} /><details className="mt-3 text-sm"><summary className="inline-flex min-h-9 items-center text-muted underline hover:text-text">A Page is missing, or connecting failed</summary><ol className="mt-1 grid list-decimal gap-1.5 pl-5"><li>Press {items.length ? 'Connect another account' : 'Connect account'} and continue as yourself.</li><li>If Facebook shows an old choice, press Edit settings.</li><li>Choose "Opt in to current Pages only" and tick each Page. Do the same for Instagram accounts.</li><li>Keep every permission switched on, then press Save.</li></ol><p className="mt-2 text-muted">Only a Page you manage can be connected. Instagram needs a professional account that is linked to the Page.</p></details></div>}
      {browse && <Browse a={browse} onClose={() => setBrowse(null)} />}
    </Card>
  );
}

const META = /(^|\.)(facebook\.com|fb\.com|fb\.watch|instagram\.com|instagr\.am)$/;
/** Shown when a pasted Facebook or Instagram link is refused: the permitted way to get the same media. */
export function OwnAccountHelp({ url }: { url: string }) {
  const { data: config } = useConfig(), accounts = useAccounts();
  if (!config?.features.meta || accounts.isPending || !META.test(URL.parse(url)?.hostname ?? '')) return null;
  return accounts.data?.items.length ? <p className="mt-3 text-sm">If it is yours, connect the Page or account it was posted on.</p> : <div className="mt-4"><ConnectButton /></div>;
}
const MOST = 100;
function Browse({ a, onClose }: { a: Account; onClose: () => void }) {
  const nav = useNavigate(), queued = useQueued(), bulk = useMe().data?.usage.plan.bulkImport;
  const [chosen, setChosen] = useState<string[]>([]);
  const q = useInfiniteQuery({ queryKey: ['own', a.id], initialPageParam: '', queryFn: ({ pageParam }) => api<OwnMedia>(`/accounts/${a.id}/media${pageParam ? `?after=${encodeURIComponent(pageParam)}` : ''}`), getNextPageParam: (l) => l.nextCursor ?? undefined });
  const add = useMutation({
    mutationFn: async (): Promise<Queued & { batchId?: string }> => {
      if (chosen.length > 1) return api<Queued & { batchId: string }>(`/accounts/${a.id}/media/import`, { body: { externalIds: chosen } });
      const m = await api<Media>(`/accounts/${a.id}/media/${chosen[0]}/import`, { method: 'POST' });
      return api<Queued>('/downloads', { body: { mediaItemIds: [m.id] } });
    }, onSuccess: (r) => queued(r, () => nav(r.batchId ? `/imports/${r.batchId}` : '/downloads')),
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : bulk ? [...c, id].slice(0, MOST) : [id]));
  return (
    <Dialog wide title={`Media from ${a.displayName}`} onClose={onClose}>
      {q.isPending ? <Loading /> : q.error ? <Alert>{errorText(q.error)}</Alert> : !items.length && !q.hasNextPage ? <p className="text-muted">No media that can be imported was found. Meta leaves out some videos, such as those with licensed music.</p> : (
        <><ul className="grid max-h-[55dvh] grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-4">{items.map((m) => { const on = chosen.includes(m.id); return <li key={m.id}><button type="button" aria-pressed={on} onClick={() => toggle(m.id)} className={cx('relative block w-full overflow-hidden rounded-xl border-2 text-left transition', on ? 'border-secondary' : 'border-transparent hover:border-line')}>{m.thumbnailUrl ? <img src={m.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full object-cover" /> : <span className="block aspect-square bg-raised" />}{on && <span className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-primary"><Check className="size-4" aria-hidden /></span>}<span className="block truncate p-2 text-sm" title={m.title}>{m.title}</span></button></li>; })}</ul>
          {add.error && <div className="mt-3"><Alert>{errorText(add.error)}</Alert></div>}
          <div className="mt-4 flex flex-wrap items-center gap-2">{bulk && items.length > 1 && <Button variant="quiet" onClick={() => setChosen(chosen.length ? [] : items.slice(0, MOST).map((m) => m.id))}>{chosen.length ? 'Clear choice' : 'Choose all shown'}</Button>}{q.hasNextPage && <Button variant="quiet" busy={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Show more</Button>}<Button className="ml-auto" disabled={!chosen.length} busy={add.isPending} onClick={() => add.mutate()}>Import {plural(chosen.length, 'item')}</Button></div></>)}
    </Dialog>
  );
}
