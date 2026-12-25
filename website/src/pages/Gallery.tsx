import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Heart, Images, Music, Play, Trash2 } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { api, type FileRow, type Kind } from '../api';
import { bytes, date } from '../format';
import { Title } from '../Layout';
import { useMe } from '../session';
import { Button, buttonClass, cx, Dialog, Empty, errorText, inputClass, LoadError, Loading, Tabs, useToast } from '../ui';
import { saveFile } from '../queue';
import { Pager } from './Downloads';

export function Gallery() {
  const advanced = useMe().data?.usage.plan.advancedGallery ?? false;
  const [kind, setKind] = useState<Kind>('VIDEO'), [page, setPage] = useState(1), [search, setSearch] = useState(''), [sort, setSort] = useState('newest'), [fav, setFav] = useState(false), [open, setOpen] = useState<FileRow | null>(null), [asking, setAsking] = useState(false);
  const term = useDeferredValue(search.trim());
  const qc = useQueryClient(), toast = useToast();
  const params = new URLSearchParams({ kind, page: String(page), pageSize: '24', ...(advanced ? { sort, favourites: String(fav), ...(term ? { search: term } : {}) } : {}) });
  // Preview links last 15 minutes, so the list is renewed before they expire.
  const q = useQuery({ queryKey: ['files', params.toString()], queryFn: () => api<{ total: number; items: FileRow[] }>(`/files?${params}`), placeholderData: (p) => p, refetchInterval: 10 * 60_000 });
  const done = () => qc.invalidateQueries({ queryKey: ['files'] });
  const onError = (e: unknown) => toast(errorText(e));
  const heart = useMutation({ mutationFn: (f: FileRow) => api<FileRow>(`/files/${f.id}`, { method: 'PATCH', body: { favourite: !f.favourite } }), onSuccess: (f) => { setOpen((o) => o && { ...o, favourite: f.favourite }); done(); }, onError });
  const del = useMutation({ mutationFn: (f: FileRow) => api(`/files/${f.id}`, { method: 'DELETE' }), onSuccess: () => { setOpen(null); setAsking(false); toast('File deleted.'); done(); }, onError });
  const save = useMutation({ mutationFn: saveFile, onError });
  return (
    <>
      <Title>Gallery</Title>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72"><Tabs label="Media type" value={kind} onChange={(k) => { setKind(k); setPage(1); }} items={[{ id: 'VIDEO', label: 'Videos' }, { id: 'IMAGE', label: 'Images' }, { id: 'AUDIO', label: 'Music' }]} /></div>
        {advanced && <><input type="search" aria-label="Search by name" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={cx(inputClass, 'sm:w-56')} /><select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)} className={cx(inputClass, 'w-auto')}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="largest">Largest</option><option value="name">Name</option></select><Button variant={fav ? 'primary' : 'quiet'} aria-pressed={fav} onClick={() => { setFav(!fav); setPage(1); }}><Heart className="size-4" />Favourites</Button></>}
      </div>
      {q.isPending ? <Loading /> : q.error ? <LoadError error={q.error} retry={q.refetch} /> : !q.data.items.length ? <Empty icon={<Images />} title={term || fav ? 'No matches' : `No ${{ VIDEO: 'videos', IMAGE: 'images', AUDIO: 'music' }[kind]} yet`}>{!term && !fav && <Link to="/add" className={cx(buttonClass(), 'mt-4')}>Add media</Link>}</Empty> : (
        <ul className={cx('stagger grid gap-3', kind !== 'IMAGE' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4')}>{q.data.items.map((f) => (
          <li key={f.id}><button type="button" onClick={() => setOpen(f)} className="group w-full overflow-hidden rounded-xl border border-line bg-card text-left transition hover:border-secondary"><span className={cx('relative grid place-items-center overflow-hidden bg-bg/45', f.kind === 'VIDEO' ? 'aspect-video' : f.kind === 'AUDIO' ? 'h-24' : 'aspect-square')}>{f.kind === 'AUDIO' ? <Music className="size-8 text-secondary" aria-hidden /> : f.kind === 'VIDEO' ? <><video src={`${f.previewUrl}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden className="size-full object-cover transition duration-500 ease-soft group-hover:scale-105" /><Play className="absolute size-10 rounded-full bg-black/60 p-2.5 transition group-hover:scale-110 group-hover:bg-primary" aria-hidden /></> : <img src={f.previewUrl} alt="" loading="lazy" className="size-full object-cover transition duration-500 ease-soft group-hover:scale-105" />}{f.favourite && <Heart className="absolute right-2 top-2 size-5 fill-accent text-accent" aria-label="Favourite" />}</span><span className="block p-3"><span className="block truncate font-medium">{f.filename}</span><span className="text-sm text-muted">{bytes(f.sizeBytes)}</span></span></button></li>))}</ul>)}
      {q.data && <Pager page={page} total={q.data.total} size={24} onPage={setPage} />}
      {open && <Dialog wide title={open.filename} onClose={() => { setOpen(null); setAsking(false); }}>
        <div className="grid max-h-[60dvh] place-items-center overflow-hidden rounded-xl bg-bg">{open.kind === 'VIDEO' ? <video src={open.previewUrl} controls autoPlay playsInline className="max-h-[60dvh] w-full" /> : open.kind === 'AUDIO' ? <audio src={open.previewUrl} controls autoPlay className="w-full px-4 py-8" /> : <img src={open.previewUrl} alt={open.filename} className="max-h-[60dvh] object-contain" />}</div>
        <p className="mt-3 text-sm text-muted">{bytes(open.sizeBytes)}, added {date(open.createdAt)}{open.expiresAt && `. Kept until ${date(open.expiresAt)}`}</p>
        {asking ? <div className="mt-4 flex flex-wrap items-center gap-3"><p className="flex-1">Delete this file? This cannot be undone.</p><Button variant="quiet" onClick={() => setAsking(false)}>Keep file</Button><Button variant="danger" busy={del.isPending} onClick={() => del.mutate(open)}>Delete file</Button></div>
          : <div className="mt-4 flex flex-wrap gap-2"><Button busy={save.isPending} onClick={() => save.mutate(open.id)}><Download className="size-4" />Save to device</Button>{advanced && <Button variant="quiet" aria-pressed={open.favourite} onClick={() => heart.mutate(open)}><Heart className={cx('size-4', open.favourite && 'fill-accent text-accent')} />Favourite</Button>}<Button variant="ghost" onClick={() => setAsking(true)}><Trash2 className="size-4" />Delete</Button></div>}
      </Dialog>}
    </>
  );
}
