import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, refresh, setToken, type Admin } from './api';
import { Alert, Brand, Button, Card, errorText, Field, Loading } from './ui';

const Ctx = createContext<{ admin: Admin; can: (p: string) => boolean; signOut: () => void }>(null!);
export const useAdmin = () => useContext(Ctx);
export function Session({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [down, setDown] = useState(false);
  const [admin, set] = useState<Admin | null | undefined>(undefined);
  const out = useCallback(() => { setToken(null); set(null); qc.clear(); }, [qc]);
  useEffect(() => { refresh().then(async (ok) => set(ok ? await api<Admin>('/auth/me') : null)).catch(() => setDown(true)); window.addEventListener('twu:signed-out', out); return () => window.removeEventListener('twu:signed-out', out); }, [out]);
  const login = useMutation({ mutationFn: (b: object) => api<{ accessToken: string; admin: Admin }>('/auth/login', b), onSuccess: (r) => { setToken(r.accessToken); set(r.admin); } });
  if (down && !admin) return <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-6 px-5"><Brand large /><Card className="grid gap-4"><Alert>The service cannot be reached.</Alert><Button onClick={() => location.reload()}>Try again</Button></Card></main>;
  if (admin === undefined) return <Loading />;
  if (!admin) return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-6 px-5"><Brand large /><Card><h1 className="mb-5 text-xl font-semibold">Admin sign-in</h1><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); login.mutate(Object.fromEntries(new FormData(e.currentTarget))); }}>{login.error && <Alert>{errorText(login.error)}</Alert>}<Field label="Email" name="email" type="email" autoComplete="username" required /><Field label="Password" name="password" type="password" autoComplete="current-password" required /><Button type="submit" busy={login.isPending}>Sign in</Button></form></Card></main>
  );
  return <Ctx.Provider value={{ admin, can: (p) => admin.permissions.includes(p), signOut: () => { api('/auth/logout', {}).catch(() => {}).finally(out); } }}>{children}</Ctx.Provider>;
}
