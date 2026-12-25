import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { UnrecoverableError, type Job, type Queue } from 'bullmq';

interface Opts { jobId?: string; priority?: number; attempts?: number; backoff?: number | { type: string; delay: number } }
interface Item { id: string; name: string; data: unknown; opts: Opts; attemptsMade: number; progress: unknown; state: 'waiting' | 'active' | 'delayed'; seq: number; timer?: NodeJS.Timeout; updateProgress(p: unknown): Promise<void> }

/**
 * Stands in for BullMQ inside a single process on hosts without Redis. Work waiting here is lost on a
 * restart; downloads and imports are rows in MySQL, and the maintenance sweep queues them again.
 */
export class LocalQueue extends EventEmitter {
  private items = new Map<string, Item>();
  private paused = false;
  private closed = false;
  private seq = 0;
  private run?: (job: Job) => Promise<unknown>;
  private concurrency = 1;
  constructor(readonly name: string, private defaults: Opts = {}) { super(); }

  async add(name: string, data: unknown, opts: Opts = {}) {
    const id = opts.jobId ?? randomUUID();
    if (!this.items.has(id)) {
      const item: Item = { id, name, data, opts: { ...this.defaults, ...opts }, attemptsMade: 0, progress: 0, state: 'waiting', seq: this.seq++, updateProgress: async (p) => { item.progress = p; } };
      this.items.set(id, item);
      this.kick();
    }
    return { id };
  }
  async addBulk(jobs: { name: string; data: unknown; opts?: Opts }[]) { for (const j of jobs) await this.add(j.name, j.data, j.opts); }
  async getJob(id: string) { return this.items.get(id); }
  async remove(id: string) {
    const i = this.items.get(id);
    if (!i || i.state === 'active') return 0;
    clearTimeout(i.timer); this.items.delete(id);
    return 1;
  }
  async isPaused() { return this.paused; }
  async pause() { this.paused = true; }
  async resume() { this.paused = false; this.kick(); }
  async getJobCounts() {
    const n = { waiting: 0, prioritized: 0, active: 0, delayed: 0 };
    for (const i of this.items.values()) n[i.state]++;
    return n;
  }
  async close() { this.closed = true; for (const i of this.items.values()) clearTimeout(i.timer); }

  process(run: (job: Job) => Promise<unknown>, concurrency: number) { this.run = run; this.concurrency = concurrency; this.kick(); }
  setConcurrency(n: number) { this.concurrency = n; this.kick(); }
  /** Stops taking work and waits for what is running. */
  async drain() { await this.close(); while ([...this.items.values()].some((i) => i.state === 'active')) await new Promise((r) => setTimeout(r, 50)); }

  private kick() {
    while (this.run && !this.paused && !this.closed) {
      const all = [...this.items.values()];
      if (all.filter((i) => i.state === 'active').length >= this.concurrency) return;
      const next = all.filter((i) => i.state === 'waiting').sort((a, b) => (a.opts.priority ?? 0) - (b.opts.priority ?? 0) || a.seq - b.seq)[0];
      if (!next) return;
      next.state = 'active';
      void this.work(next);
    }
  }
  private async work(i: Item) {
    try {
      await this.run!(i as unknown as Job);
      this.items.delete(i.id);
      this.emit('completed', i);
    } catch (e) {
      i.attemptsMade++;
      if (e instanceof UnrecoverableError || i.attemptsMade >= (i.opts.attempts ?? 1)) { this.items.delete(i.id); this.emit('failed', i, e); }
      else {
        const b = i.opts.backoff ?? 0;
        i.state = 'delayed';
        i.timer = setTimeout(() => { i.state = 'waiting'; this.kick(); }, typeof b === 'number' ? b : b.delay * 2 ** (i.attemptsMade - 1));
      }
    }
    this.kick();
  }
}
export const asQueue = <T>(q: LocalQueue) => q as unknown as Queue<T>;
