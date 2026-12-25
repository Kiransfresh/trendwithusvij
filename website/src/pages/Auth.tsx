import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../api';
import { loadScript } from '../script';
import { useConfig, useSession } from '../session';
import { Alert, Brand, Button, errorText, Field } from '../ui';

function Shell({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between bg-linear-to-br from-primary via-[#5a12a8] to-bg p-12 lg:flex"><Link to="/"><Brand large /></Link><p className="max-w-md text-5xl font-extrabold leading-tight">Your media.<br />Your way.</p><p className="text-sm text-white/80">By KVKM SOLUTIONS</p></aside>
      <main className="mx-auto grid w-full max-w-md content-center gap-6 px-5 py-10"><Link to="/" className="lg:hidden"><Brand /></Link><div><h1 className="text-3xl font-bold">{title}</h1>{sub && <p className="mt-1.5 text-muted">{sub}</p>}</div>{children}</main>
    </div>
  );
}
interface Tokens { accessToken: string }
declare global { interface Window { google?: { accounts: { id: { initialize: (o: object) => void; renderButton: (el: HTMLElement, o: object) => void } } } } }
function Google() {
  const { data } = useConfig();
  const { accept } = useSession();
  const el = useRef<HTMLDivElement>(null);
  const m = useMutation({ mutationFn: (idToken: string) => api<Tokens>('/auth/google', { body: { idToken } }), onSuccess: (r) => accept(r.accessToken) });
  const id = data?.features.googleClientId;
  const go = m.mutate;
  useEffect(() => {
    if (!id) return;
    loadScript('https://accounts.google.com/gsi/client').then(() => {
      window.google!.accounts.id.initialize({ client_id: id, callback: (r: { credential: string }) => go(r.credential) });
      if (el.current) window.google!.accounts.id.renderButton(el.current, { theme: 'filled_black', size: 'large', shape: 'pill', width: 320, text: 'continue_with' });
    }).catch(() => {});
  }, [id, go]);
  if (!id) return null;
  return <><div className="flex items-center gap-3 text-sm text-muted"><hr className="flex-1 border-line" />or<hr className="flex-1 border-line" /></div><div ref={el} className="grid min-h-11 justify-center [color-scheme:light]" />{m.error && <Alert>{errorText(m.error)}</Alert>}</>;
}
const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };

export function Login() {
  const { accept } = useSession();
  const { data } = useConfig();
  const m = useMutation({ mutationFn: (body: object) => api<Tokens>('/auth/login', { body }), onSuccess: (r) => accept(r.accessToken) });
  return (
    <Shell title="Welcome back" sub="Sign in to continue.">
      <form className="grid gap-4" onSubmit={(e) => m.mutate(values(e))}>
        {m.error && <Alert>{errorText(m.error)}</Alert>}
        <Field label="Email" name="email" type="email" autoComplete="email" required /><Field label="Password" name="password" type="password" autoComplete="current-password" required />
        {data?.features.passwordReset && <Link to="/forgot-password" className="justify-self-end text-sm font-medium text-muted underline hover:text-text">Forgot your password?</Link>}
        <Button type="submit" busy={m.isPending}>Sign in</Button>
      </form><Google />
      <p className="text-center text-muted">New here? <Link to="/register" className="font-semibold text-text underline">Create an account</Link></p>
    </Shell>
  );
}
export function Register() {
  const { accept } = useSession();
  const { data } = useConfig();
  const m = useMutation({ mutationFn: (body: object) => api<Tokens>('/auth/register', { body }), onSuccess: (r) => accept(r.accessToken) });
  if (data?.settings['registration.enabled'] === false) return <Shell title="Registrations are closed" sub="We are not taking new accounts at the moment."><Link to="/login" className="font-semibold underline">Sign in instead</Link></Shell>;
  return (
    <Shell title="Create your account" sub="Your first 20 authorized video downloads are free.">
      <form className="grid gap-4" onSubmit={(e) => m.mutate(values(e))}>
        {m.error && <Alert>{errorText(m.error)}</Alert>}
        <Field label="Name" name="name" autoComplete="name" required maxLength={120} /><Field label="Email" name="email" type="email" autoComplete="email" required /><Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
        <p className="text-sm text-muted">By creating an account you accept the <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy-policy" className="underline">Privacy Policy</Link>.</p>
        <Button type="submit" busy={m.isPending}>Create account</Button>
      </form><Google />
      <p className="text-center text-muted">Already registered? <Link to="/login" className="font-semibold text-text underline">Sign in</Link></p>
    </Shell>
  );
}
export function ForgotPassword() {
  const m = useMutation({ mutationFn: (body: object) => api<{ message: string }>('/auth/forgot-password', { body }) });
  return <Shell title="Reset your password" sub="We'll email you a link."><form className="grid gap-4" onSubmit={(e) => m.mutate(values(e))}>{m.error && <Alert>{errorText(m.error)}</Alert>}{m.data && <Alert tone="info">{m.data.message}</Alert>}<Field label="Email" name="email" type="email" autoComplete="email" required /><Button type="submit" busy={m.isPending}>Send link</Button></form><Link to="/login" className="text-center text-muted underline">Back to sign in</Link></Shell>;
}
export function ResetPassword() {
  // The token travels after "#", so it never reaches server logs.
  const [token] = useState(() => location.hash.slice(1));
  useEffect(() => { history.replaceState(null, '', location.pathname); }, []);
  const m = useMutation({ mutationFn: (b: Record<string, string>) => api<{ message: string }>('/auth/reset-password', { body: { token, password: b.password } }) });
  return <Shell title="Choose a new password">{m.data ? <><Alert tone="info">{m.data.message}</Alert><Link to="/login" className="font-semibold underline">Sign in</Link></> : !token ? <Alert>This link is incomplete. Please open it again from your email.</Alert> : <form className="grid gap-4" onSubmit={(e) => m.mutate(values(e))}>{m.error && <Alert>{errorText(m.error)}</Alert>}<Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." /><Button type="submit" busy={m.isPending}>Save password</Button></form>}</Shell>;
}
