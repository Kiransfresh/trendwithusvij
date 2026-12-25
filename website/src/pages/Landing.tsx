import { useQuery } from '@tanstack/react-query';
import { Check, FileUp, Images, Layers, ListChecks, Smartphone, UploadCloud } from 'lucide-react';
import { Link } from 'react-router';
import { api, type PlatformInfo } from '../api';
import { Footer } from '../Footer';
import { rupees } from '../format';
import { PlatformIcon } from '../platforms';
import { Badge, type State } from '../queue';
import { useConfig } from '../session';
import { Brand, buttonClass, cx } from '../ui';
import { planPoints } from './Premium';

const sample: [string, string, State][] = [['DIRECT', 'example.com/launch-film.mp4', 'READY'], ['GOOGLE_DRIVE', 'drive.google.com/file/d/…/view', 'READY'], ['INSTAGRAM', 'instagram.com/reel/… (your own account)', 'READY'], ['DROPBOX', 'dropbox.com/scl/fi/…/podcast.mp3', 'READY'], ['YOUTUBE', "youtube.com/watch?v=… (someone else's)", 'PREVIEW'], ['LINKEDIN', 'linkedin.com/posts/…', 'PREVIEW']];
const steps = [['Paste or drop', 'Put links from any mix of sources in one box, or drop a TXT or CSV list.'], ['See what is possible', 'Every link is recognised, checked for a real file and compared with what its source permits. Duplicates are removed.'], ['Choose and start', 'Pick the ready items and start them together. Cancel the rest or retry what failed at any time.'], ['Find it in your gallery', 'Videos, music and images arrive in your private gallery, ready to save to any device.']] as const;
const features = [[ListChecks, 'Checks before it downloads', 'Type, size and permission are read from the source first, so your allowance is never spent on a page that is not a file.'], [Layers, 'Real progress', 'Progress and speed come from bytes that have really arrived, for each file and for the whole list.'], [FileUp, 'Your own exports', 'Add originals from YouTube Studio or a platform archive next to your downloads.'], [Images, 'One private gallery', 'Browse videos, music and images together. Search, sorting and favourites come with Daily Unlimited.'], [Smartphone, 'Web and Android', 'Start a list on the computer and save the files on your phone.']] as const;
const faq = [
  ['Which links can be downloaded?', 'Direct links to video, music and image files, files shared from Google Drive and Dropbox with a public link, public cloud storage links, Wikimedia Commons, and media from your own connected Facebook Pages and Instagram professional accounts. The files may come from any creator who shares them this way.'],
  ["Can I download someone else's YouTube, Facebook, Instagram, LinkedIn or X post?", 'You can add the public link and watch it here in the official player, without connecting an account. Saving the file is not possible: those platforms do not permit it, and we do not work around their rules on any plan. Ask the owner for the original file, or use the official export if the post is yours.'],
  ['What counts towards my limit?', 'Only files that finish successfully. Failed, cancelled, duplicate, unsupported and restricted links never count.'],
  ['Do plans renew by themselves?', 'No. You buy one day or several, and the plan simply ends. Daily limits reset at midnight, India time.'],
  ['How are my files kept?', 'They are private to your account and open only through links that expire within minutes. Each file shows the date until which it is kept, and you can delete it sooner.'],
] as const;
const permits = (p: PlatformInfo) => (p.files ? 'Files shared with a public link' : p.ownAccount ? 'Preview of public posts. Files from your own connected account.' : p.player ? 'Preview of public posts. Use its official export for your own files.' : p.details ? 'Title and preview only. Use its official export for your own videos.' : p.nextStep ? 'Recognised, not downloaded. Use its official export.' : 'Recognised, not downloaded. The service does not permit it.');
const H = ({ id, children, sub }: { id: string; children: string; sub?: string }) => <div className="max-w-2xl"><h2 id={id} className="text-3xl font-bold sm:text-4xl">{children}</h2>{sub && <p className="mt-3 text-lg text-muted">{sub}</p>}</div>;

export function Landing() {
  const { data } = useConfig();
  const platforms = useQuery({ queryKey: ['config', 'platforms'], queryFn: () => api<{ items: PlatformInfo[] }>('/media/platforms'), staleTime: 60_000 });
  const order = (p: PlatformInfo) => (p.files ? 0 : p.ownAccount ? 1 : p.details ? 2 : 3);
  const list = platforms.data?.items.filter((p) => p.recognised).sort((a, b) => order(a) - order(b));
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <header className="flex items-center justify-between gap-4 py-5"><Brand /><nav aria-label="Page" className="hidden gap-6 text-sm font-medium text-muted md:flex"><a href="#how" className="hover:text-text">How it works</a><a href="#platforms" className="hover:text-text">Platforms</a><a href="#plans" className="hover:text-text">Plans</a><a href="#faq" className="hover:text-text">Questions</a></nav><Link to="/login" className={buttonClass('quiet', true)}>Sign in</Link></header>
      <main>
        <section className="grid items-center gap-12 py-12 sm:py-20 lg:grid-cols-[1.05fr_1fr]">
          <div className="stagger"><h1 className="text-5xl font-extrabold leading-[1.05] sm:text-7xl">YOUR MEDIA.<br /><span className="text-secondary">YOUR WAY.</span></h1>
            <p className="mt-6 max-w-xl text-lg text-muted">Manage your media links, organize downloads and process multiple authorized files from one powerful platform.</p>
            <div className="mt-8 flex flex-wrap gap-3"><Link to="/register" className={buttonClass()}>Start Free</Link><a href="#plans" className={buttonClass('quiet')}>Explore Plans</a></div></div>
          <figure className="rounded-3xl border border-line bg-card p-3 shadow-[0_24px_80px_-24px_rgb(148_30_255/0.55)] sm:p-4"><div className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-line px-4 py-4 text-sm text-muted"><UploadCloud className="size-6 text-secondary" aria-hidden />Links, TXT or CSV, all in one box</div>
            <ul className="stagger mt-3 grid gap-2">{sample.map(([code, url, s]) => <li key={url} className="flex items-center gap-3 rounded-xl bg-bg/45 px-3 py-2.5"><PlatformIcon code={code} className="size-5 shrink-0" /><span className="min-w-0 flex-1 truncate text-sm">{url}</span><Badge s={s} /></li>)}</ul><figcaption className="px-1 pt-3 text-xs text-muted">Example of a mixed list after checking</figcaption></figure>
        </section>
        <section aria-labelledby="platforms" className="py-14"><H id="platforms" sub="What each source permits, and what you get here.">Supported platforms</H>
          <ul className="mt-8 grid overflow-hidden rounded-2xl border border-line bg-card sm:grid-cols-2 lg:grid-cols-3">{[...(list ? [{ code: 'DIRECT', name: 'Direct links', files: true } as PlatformInfo, ...list] : [])].map((p) => <li key={p.code} className="flex gap-4 p-5 shadow-[0_0_0_0.5px_var(--color-line)]"><PlatformIcon code={p.code} className="mt-0.5 size-7 shrink-0" /><div><h3 className="font-semibold">{p.name}</h3><p className={cx('mt-0.5 text-sm', p.files || p.ownAccount ? 'text-text' : 'text-muted')}>{p.code === 'DIRECT' ? 'MP4, WebM, MP3, M4A, JPG, PNG and more' : permits(p)}</p></div></li>)}</ul></section>
        <section aria-labelledby="how" className="py-14"><H id="how">How bulk processing works</H><ol className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">{steps.map(([t, d], i) => <li key={t} className="border-t-2 border-secondary pt-4"><h3 className="text-lg font-semibold">{i + 1}. {t}</h3><p className="mt-1.5 text-muted">{d}</p></li>)}</ol></section>
        <section aria-labelledby="features" className="py-14"><H id="features">Made for long lists</H><ul className="mt-8 grid gap-4 md:grid-cols-6">{features.map(([Icon, t, d], i) => <li key={t} className={cx('rounded-2xl bg-card p-6', i < 2 ? 'md:col-span-3' : 'md:col-span-2')}><Icon className="size-6 text-secondary" aria-hidden /><h3 className="mt-4 font-semibold">{t}</h3><p className="mt-1.5 text-muted">{d}</p></li>)}</ul></section>
        <section aria-labelledby="plans" className="py-14"><H id="plans" sub="Pay only for the days you need. Nothing renews by itself.">Plans by the day</H>
          <div className="stagger mt-8 grid gap-4 md:grid-cols-3">{data?.plans.map((p) => <div key={p.id} className={cx('flex flex-col rounded-2xl border bg-card p-6', p.tier === 2 ? 'border-secondary' : 'border-line')}><h3 className="font-semibold">{p.name}</h3><p className="mt-3 text-4xl font-extrabold">{rupees(p.pricePaise)}{p.pricePaise > 0 && <span className="text-base font-medium text-muted"> a day</span>}</p><ul className="mb-6 mt-5 grid gap-2.5 text-sm">{planPoints(p).map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{x}</li>)}</ul><Link to="/register" className={cx(buttonClass(p.tier === 2 ? 'primary' : 'quiet'), 'mt-auto')}>{p.pricePaise ? `Get ${p.name}` : 'Start Free'}</Link></div>)}</div></section>
        <section aria-labelledby="security" className="grid gap-8 py-14 lg:grid-cols-2"><H id="security" sub="Your files and accounts stay yours.">Security and privacy</H><ul className="grid gap-4 text-muted"><li><strong className="block text-text">Private files</strong>Only you can open them, through links that expire within minutes.</li><li><strong className="block text-text">No platform passwords</strong>You connect Facebook and Instagram on Facebook's own page, and can disconnect at any time.</li><li><strong className="block text-text">Secure payments</strong>Razorpay handles your card or UPI details. We never see them.</li><li><strong className="block text-text">Your data, your decision</strong>Download or delete everything from your profile.</li></ul></section>
        <section aria-labelledby="faq" className="py-14"><H id="faq">Questions</H><div className="mt-6 divide-y divide-line border-y border-line">{faq.map(([q, a]) => <details key={q} className="group py-1"><summary className="flex min-h-14 list-none items-center justify-between gap-4 font-semibold marker:hidden">{q}<span aria-hidden className="text-2xl font-normal text-secondary transition-transform group-open:rotate-45">+</span></summary><p className="max-w-3xl pb-5 text-muted">{a}</p></details>)}</div></section>
        <section className="mb-16 grid justify-items-start gap-5 rounded-3xl bg-linear-to-r from-primary to-secondary p-8 sm:p-12"><h2 className="text-3xl font-bold sm:text-4xl">Bring your first list</h2><Link to="/register" className="inline-flex min-h-11 items-center rounded-xl bg-white px-6 font-semibold text-bg transition hover:bg-white/90 active:scale-[0.97]">Start Free</Link></section>
      </main>
      <Footer />
    </div>
  );
}
