import { Bell, Download, House, Images, ListPlus, Sparkles, UserRound } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Footer } from './Footer';
import { Pill } from './motion';
import { useMe } from './session';
import { Brand, cx } from './ui';

const all = [['/home', 'Home', House], ['/add', 'Add media', ListPlus], ['/downloads', 'Downloads', Download], ['/gallery', 'Gallery', Images], ['/premium', 'Premium', Sparkles], ['/profile', 'Profile', UserRound]] as const;
/** On phones Premium sits in the header, so that five items fit below. */
const small = all.filter(([to]) => to !== '/premium');
export function Layout() {
  const { data: me } = useMe();
  const { pathname } = useLocation();
  const unread = me?.unreadNotifications ?? 0;
  const bell = <Link to="/profile/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative grid size-11 place-items-center rounded-xl text-muted hover:bg-raised hover:text-text"><Bell className="size-5" />{unread > 0 && <span className="absolute right-2 top-2 size-2.5 rounded-full bg-accent ring-2 ring-bg" />}</Link>;
  return (
    <div className="lg:grid lg:grid-cols-[16rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2">Skip to content</a>
      <aside className="frost sticky top-3 m-3 mr-0 hidden h-[calc(100dvh-1.5rem)] flex-col rounded-3xl border border-line px-4 py-6 lg:flex">
        <Link to="/home" className="px-3"><Brand /></Link>
        <nav aria-label="Main" className="relative mt-8 grid gap-1"><Pill watch={pathname} className="rounded-xl bg-primary/20" />{all.map(([to, label, Icon]) => <NavLink key={to} to={to} className={({ isActive }) => cx('relative flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium transition', isActive ? 'text-text' : 'text-muted hover:bg-raised hover:text-text')}><Icon className="size-5" aria-hidden />{label}</NavLink>)}</nav>
        {me && <Link to="/premium" className="mt-auto rounded-2xl border border-line bg-raised p-4 text-sm hover:bg-line"><span className="text-muted">Your plan</span><strong className="block text-base">{me.usage.plan.name}</strong></Link>}
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between border-line px-4 py-2 max-lg:border-b max-lg:bg-bg/60 max-lg:backdrop-blur-xl max-lg:backdrop-saturate-150 lg:static lg:justify-end lg:px-8"><Link to="/home" className="lg:hidden"><Brand /></Link><div className="flex"><Link to="/premium" aria-label="Premium" className="grid size-11 place-items-center rounded-xl text-muted hover:bg-raised hover:text-text lg:hidden"><Sparkles className="size-5" /></Link>{bell}</div></header>
        <main id="main" className="mx-auto max-w-5xl px-4 pb-32 pt-5 lg:px-8 lg:pb-16 lg:pt-2"><div key={pathname} className="animate-rise"><Outlet /></div><Footer className="mt-16" /></main>
      </div>
      <nav aria-label="Main" className="frost fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 grid grid-cols-5 rounded-3xl border border-line lg:hidden"><Pill watch={pathname} className="rounded-full bg-primary" />{small.map(([to, label, Icon]) => <NavLink key={to} to={to} className={({ isActive }) => cx('relative grid min-h-16 place-content-center justify-items-center gap-1 text-xs font-medium', isActive ? 'text-text' : 'text-muted')}><span data-spot className="grid h-7 w-12 place-items-center"><Icon className="size-5" aria-hidden /></span>{label}</NavLink>)}</nav>
    </div>
  );
}
export const Title = ({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) => <div className="mb-6"><h1 className="text-2xl font-bold sm:text-3xl">{children}</h1>{sub && <p className="mt-1.5 max-w-2xl text-muted">{sub}</p>}</div>;
