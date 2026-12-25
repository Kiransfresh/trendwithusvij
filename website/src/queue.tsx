import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleAlert, CircleCheck, CircleHelp, CircleX, Clock, Download, Eye, LoaderCircle, Lock, RotateCcw, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api, type JobRow, type Kind, type Media } from './api';
import { bytes, dateTime } from './format';
import { kindName, PlatformIcon } from './platforms';
import { Bar, Button, cx, errorText, useToast } from './ui';

/** Opens a short-lived link; the server marks it as an attachment, so the page stays open. */
export const saveFile = async (id: string) => { const { url } = await api<{ url: string }>(`/files/${id}/link`); location.assign(url); };

const badges = {
  VALIDATING: [LoaderCircle, 'Validating', 'text-muted'], READY: [CircleCheck, 'Ready to download', 'text-success'], QUEUED: [Clock, 'Queued', 'text-muted'], PROCESSING: [LoaderCircle, 'Processing', 'text-secondary'], DOWNLOADING: [LoaderCircle, 'Downloading', 'text-secondary'],
  COMPLETED: [CircleCheck, 'Download completed', 'text-success'], FAILED: [CircleAlert, 'Failed', 'text-danger'], UNSUPPORTED: [CircleHelp, 'Unsupported URL', 'text-warn'], PREVIEW: [Eye, 'Preview available', 'text-secondary'], PERMISSION: [Lock, 'Creator permission required', 'text-warn'], RESTRICTED: [Ban, 'Platform download restricted', 'text-warn'], CANCELLED: [CircleX, 'Cancelled', 'text-muted'],
} as const;
export type State = keyof typeof badges;
const spins = new Set<State>(['VALIDATING', 'PROCESSING', 'DOWNLOADING']);
export function Badge({ s }: { s: State }) { const [Icon, label, tone] = badges[s]; return <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-raised px-2.5 py-1 text-xs font-semibold', tone)}><Icon className={cx('size-3.5', spins.has(s) && 'animate-spin')} aria-hidden />{label}</span>; }
export const jobState = (j: JobRow): State => (j.status === 'PROCESSING' && j.bytesDownloaded > 0 ? 'DOWNLOADING' : j.status);
export const mediaState = (m: Media): State => ({ CHECKING: 'VALIDATING', READY_TO_DOWNLOAD: 'READY', PREVIEW_AVAILABLE: 'PREVIEW', CREATOR_PERMISSION_REQUIRED: 'PERMISSION', PLATFORM_DOWNLOAD_RESTRICTED: 'RESTRICTED', UNSUPPORTED_URL: 'UNSUPPORTED', CHECK_FAILED: 'FAILED', DOWNLOAD_COMPLETED: 'COMPLETED' } as const)[m.outcome];

const tall = new Set(['INSTAGRAM', 'X', 'LINKEDIN']); // Posts that show text and a picture below each other.
/** The platform's own player. It is loaded only after a click, because the platform then sees the visit. */
export function OfficialPlayer({ m }: { m: Media }) {
  const [open, setOpen] = useState(false);
  if (!m.embedUrl || !m.platform) return null;
  return (
    <div className="mt-3">
      <Button small variant="quiet" aria-expanded={open} aria-label={`${open ? 'Close' : 'Show'} preview of ${m.title}`} onClick={() => setOpen(!open)}>{open ? <X className="size-4" /> : <Eye className="size-4" />}{open ? 'Close preview' : 'Show preview'}</Button>
      {open && <><iframe src={m.embedUrl} title={`${m.title}, ${m.platform.name} player`} allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation" className={cx('mt-3 w-full max-w-xl rounded-xl border border-line bg-bg', tall.has(m.platform.code) ? 'h-[34rem]' : 'aspect-video')} /><p className="mt-2 text-xs text-muted">Played by {m.platform.name}. A post that is private or deleted does not play. <a href={m.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">Open on {m.platform.name}</a></p></>}
    </div>
  );
}

export function useJobActions(after?: () => void) {
  const qc = useQueryClient(), toast = useToast();
  const onError = (e: unknown) => toast(errorText(e));
  const act = useMutation({ mutationFn: ({ id, what }: { id: string; what: 'cancel' | 'retry' }) => api(`/downloads/${id}/${what}`, { method: 'POST' }), onSettled: () => { for (const k of ['downloads', 'me', 'usage', 'batch', 'batches']) qc.invalidateQueries({ queryKey: [k] }); }, onError, onSuccess: (_r, v) => { if (v.what === 'retry') after?.(); } });
  const save = useMutation({ mutationFn: saveFile, onError });
  const remove = useMutation({ mutationFn: (id: string) => api(`/downloads/${id}`, { method: 'DELETE' }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['downloads'] }); qc.invalidateQueries({ queryKey: ['usage'] }); }, onError });
  return { act, save, remove };
}
/** One line of any queue. `select` is given only while a choice can still be made. */
export function Row({ item, job, select, removable, actions, children }: { item: { title: string; sourceUrl: string; platform: Media['platform']; kind: Kind | null; sizeBytes: number | null; thumbnailUrl: string | null }; job: JobRow | null; select?: { checked: boolean; onChange: (on: boolean) => void } | undefined; removable?: boolean; actions: ReturnType<typeof useJobActions>; children?: ReactNode }) {
  const live = job?.status === 'QUEUED' || job?.status === 'PROCESSING';
  const facts = [
    job?.status === 'PROCESSING' && job.bytesDownloaded > 0 ? `${bytes(job.bytesDownloaded)}${job.sizeBytes ? ` of ${bytes(job.sizeBytes)}` : ''}` : item.sizeBytes !== null && bytes(item.sizeBytes),
    job?.bytesPerSecond && `${bytes(job.bytesPerSecond)}/s`, job?.finishedAt ? `Finished ${dateTime(job.finishedAt)}` : job?.startedAt && live ? `Started ${dateTime(job.startedAt)}` : null,
  ].filter(Boolean);
  return (
    <li className={cx('flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border bg-card p-3.5 transition-colors sm:flex-nowrap', select?.checked ? 'border-secondary/70' : 'border-line')}>
      {select && <input type="checkbox" checked={select.checked} onChange={(e) => select.onChange(e.target.checked)} aria-label={`Choose ${item.title}`} className="size-5 shrink-0 accent-primary" />}
      <span className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-raised">{item.thumbnailUrl ? <><img src={item.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />{item.platform && <span className="absolute bottom-1 right-1 grid size-5 place-items-center rounded-md bg-bg/85"><PlatformIcon code={item.platform.code} className="size-3.5" /></span>}</> : <PlatformIcon code={item.platform?.code} kind={item.kind} className="size-6" />}</span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate font-medium" title={item.title}>{item.title}</p>
        <p className="truncate text-sm text-muted" title={item.sourceUrl}>{item.sourceUrl.replace(/^https?:\/\/(www\.)?/, '')}</p>
        {(item.kind || facts.length > 0) && <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs tabular-nums text-muted">{item.kind && <span>{kindName[item.kind]}</span>}{facts.map((f, i) => <span key={i}>{f}</span>)}</p>}
        {job?.status === 'FAILED' && <p className="mt-1 text-sm text-danger">{job.errorMessage}</p>}
        {children}
        {job?.status === 'PROCESSING' && <div className="mt-2 flex items-center gap-3"><div className="flex-1"><Bar label={`${item.title} progress`} value={job.progress} live /></div><span className="w-9 text-right text-xs font-semibold tabular-nums">{job.progress}%</span></div>}
      </div>
      <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
        <span className="mr-auto sm:mr-0">{job ? <Badge s={jobState(job)} /> : 'status' in item && <Badge s={mediaState(item as Media)} />}</span>
        {live && <Button small variant="ghost" aria-label={`Cancel ${item.title}`} onClick={() => actions.act.mutate({ id: job.id, what: 'cancel' })}><X className="size-4" />Cancel</Button>}
        {(job?.status === 'FAILED' || job?.status === 'CANCELLED') && <Button small variant="quiet" aria-label={`Retry ${item.title}`} onClick={() => actions.act.mutate({ id: job.id, what: 'retry' })}><RotateCcw className="size-4" />Retry</Button>}
        {job?.fileId && <Button small variant="quiet" aria-label={`Save ${item.title}`} onClick={() => actions.save.mutate(job.fileId!)}><Download className="size-4" />Save</Button>}
        {removable && !live && job && <Button small variant="ghost" aria-label={`Remove ${item.title} from history`} onClick={() => actions.remove.mutate(job.id)}><Trash2 className="size-4" /></Button>}
      </div>
    </li>
  );
}
