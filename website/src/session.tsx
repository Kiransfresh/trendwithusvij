import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, refresh, setToken, type Config, type Me } from './api';

interface Session { signedIn: boolean | null; accept: (token: string) => void; signOut: () => Promise<void>; dropped: () => void }
const Ctx = createContext<Session>(null!);
export const useSession = () => useContext(Ctx);
export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [signedIn, set] = useState<boolean | null>(null);
  const [down, setDown] = useState(false);
  const start = useCallback(() => { setDown(false); refresh().then(set).catch(() => setDown(true)); }, []);
  const dropped = useCallback(() => { setToken(null); set(false); qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'config' }); }, [qc]);
  useEffect(() => { start(); window.addEventListener('twu:signed-out', dropped); return () => window.removeEventListener('twu:signed-out', dropped); }, [start, dropped]);
  const accept = (t: string) => { setToken(t); set(true); };
  const signOut = async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); dropped(); };
  if (down) return <div className="grid min-h-dvh place-content-center gap-4 px-6 text-center"><h1 className="text-2xl font-bold">We can't reach the service</h1><p className="text-muted">Check your connection, then try again.</p><button type="button" onClick={start} className="mx-auto min-h-11 rounded-xl bg-raised px-5 font-semibold">Try again</button></div>;
  return <Ctx.Provider value={{ signedIn, accept, signOut, dropped }}>{children}</Ctx.Provider>;
}
export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api<Config>('/config'), staleTime: 60_000 });
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), enabled: useSession().signedIn === true });
