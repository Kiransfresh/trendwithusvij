export const bytes = (n: number | null) => {
  if (n === null) return 'Size unknown';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return `${n.toFixed(i && n < 10 ? 1 : 0)} ${u[i]}`;
};
export const rupees = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
const opts = { timeZone: 'Asia/Kolkata' } as const;
export const dateTime = (s: string) => new Date(s).toLocaleString('en-IN', { ...opts, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const date = (s: string) => new Date(s).toLocaleDateString('en-IN', { ...opts, day: 'numeric', month: 'short', year: 'numeric' });
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const seconds = (n: number) => (n < 60 ? `${n.toFixed(n < 10 ? 1 : 0)} s` : `${Math.floor(n / 60)} min ${Math.round(n % 60)} s`);
