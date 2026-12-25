import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cx } from './cx';

/** Slides behind the pressed button or current link of its parent, which must be positioned. */
export function Pill({ watch, className }: { watch: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const pill = ref.current!, box = pill.parentElement!;
    const place = () => {
      const on = box.querySelector('[aria-pressed=true],[aria-current=page]');
      const to = (on?.querySelector('[data-spot]') ?? on)?.getBoundingClientRect(), from = box.getBoundingClientRect();
      if (!to?.width) { pill.style.opacity = '0'; return; }
      // The first placement appears in position; only later moves slide.
      const first = pill.style.opacity !== '1';
      if (first) pill.style.transition = 'none';
      Object.assign(pill.style, { opacity: '1', width: `${to.width}px`, height: `${to.height}px`, translate: `${to.left - from.left - box.clientLeft + box.scrollLeft}px ${to.top - from.top - box.clientTop + box.scrollTop}px` });
      if (first) { void pill.offsetWidth; pill.style.transition = ''; }
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(box);
    return () => ro.disconnect();
  }, [watch]);
  return <span ref={ref} aria-hidden className={cx('pointer-events-none absolute left-0 top-0 opacity-0 transition-[translate,width,height] duration-300 ease-soft', className)} />;
}

const still = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Counts up to a number, and from the old number to the new one when it changes. */
export function Count({ value, format, step = 1 }: { value: number; format: (n: number) => string; step?: number }) {
  const [shown, set] = useState(() => (still() ? value : 0));
  const at = useRef(shown);
  useEffect(() => {
    const from = at.current;
    if (from === value || still()) { at.current = value; set(value); return; }
    const start = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, now - start) / 700);
      at.current = k === 1 ? value : Math.round((from + (value - from) * (1 - (1 - k) ** 3)) / step) * step;
      set(at.current);
      if (k < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [value, step]);
  return <span className="tabular-nums"><span aria-hidden>{format(shown)}</span><span className="sr-only">{format(value)}</span></span>;
}
