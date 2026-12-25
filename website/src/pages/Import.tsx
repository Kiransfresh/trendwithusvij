import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste, CopyMinus, Download, FileUp, ListPlus, Lock, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ConnectedAccounts, OwnAccountHelp } from '../Accounts';
import { api, type Batch, type BatchHead, type Media, type Queued } from '../api';
import { bytes, plural } from '../format';
import { Title } from '../Layout';
import { kindName, PlatformIcon, platformNames, readLinks } from '../platforms';
import { Badge, mediaState, OfficialPlayer, Row, useJobActions } from '../queue';
import { useConfig, useMe } from '../session';
import { Alert, Bar, Button, buttonClass, Card, cx, errorText, inputClass, LoadError, Loading, Tabs, useToast } from '../ui';

const RIGHTS = [['OWN_CONTENT', 'I created it'], ['LICENSED', 'The creator allows it (licence, permission or shared download)'], ['PUBLIC_DOMAIN', 'It is in the public domain'], ['CREATOR_EXPORT', 'It is from my own creator export']] as const;

export function useQueued() {
  const qc = useQueryClient(), toast = useToast();
  return (r: Queued, then?: () => void) => {
    for (const k of ['me', 'downloads', 'usage', 'batch', 'batches']) qc.invalidateQueries({ queryKey: [k] });
    if (!r.accepted.length) return toast(r.rejected[0]?.message ?? 'Nothing was added.');
    toast(`${plural(r.accepted.length, 'download')} added${r.rejected.length ? `. ${r.rejected.length} skipped: ${r.rejected[0]!.message}` : ''}`);
    then?.();
  };
}
function Preview({ m }: { m: Media }) {
  const queued = useQueued(), nav = useNavigate();
  const go = useMutation({ mutationFn: () => api<Queued>('/downloads', { body: { mediaItemIds: [m.id] } }), onSuccess: (r) => queued(r, () => nav('/downloads')) });
  const ok = m.status === 'AUTHORIZED', shown = m.previewUrl;
  return (
    <Card aria-live="polite">
      <div className="flex flex-col gap-5 sm:flex-row">
        {ok && shown ? <div className="grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-bg sm:w-64">{m.kind === 'VIDEO' ? <video src={shown} controls preload="metadata" className="size-full object-contain" /> : m.kind === 'AUDIO' ? <audio src={shown} controls preload="metadata" className="w-full px-3" /> : <img src={shown} alt="" referrerPolicy="no-referrer" className="size-full object-contain" />}</div> : m.thumbnailUrl && <img src={m.thumbnailUrl} alt="" referrerPolicy="no-referrer" className="aspect-video w-full self-start rounded-xl object-cover sm:w-64" />}
        <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><PlatformIcon code={m.platform?.code} kind={m.kind} className="size-5" /><Badge s={mediaState(m)} /></div><h2 className="mt-2 break-words text-lg font-semibold">{m.title}</h2>{m.author && <p className="text-sm">By {m.author}</p>}<p className="mt-1 text-sm text-muted">{ok ? `${m.kind ? kindName[m.kind] : 'File'}, ${bytes(m.sizeBytes)}` : m.statusReason}</p>{m.nextStep && <p className="mt-2 text-sm">{m.nextStep}</p>}<OfficialPlayer m={m} />
          {go.error && <div className="mt-3"><Alert>{errorText(go.error)}</Alert></div>}{ok && <Button className="mt-4" busy={go.isPending} onClick={() => go.mutate()}><Download className="size-4" />Download</Button>}{m.status === 'UNAUTHORIZED' && <OwnAccountHelp url={m.sourceUrl} />}</div>
      </div>
    </Card>
  );
}

export function Add() {
  const me = useMe(), { data: config } = useConfig();
  const nav = useNavigate(), qc = useQueryClient(), toast = useToast(), start = (useLocation().state as { text?: string } | null)?.text ?? '';
  const [mode, setMode] = useState<'links' | 'files'>('links');
  const [text, setText] = useState(start), [file, setFile] = useState<File | null>(null), [basis, setBasis] = useState<string>('OWN_CONTENT'), [sure, setSure] = useState(false), [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null), area = useRef<HTMLTextAreaElement>(null), ids = useId();
  const l = readLinks(text), extra = l.lines.length - l.unique.length;
  const max = Number(config?.settings['limits.maxBulkUrls'] ?? 100), maxMb = config?.settings['limits.maxFileSizeMb'];
  const many = mode === 'links' && (!!file || l.unique.length > 1), locked = many && me.data?.usage.plan.bulkImport === false;
  const submit = useMutation({
    mutationFn: async (): Promise<Media | null> => {
      const rights = { rightsBasis: basis, rightsConfirmed: true };
      if (mode === 'links' && !many) return api<Media>('/media/validate', { body: { url: l.unique[0], ...rights } });
      const form = new FormData();
      if (file) { form.set('rightsConfirmed', 'true'); form.set('rightsBasis', basis); form.set('file', file); }
      if (mode === 'files') { await api('/media/exports', { form }); qc.invalidateQueries({ queryKey: ['files'] }); setFile(null); toast('Added to your gallery.'); return null; }
      const b = await (file ? api<BatchHead>('/media/bulk/file', { form }) : api<BatchHead>('/media/bulk', { body: { urls: l.lines, ...rights } }));
      nav(`/imports/${b.id}`); return null;
    },
  });
  const choose = (f: File | null | undefined) => {
    if (!f) return;
    if (mode === 'links' && !/\.(txt|csv)$/i.test(f.name)) return toast('Drop a TXT or CSV list here. Add videos, music and images under My files.');
    setFile(f); submit.reset();
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) choose(f); else if (mode === 'links') setText((t) => [t, e.dataTransfer.getData('text')].filter(Boolean).join('\n')); };
  const paste = async () => { try { const t = await navigator.clipboard.readText(); if (t.trim()) setText((v) => [v.trimEnd(), t.trim()].filter(Boolean).join('\n')); else toast('The clipboard is empty.'); } catch { toast('The browser did not allow it. Press Ctrl+V in the box instead.'); area.current?.focus(); } };
  if (me.isPending) return <Loading />;
  if (me.error) return <LoadError error={me.error} retry={me.refetch} />;
  const ready = mode === 'files' ? !!file : !!file || l.unique.length > l.invalid;
  return (
    <>
      <Title sub="Paste links from different sources together. Each one is recognised and checked before anything is downloaded.">Bulk downloader</Title>
      <div className="stagger grid gap-5">
        <Card className="p-3 sm:p-5">
          <div className="max-w-sm"><Tabs label="What to add" value={mode} onChange={(m) => { setMode(m); setFile(null); submit.reset(); }} items={[{ id: 'links', label: 'Links' }, { id: 'files', label: 'My files' }]} /></div>
          <form className="mt-4 grid gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); submit.mutate(); }}>
            <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={drop} className={cx('overflow-hidden rounded-2xl border-2 border-dashed transition-colors focus-within:border-secondary', over ? 'border-accent bg-raised' : 'border-line bg-bg/45')}>
              {file ? <div className="grid min-h-60 place-content-center justify-items-center gap-1 p-6 text-center"><FileUp className="mb-2 size-8 text-secondary" aria-hidden /><p className="break-all text-lg font-semibold">{file.name}</p><p className="text-sm text-muted">{bytes(file.size)}</p><Button small variant="quiet" className="mt-3" onClick={() => setFile(null)}><X className="size-4" />Remove file</Button></div>
                : mode === 'links' ? <><label htmlFor={`${ids}t`} className="sr-only">Links, one on each line</label><textarea ref={area} id={`${ids}t`} rows={9} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder={`Paste up to ${max} links here, one on each line, or drop a TXT or CSV list\n\nhttps://example.com/my-video.mp4\nhttps://drive.google.com/file/d/…/view`} className="block min-h-60 w-full resize-y bg-transparent p-4 text-base leading-relaxed placeholder:text-muted/80 focus:outline-none" /></>
                : <button type="button" onClick={() => pick.current?.click()} className="grid min-h-60 w-full place-content-center justify-items-center gap-1 p-6 text-center"><Upload className="mb-2 size-8 text-secondary" aria-hidden /><span className="text-lg font-semibold">Choose a file, or drop it here</span><span className="max-w-md text-sm text-muted">A video, music file or image up to {maxMb} MB, for example your own video from YouTube Studio.</span></button>}
              {mode === 'links' && !file && <div className="flex flex-wrap items-center gap-2 border-t border-line p-2.5"><Button small variant="quiet" onClick={paste}><ClipboardPaste className="size-4" />Paste</Button><Button small variant="quiet" onClick={() => pick.current?.click()}><FileUp className="size-4" />TXT or CSV</Button>{extra > 0 && <Button small variant="quiet" onClick={() => setText(l.unique.join('\n'))}><CopyMinus className="size-4" />Remove {plural(extra, 'duplicate')}</Button>}{text && <Button small variant="ghost" onClick={() => { setText(''); submit.reset(); }}><Trash2 className="size-4" />Clear</Button>}<span className="ml-auto pr-1 text-sm tabular-nums text-muted" aria-live="polite">{l.unique.length} / {max}</span></div>}
              <input ref={pick} type="file" hidden accept={mode === 'links' ? '.txt,.csv' : 'video/*,audio/*,image/*'} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            {mode === 'links' && !file && l.unique.length > 0 && <ul aria-label="Recognised sources" className="flex flex-wrap gap-2">{l.by.map(([c, n]) => <li key={c} className="inline-flex animate-rise items-center gap-2 rounded-full bg-raised px-3 py-1.5 text-sm"><PlatformIcon code={c} className="size-4" />{platformNames[c]}<strong className="tabular-nums">{n}</strong></li>)}{l.invalid > 0 && <li className="inline-flex items-center gap-2 rounded-full bg-raised px-3 py-1.5 text-sm text-warn">Not a link<strong className="tabular-nums">{l.invalid}</strong></li>}</ul>}
            {locked ? <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-raised p-4"><Lock className="size-5 text-secondary" aria-hidden /><p className="flex-1 basis-56"><strong className="block">Several links at once are part of the Daily plans</strong><span className="text-sm text-muted">On the Free plan, add one link at a time.</span></p><Link to="/premium" className={buttonClass('primary', true)}>See plans</Link></div> : <>
              <div className="grid items-end gap-4 md:grid-cols-2">{mode === 'links' && <div><label htmlFor={`${ids}r`} className="mb-1.5 block text-sm font-medium">If it can be downloaded, why may you save it?</label><select id={`${ids}r`} value={basis} onChange={(e) => setBasis(e.target.value)} className={inputClass}>{RIGHTS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></div>}
                <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} required className="size-5 shrink-0 accent-primary" />{mode === 'files' ? 'I confirm that I have the right to store this media.' : 'I will only download media that I have the right to save.'}</label></div>
              {l.unique.length > max && !file && <Alert>Up to {max} links can be checked at once. Remove {l.unique.length - max}.</Alert>}
              {submit.error && <Alert>{errorText(submit.error)}</Alert>}
              <Button type="submit" busy={submit.isPending} disabled={!ready || (!file && l.unique.length > max)} className="min-h-12 text-base">{mode === 'files' ? 'Add to gallery' : file ? 'Check this list' : l.unique.length > 1 ? `Check ${l.unique.length} links` : 'Check link'}</Button></>}
          </form>
        </Card>
        {submit.data && <Preview key={submit.data.id} m={submit.data} />}
        <ConnectedAccounts />
      </div>
    </>
  );
}

type Show = 'all' | 'ready' | 'problem';
export function BatchPage() {
  const { id } = useParams();
  const qc = useQueryClient(), toast = useToast(), queued = useQueued();
  const q = useQuery({ queryKey: ['batch', id], queryFn: () => api<Batch>(`/media/batches/${id}`), refetchInterval: (s) => { const b = s.state.data; return b?.status === 'VALIDATING' || b?.downloads.active ? 1200 : false; } });
  const [off, setOff] = useState<Set<string>>(new Set()), [show, setShow] = useState<Show>('all');
  const actions = useJobActions();
  const b = q.data, active = b?.downloads.active ?? 0;
  // The allowance and gallery change when files finish.
  useEffect(() => { for (const k of ['me', 'usage', 'files']) qc.invalidateQueries({ queryKey: [k] }); }, [active, qc]);
  const settled = { onSettled: () => qc.invalidateQueries({ queryKey: ['batch', id] }), onError: (e: unknown) => toast(errorText(e)) };
  const go = useMutation({ mutationFn: (mediaItemIds: string[]) => api<Queued>(`/media/batches/${id}/start`, { body: { mediaItemIds } }), ...settled, onSuccess: (r) => queued(r) });
  const cancel = useMutation({ mutationFn: () => api(`/media/batches/${id}/cancel`, { method: 'POST' }), ...settled });
  const retry = useMutation({ mutationFn: () => api<Queued>(`/media/batches/${id}/retry`, { method: 'POST' }), ...settled, onSuccess: (r) => queued(r) });
  if (q.isPending) return <Loading />;
  if (q.error || !b) return <LoadError error={q.error} retry={q.refetch} />;
  const c = b.counts, d = b.downloads, checking = b.status === 'VALIDATING';
  const free = b.items.filter((i) => i.status === 'AUTHORIZED' && !i.job), chosen = free.filter((i) => !off.has(i.id));
  const tiles: [string, number, string?][] = [['Submitted', c.submitted], ['Valid', c.valid], ['Ready', c.ready, 'text-success'], ['Restricted', c.restricted, 'text-warn'], ['Unsupported', c.unsupported, 'text-warn'], ['Invalid', c.invalid, 'text-warn'], ['Duplicates', c.duplicates], ...(c.failed ? [['Not checked', c.failed, 'text-danger'] as [string, number, string]] : [])];
  const rows = b.items.filter((i) => show === 'all' || (show === 'ready') === (i.status === 'AUTHORIZED' || i.status === 'PENDING'));
  const toggle = (i: string, on: boolean) => setOff((s) => { const n = new Set(s); if (on) n.delete(i); else n.add(i); return n; });
  return (
    <>
      <Title sub={checking ? `Checking ${b.checkedCount} of ${b.totalCount} links` : c.ready ? `${c.ready} of ${plural(c.submitted, 'link')} can be downloaded.` : 'None of these links can be downloaded here.'}>Bulk download</Title>
      {checking && <div className="mb-5"><Bar label="Links checked" value={(b.checkedCount / b.totalCount) * 100} live /></div>}
      <dl className="mb-5 grid grid-cols-4 gap-px overflow-hidden rounded-2xl border border-line sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none">{tiles.map(([n, v, tone]) => <div key={n} className="flex flex-col-reverse justify-end bg-card px-3 py-3.5"><dt className="truncate text-xs text-muted">{n}</dt><dd className={cx('text-2xl font-bold tabular-nums', v > 0 && tone)}>{v}</dd></div>)}</dl>
      {d.total > 0 && <Card className="mb-5"><div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h2 className="font-semibold">{d.active ? 'Downloading' : 'Finished'}</h2><p className="text-sm tabular-nums text-muted">{d.completed} completed, {d.failed} failed, {d.cancelled} cancelled, {d.active} left</p></div><Bar label="Whole bulk download" value={d.progress} live={d.active > 0} />
        {(d.active > 0 || d.failed > 0) && <div className="mt-4 flex flex-wrap gap-2">{d.active > 0 && <Button small variant="quiet" busy={cancel.isPending} onClick={() => cancel.mutate()}><X className="size-4" />Cancel the rest</Button>}{d.failed > 0 && <Button small variant="quiet" busy={retry.isPending} onClick={() => retry.mutate()}><RotateCcw className="size-4" />Retry {d.failed} failed</Button>}</div>}</Card>}
      <div className="sticky top-14 frost z-10 mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line p-2 lg:top-3">
        <div className="w-full sm:w-80"><Tabs label="Show" value={show} onChange={setShow} items={[{ id: 'all', label: `All ${b.items.length}` }, { id: 'ready', label: `Ready ${c.ready + c.checking}` }, { id: 'problem', label: `Not available ${b.items.length - c.ready - c.checking}` }]} /></div>
        {!checking && free.length > 0 && <><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={chosen.length === free.length} ref={(e) => { if (e) e.indeterminate = chosen.length > 0 && chosen.length < free.length; }} onChange={(e) => setOff(new Set(e.target.checked ? [] : free.map((i) => i.id)))} />Choose all ready</label><Button className="ml-auto" busy={go.isPending} disabled={!chosen.length} onClick={() => go.mutate(chosen.map((i) => i.id))}><Download className="size-4" />Download {plural(chosen.length, 'item')}</Button></>}
      </div>
      <ul className="grid gap-2">{rows.map((i) => <Row key={i.id} item={i} job={i.job} actions={actions} select={!checking && i.status === 'AUTHORIZED' && !i.job ? { checked: !off.has(i.id), onChange: (on) => toggle(i.id, on) } : undefined}>{i.statusReason && i.status !== 'AUTHORIZED' && <p className="mt-1 text-sm">{i.statusReason}{i.nextStep && <span className="mt-1 block text-muted">{i.nextStep}</span>}</p>}<OfficialPlayer m={i} /></Row>)}</ul>
      {!rows.length && <p className="py-10 text-center text-muted">Nothing here.</p>}
      {!checking && c.restricted > 0 && <div className="mt-6"><ConnectedAccounts /></div>}
      <Link to="/add" className={cx(buttonClass('quiet'), 'mt-6')}><ListPlus className="size-4" />Add more links</Link>
    </>
  );
}
