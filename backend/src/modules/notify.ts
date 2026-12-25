import { db } from '../lib/db.js';
import { notifications } from '../queue/queues.js';

export async function notify(userId: string, type: string, title: string, body: string) {
  await db.notification.create({ data: { userId, type, title, body } });
  await notifications.add('push', { type: 'push', userId, title, body });
}
