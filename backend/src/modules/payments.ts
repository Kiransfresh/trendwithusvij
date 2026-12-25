import type { Plan } from '../../generated/prisma/index.js';
import { config } from '../config.js';
import { hmacHex, safeEqual } from '../lib/crypto.js';
import { db } from '../lib/db.js';
import { badRequest, conflict, notFound, unavailable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getSettings } from '../lib/settings.js';
import { notify } from './notify.js';
import { changeTime } from './subscriptions.js';

export interface RzpPayment { id: string; order_id: string; amount: number; currency: string; status: string; method?: string; error_description?: string | null }
export interface RzpRefund { id: string; payment_id: string; amount: number; status: 'pending' | 'processed' | 'failed' }

function keys() {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: hook } = config;
  if (!id || !secret || !hook) throw unavailable('PAYMENTS_DISABLED', 'Payments are not available yet.');
  return { id, secret, hook };
}
async function rzp<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const k = keys();
  const r = await fetch(`${config.RAZORPAY_API_URL}/v1${path}`, {
    method, signal: AbortSignal.timeout(20_000), body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString('base64')}`, ...headers },
  }).catch(() => { throw unavailable('PAYMENT_PROVIDER_UNAVAILABLE', 'The payment service is not responding. Please try again.'); });
  const json = (await r.json().catch(() => ({}))) as T & { error?: { code?: string; description?: string } };
  if (!r.ok) {
    logger.error({ path, status: r.status, code: json.error?.code }, 'razorpay request failed');
    throw unavailable('PAYMENT_PROVIDER_ERROR', json.error?.description ?? 'The payment service rejected the request.');
  }
  return json;
}

/** Razorpay does not accept orders below one rupee. */
const MIN_PAISE = 100;
/** Prices an order on the server. Only paid orders use up a coupon, so closing the payment window costs nothing. */
export async function quote(userId: string, planCode: string, days: number, couponCode?: string) {
  const plan = await db.plan.findFirst({ where: { code: planCode, active: true, pricePaise: { gt: 0 } } });
  if (!plan) throw notFound('Plan');
  const max = (await getSettings())['subscriptions.maxDays'];
  if (days > max) throw badRequest('TOO_MANY_DAYS', `You can buy up to ${max} days at a time.`);
  const full = plan.pricePaise * days;
  const coupon = couponCode ? await usableCoupon(userId, plan, couponCode) : null;
  const amountPaise = coupon ? Math.max(MIN_PAISE, full - Math.floor((full * coupon.percentOff) / 100)) : full;
  return { plan, coupon, amountPaise, discountPaise: full - amountPaise };
}
async function usableCoupon(userId: string, plan: Plan, code: string) {
  const c = await db.coupon.findUnique({ where: { code: code.trim().toUpperCase() } }), now = new Date();
  if (!c?.active || (c.startsAt && c.startsAt > now) || (c.expiresAt && c.expiresAt <= now)) throw badRequest('COUPON_INVALID', 'This coupon code is not valid.');
  if (c.planCode && c.planCode !== plan.code) throw badRequest('COUPON_OTHER_PLAN', `This coupon cannot be used for ${plan.name}.`);
  const used = { couponId: c.id, status: { in: ['PAID' as const, 'REFUND_PENDING' as const] } };
  if (c.maxUses !== null && (await db.payment.count({ where: used })) >= c.maxUses) throw badRequest('COUPON_USED_UP', 'This coupon has been used up.');
  if ((await db.payment.count({ where: { ...used, userId } })) >= c.perUser) throw badRequest('COUPON_ALREADY_USED', 'You have already used this coupon.');
  return c;
}

export async function createOrder(userId: string, planCode: string, days: number, couponCode?: string) {
  const k = keys();
  const { plan, coupon, amountPaise, discountPaise } = await quote(userId, planCode, days, couponCode);
  const p = await db.payment.create({ data: { userId, planId: plan.id, days, amountPaise, discountPaise, couponId: coupon?.id } });
  const o = await rzp<{ id: string }>('POST', '/orders', { amount: amountPaise, currency: 'INR', receipt: p.id, notes: { plan: plan.code, days: String(days) } });
  await db.payment.update({ where: { id: p.id }, data: { razorpayOrderId: o.id } });
  return { paymentId: p.id, orderId: o.id, keyId: k.id, amountPaise, discountPaise, currency: 'INR', planName: plan.name, days };
}

/** Grants the purchased time once, however many times Razorpay or the browser reports the payment. */
export async function settle(p: RzpPayment) {
  const result = await db.$transaction(async (tx) => {
    const pay = await tx.payment.findUnique({ where: { razorpayOrderId: p.order_id }, include: { plan: true } });
    if (!pay) return null;
    if (p.amount !== pay.amountPaise || p.currency !== pay.currency) {
      logger.error({ paymentId: pay.id }, 'captured amount does not match the order');
      throw badRequest('AMOUNT_MISMATCH', 'The payment amount does not match the order.');
    }
    const won = await tx.payment.updateMany({
      where: { id: pay.id, status: { in: ['CREATED', 'FAILED'] } },
      data: { status: 'PAID', razorpayPaymentId: p.id, method: p.method, paidAt: new Date(), failureReason: null },
    });
    if (won.count) await tx.payment.update({ where: { id: pay.id }, data: { subscriptionId: await changeTime(tx, pay.userId, pay.plan, pay.days) } });
    return { pay, fresh: won.count === 1 };
  });
  if (result?.fresh) {
    const { pay } = result;
    await notify(pay.userId, 'PAYMENT', `${pay.plan.name} is active`, `We received ₹${pay.amountPaise / 100} for ${pay.days} day${pay.days > 1 ? 's' : ''}. Enjoy!`);
  }
  return result;
}

export async function verifyCheckout(userId: string, b: { orderId: string; paymentId: string; signature: string }) {
  if (!safeEqual(b.signature, hmacHex(keys().secret, `${b.orderId}|${b.paymentId}`))) throw badRequest('INVALID_SIGNATURE', 'The payment could not be verified.');
  const own = await db.payment.findFirst({ where: { razorpayOrderId: b.orderId, userId } });
  if (!own) throw notFound('Payment');
  if (own.status === 'PAID') return { status: 'PAID' as const };
  let p = await rzp<RzpPayment>('GET', `/payments/${encodeURIComponent(b.paymentId)}`);
  if (p.order_id !== b.orderId) throw badRequest('INVALID_SIGNATURE', 'The payment could not be verified.');
  if (p.status === 'authorized') p = await rzp<RzpPayment>('POST', `/payments/${encodeURIComponent(p.id)}/capture`, { amount: own.amountPaise, currency: own.currency });
  if (p.status !== 'captured') return { status: 'PENDING' as const }; // the webhook completes it
  await settle(p);
  return { status: 'PAID' as const };
}

export function webhookValid(raw: Buffer, signature: string) {
  return safeEqual(signature, hmacHex(keys().hook, raw));
}
export async function handleWebhook(e: { event: string; payload: { payment?: { entity: RzpPayment }; refund?: { entity: RzpRefund } } }) {
  const p = e.payload.payment?.entity, r = e.payload.refund?.entity;
  if ((e.event === 'payment.captured' || e.event === 'order.paid') && p?.order_id) await settle(p);
  else if (e.event === 'payment.failed' && p?.order_id)
    // Only an unpaid order can fail, so a late event never undoes a payment.
    await db.payment.updateMany({ where: { razorpayOrderId: p.order_id, status: 'CREATED' }, data: { status: 'FAILED', failureReason: p.error_description?.slice(0, 255) } });
  else if (e.event === 'refund.processed' && r) await completeRefund(r);
  else if (e.event === 'refund.failed' && r)
    await db.payment.updateMany({ where: { razorpayPaymentId: r.payment_id, status: 'REFUND_PENDING' }, data: { status: 'PAID', failureReason: 'Refund failed at Razorpay' } });
}

export async function completeRefund(r: RzpRefund) {
  const done = await db.$transaction(async (tx) => {
    const pay = await tx.payment.findUnique({ where: { razorpayPaymentId: r.payment_id }, include: { plan: true } });
    if (!pay) return null;
    if (r.amount < pay.amountPaise) { logger.warn({ paymentId: pay.id }, 'partial refund ignored; review it in Razorpay'); return null; }
    const won = await tx.payment.updateMany({ where: { id: pay.id, status: { in: ['PAID', 'REFUND_PENDING'] } }, data: { status: 'REFUNDED', razorpayRefundId: r.id, refundedAt: new Date() } });
    if (!won.count) return null;
    await changeTime(tx, pay.userId, pay.plan, -pay.days);
    return pay;
  });
  if (done) await notify(done.userId, 'REFUND', 'Refund processed', `₹${done.amountPaise / 100} is on its way to your original payment method.`);
}
export async function refundPayment(id: string, reason: string) {
  const pay = await db.payment.findUnique({ where: { id } });
  if (!pay?.razorpayPaymentId) throw notFound('Paid payment');
  const claim = await db.payment.updateMany({ where: { id, status: 'PAID' }, data: { status: 'REFUND_PENDING', refundReason: reason } });
  if (!claim.count) throw conflict('NOT_REFUNDABLE', 'Only a paid payment can be refunded.');
  try {
    const r = await rzp<RzpRefund>('POST', `/payments/${pay.razorpayPaymentId}/refund`, { amount: pay.amountPaise, notes: { reason } });
    await db.payment.update({ where: { id }, data: { razorpayRefundId: r.id } });
    if (r.status === 'processed') await completeRefund(r);
  } catch (e) {
    // Provider refused or the outcome is unknown. A later refund.processed webhook still completes it.
    await db.payment.updateMany({ where: { id, status: 'REFUND_PENDING', razorpayRefundId: null }, data: { status: 'PAID' } });
    throw e;
  }
}
