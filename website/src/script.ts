const loaded = new Map<string, Promise<void>>();
export function loadScript(src: string) {
  let p = loaded.get(src);
  if (!p) {
    p = new Promise((ok, no) => { const s = Object.assign(document.createElement('script'), { src, async: true, onload: () => ok(), onerror: () => { loaded.delete(src); s.remove(); no(new Error('Script failed to load')); } }); document.head.append(s); });
    loaded.set(src, p);
  }
  return p;
}
