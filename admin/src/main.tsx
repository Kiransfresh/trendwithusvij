import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Activity, Bell, ChartNoAxesColumn, CreditCard, Gauge, Layers, LifeBuoy, LogOut, Menu, Plug, ScrollText, Settings, ShieldCheck, Tags, Users } from 'lucide-react';
import { lazy, StrictMode, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { ApiError } from './api';
import './index.css';
import { Admins, Audit, Notify, Platforms, SettingsPage } from './pages/Config';
import { Downloads, Queues, Tickets } from './pages/Ops';
import { Payments, Plans, Subscriptions, UsersPage } from './pages/People';
import { Pill } from './motion';
import { Session, useAdmin } from './session';
import { Brand, Button, Card, cx, Loading, ToastProvider } from './ui';
import { words } from './kit';

const Dashboard = lazy(() => import('./pages/Charts').then((m) => ({ default: m.Dashboard })));
const Revenue = lazy(() => import('./pages/Charts').then((m) => ({ default: m.Revenue })));
const groups = [
  ['', [['', 'Dashboard', Gauge, 'dashboard.read', Dashboard], ['revenue', 'Revenue', ChartNoAxesColumn, 'payments.read', Revenue]]],
  ['Customers', [['users', 'Users', Users, 'users.read', UsersPage], ['subscriptions', 'Subscriptions', Layers, 'subscriptions.read', Subscriptions], ['payments', 'Payments and refunds', CreditCard, 'payments.read', Payments], ['support', 'Support', LifeBuoy, 'support.read', Tickets], ['notifications', 'Notifications', Bell, 'notifications.send', Notify]]],
  ['Operations', [['downloads', 'Downloads', Activity, 'jobs.read', Downloads], ['queues', 'Queues and workers', Layers, 'jobs.read', Queues]]],
  ['Configuration', [['plans', 'Plans and pricing', Tags, 'subscriptions.read', Plans], ['platforms', 'Platforms', Plug, 'settings.read', Platforms], ['settings', 'Settings', Settings, 'settings.read', SettingsPage], ['admins', 'Administrators', ShieldCheck, 'admins.manage', Admins], ['audit', 'Audit log', ScrollText, 'audit.read', Audit]]],
] as const;
function Shell() {
  const { admin, can, signOut } = useAdmin();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/60 px-4 backdrop-blur-xl backdrop-saturate-150 py-2 lg:hidden"><Brand /><Button variant="ghost" aria-expanded={open} aria-controls="nav" aria-label="Menu" onClick={() => setOpen(!open)}><Menu className="size-5" /></Button></header>
      <aside id="nav" className={cx('flex-col overflow-y-auto frost border-line px-3 py-5 lg:sticky lg:top-3 lg:m-3 lg:mr-0 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:rounded-3xl lg:border', open ? 'flex animate-rise border-b lg:animate-none' : 'hidden')}>
        <div className="hidden px-3 pb-4 lg:block"><Brand /></div>
        <nav aria-label="Admin" className="relative grid gap-0.5"><Pill watch={pathname} className="rounded-lg bg-primary/25" />{groups.map(([g, items]) => { const shown = items.filter((i) => can(i[3])); return !!shown.length && <div key={g} className="grid gap-0.5">{g && <p className="px-3 pb-1 pt-4 text-xs font-medium text-muted">{g}</p>}{shown.map(([to, label, Icon]) => <NavLink key={to} to={`/${to}`} end onClick={() => setOpen(false)} className={({ isActive }) => cx('relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition', isActive ? 'text-text' : 'text-muted hover:bg-raised hover:text-text')}><Icon className="size-4.5" aria-hidden />{label}</NavLink>)}</div>; })}</nav>
        <div className="mt-6 flex items-center gap-2 border-t border-line px-3 pt-4 lg:mt-auto"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{admin.name}</p><p className="truncate text-xs text-muted">{words(admin.role)}</p></div><Button small variant="ghost" aria-label="Sign out" onClick={signOut}><LogOut className="size-4" /></Button></div>
      </aside>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-8"><Suspense fallback={<Loading />}><div key={pathname} className="animate-rise"><Outlet /></div></Suspense></main>
    </div>
  );
}
function Need({ perm, children }: { perm: string; children: React.ReactNode }) { return useAdmin().can(perm) ? children : <Card>Your role does not include this page.</Card>; }
const client = new QueryClient({ defaultOptions: { queries: { retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500), staleTime: 5000 } } });
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><ToastProvider><Session><BrowserRouter basename="/admin"><Routes><Route element={<Shell />}>
    {groups.flatMap(([, items]) => items.map(([to, , , perm, Page]) => <Route key={to} path={to} element={<Need perm={perm}><Page /></Need>} />))}
    <Route path="*" element={<Navigate to="/" replace />} />
  </Route></Routes></BrowserRouter></Session></ToastProvider></QueryClientProvider></StrictMode>,
);
