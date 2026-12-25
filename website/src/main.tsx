import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { ApiError } from './api';
import './index.css';
import { Layout } from './Layout';
import { ForgotPassword, Login, Register, ResetPassword } from './pages/Auth';
import { Downloads } from './pages/Downloads';
import { Gallery } from './pages/Gallery';
import { Home } from './pages/Home';
import { Add, BatchPage } from './pages/Import';
import { Landing } from './pages/Landing';
import { About, Contact, Cookies, Copyright, DeleteAccount, Delivery, Privacy, Refunds, Terms } from './pages/Legal';
import { Premium } from './pages/Premium';
import { ConnectCallback, Data, Notifications, Profile, Settings, Support } from './pages/Profile';
import { SessionProvider, useSession } from './session';
import { Loading, ToastProvider } from './ui';

const client = new QueryClient({ defaultOptions: { queries: { retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500), staleTime: 5000 } } });
function Guard({ want }: { want: boolean }) {
  const { signedIn } = useSession();
  const loc = useLocation();
  if (signedIn === null) return <Loading />;
  if (signedIn === want) return <Outlet />;
  return want ? <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} /> : <Navigate to={(loc.state as { from?: string } | null)?.from ?? '/home'} replace />;
}
function Maintenance() {
  const [msg, set] = useState<string | null>(null);
  useEffect(() => { const f = (e: Event) => set((e as CustomEvent<string>).detail); window.addEventListener('twu:maintenance', f); return () => window.removeEventListener('twu:maintenance', f); }, []);
  if (!msg) return null;
  return <div role="alert" className="fixed inset-0 z-50 grid place-content-center gap-4 bg-bg px-6 text-center"><h1 className="text-3xl font-bold">Back shortly</h1><p className="max-w-md text-muted">{msg}</p><button type="button" onClick={() => location.reload()} className="mx-auto min-h-11 rounded-xl bg-raised px-5 font-semibold">Check again</button></div>;
}
function ScrollTop() { const { pathname } = useLocation(); useEffect(() => { window.scrollTo(0, 0); }, [pathname]); return null; }

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><ToastProvider><SessionProvider><BrowserRouter>
    <ScrollTop /><Maintenance />
    <Routes>
      <Route path="/privacy-policy" element={<Privacy />} /><Route path="/terms" element={<Terms />} /><Route path="/about" element={<About />} /><Route path="/contact" element={<Contact />} /><Route path="/refund-policy" element={<Refunds />} /><Route path="/delivery-policy" element={<Delivery />} />
      <Route path="/copyright" element={<Copyright />} /><Route path="/cookies" element={<Cookies />} /><Route path="/delete-account" element={<DeleteAccount />} /><Route path="/reset-password" element={<ResetPassword />} />
      <Route element={<Guard want={false} />}><Route index element={<Landing />} /><Route path="login" element={<Login />} /><Route path="register" element={<Register />} /><Route path="forgot-password" element={<ForgotPassword />} /></Route>
      <Route element={<Guard want />}><Route element={<Layout />}>
        <Route path="home" element={<Home />} /><Route path="add" element={<Add />} /><Route path="imports/:id" element={<BatchPage />} /><Route path="downloads" element={<Downloads />} /><Route path="gallery" element={<Gallery />} /><Route path="premium" element={<Premium />} />
        <Route path="profile" element={<Profile />} /><Route path="profile/notifications" element={<Notifications />} /><Route path="profile/settings" element={<Settings />} /><Route path="profile/support" element={<Support />} /><Route path="profile/privacy" element={<Data />} /><Route path="connect/callback" element={<ConnectCallback />} />
      </Route></Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter></SessionProvider></ToastProvider></QueryClientProvider></StrictMode>,
);
