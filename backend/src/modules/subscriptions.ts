import type { Plan } from '../../generated/prisma/index.js';
import { lockUser, type Tx } from '../lib/db.js';
import { DAY_MS } from '../lib/time.js';

/**
 * Prepaid time runs one plan after another, highest tier first. Buying a better plan therefore
 * pauses the remaining time of a lower one rather than wasting it. Call inside a transaction.
 */
export async function changeTime(tx: Tx, userId: string, plan: Plan, days: number) {
  await lockUser(tx, userId);
  const now = new Date();
  const subs = await tx.subscription.findMany({ where: { userId, status: 'ACTIVE', expiresAt: { gt: now } }, include: { plan: true } });
  const slots = subs.map((s) => ({
    id: s.id, plan: s.plan, startsAt: s.startsAt, cancelledAt: s.cancelledAt, reminderSentAt: s.reminderSentAt,
    left: s.expiresAt.getTime() - Math.max(s.startsAt.getTime(), now.getTime()),
  }));
  let target = slots.find((s) => s.plan.id === plan.id);
  if (target) {
    target.left += days * DAY_MS;
    if (days > 0) { target.cancelledAt = null; target.reminderSentAt = null; }
  } else if (days > 0) {
    const s = await tx.subscription.create({ data: { userId, planId: plan.id, startsAt: now, expiresAt: now } });
    target = { id: s.id, plan, startsAt: now, cancelledAt: null, reminderSentAt: null, left: days * DAY_MS };
    slots.push(target);
  }
  let cursor = now.getTime();
  for (const s of slots.sort((a, b) => b.plan.tier - a.plan.tier)) {
    if (s.left <= 0) {
      await tx.subscription.update({ where: { id: s.id }, data: { status: 'REFUNDED', expiresAt: now } });
      continue;
    }
    const startsAt = cursor === now.getTime() && s.startsAt <= now ? s.startsAt : new Date(cursor);
    cursor += s.left;
    await tx.subscription.update({ where: { id: s.id }, data: { startsAt, expiresAt: new Date(cursor), cancelledAt: s.cancelledAt, reminderSentAt: s.reminderSentAt } });
  }
  return target?.id ?? null;
}
