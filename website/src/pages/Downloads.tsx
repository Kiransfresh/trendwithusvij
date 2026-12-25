import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Layers } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, type BatchHead, type JobRow } from '../api';
import { dateTime, plural } from '../format';
import { Title } from '../Layout';
import { Row, useJobActions } from '../queue';
import { Bar, Button, buttonClass, cx, Empty, errorText, LoadError, Loading, Tabs, useToast } from '../ui';

type View = 'active' | 'finished' | 'bulk';
export function Downloads() {
  const [view, setView] = useState<View>('active');
  return (
    <>
      <Title>Downloads</Title>
      <div className="mb-5 max-w-md"><Tabs label="Show" value={view} onChange={setView} items={[{ id: 'active', label: 'In progress' }, { id: 'finished', label: 'History' }, { id: 'bulk', label: 'Bulk' }]} /></div>
      {view === 'bulk' ? <Batches /> : <Jobs key={view} view={view} onRetry={() => setView('active')} />}
    </>
  );
}
const more = <Link to="/add" className={cx(buttonClass(), 'mt-5')}>Add media</Link>;
function Jobs({ view, onRetry }: { view: 'active' | 'finished'; onRetry: () => void }) {
  const [page, setPage] = useState(1), [asking, setAsking] = useState(false);
  const qc = useQueryClient(), toast = useToast(), actions = useJobActions(onRetry);
  const q = useQuery({ queryKey: ['downloads', view, page], queryFn: () => api<{ total: number; items: JobRow[] }>(`/downloads?view=${view}&page=${page}`), refetchInterval: (s) => (view === 'active' ? (s.state.data?.items.length ? 1500 : 6000) : false) });
  const clear = useMutation({ mutationFn: () => api('/downloads/history', { method: 'DELETE' }), onSuccess: () => { setAsking(false); setPage(1); toast('History cleared. Your files are still in the gallery.'); qc.invalidateQueries({ queryKey: ['downloads'] }); qc.invalidateQueries({ queryKey: ['usage'] }); }, onError: (e) => toast(errorText(e)) });
  if (q.isPending) return <Loading />;
  if (q.error) return <LoadError error={q.error} retry={q.refetch} />;
  if (!q.data.items.length) return <Empty icon={<Download />} title={view === 'active' ? 'Nothing is downloading' : 'No history yet'}>{view === 'active' ? <><p>Finished downloads move to History.</p>{more}</> : 'Completed, failed and cancelled downloads appear here.'}</Empty>;
  return (
    <>
      {view === 'finished' && <div className="mb-3 flex min-h-10 flex-wrap items-center justify-end gap-2">{asking ? <><p className="flex-1 text-sm">Clear the whole history? Files in your gallery stay.</p><Button small variant="quiet" onClick={() => setAsking(false)}>Keep</Button><Button small variant="danger" busy={clear.isPending} onClick={() => clear.mutate()}>Clear history</Button></> : <Button small variant="ghost" onClick={() => setAsking(true)}>Clear history</Button>}</div>}
      <ul className="stagger grid gap-2">{q.data.items.map((j) => <Row key={j.id} item={j} job={j} removable={view === 'finished'} actions={actions} />)}</ul>
      <Pager page={page} total={q.data.total} onPage={setPage} />
    </>
  );
}
const sources: Record<string, string> = { PASTE: 'Pasted links', TXT: 'TXT list', CSV: 'CSV list', ACCOUNT: 'Your account' };
export function BatchCard({ b }: { b: BatchHead }) {
  const checking = b.status === 'VALIDATING', d = b.downloads;
  return <li><Link to={`/imports/${b.id}`} className="block rounded-2xl border border-line bg-card p-4 transition hover:border-secondary"><span className="flex flex-wrap items-baseline justify-between gap-x-4"><strong>{sources[b.source] ?? 'Links'}, {plural(b.totalCount, 'item')}</strong><span className="text-sm text-muted">{dateTime(b.createdAt)}</span></span><span className="mb-3 mt-1 block text-sm tabular-nums text-muted">{checking ? `Checking ${b.checkedCount} of ${b.totalCount}` : d.total ? `${d.completed} completed, ${d.failed} failed, ${d.active} left` : `${b.counts.ready} ready to download`}</span><Bar label="Progress" value={checking ? (b.checkedCount / b.totalCount) * 100 : d.progress} live={checking || d.active > 0} /></Link></li>;
}
function Batches() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['batches', 'all', page], queryFn: () => api<{ total: number; items: BatchHead[] }>(`/media/batches?page=${page}`), refetchInterval: (s) => (s.state.data?.items.some((b) => b.status === 'VALIDATING' || b.downloads.active) ? 2000 : false) });
  if (q.isPending) return <Loading />;
  if (q.error) return <LoadError error={q.error} retry={q.refetch} />;
  if (!q.data.items.length) return <Empty icon={<Layers />} title="No bulk downloads yet"><p>Lists of links that you check together appear here.</p>{more}</Empty>;
  return <><ul className="stagger grid gap-2">{q.data.items.map((b) => <BatchCard key={b.id} b={b} />)}</ul><Pager page={page} total={q.data.total} onPage={setPage} /></>;
}
export function Pager({ page, total, onPage, size = 20 }: { page: number; total: number; onPage: (p: number) => void; size?: number }) {
  const last = Math.ceil(total / size);
  if (last <= 1) return null;
  return <nav aria-label="Pages" className="mt-6 flex items-center justify-center gap-4 text-sm"><Button small variant="quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button><span className="text-muted">Page {page} of {last}</span><Button small variant="quiet" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</Button></nav>;
}
