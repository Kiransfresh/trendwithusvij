import { z } from 'zod';
import { db } from './db.js';

const def = <T extends z.ZodType>(schema: T, value: z.output<T>, label: string, group: string, isPublic = false) =>
  ({ schema, value, label, group, isPublic });

/** Every setting an administrator may change at runtime. Unknown keys are rejected. */
export const SETTINGS = {
  'maintenance.enabled': def(z.boolean(), false, 'Maintenance mode', 'Maintenance', true),
  'maintenance.message': def(z.string().max(300), 'We are making improvements and will be back shortly.', 'Message shown to customers', 'Maintenance', true),
  'registration.enabled': def(z.boolean(), true, 'Allow new registrations', 'Accounts', true),
  'support.email': def(z.union([z.email(), z.literal('')]), '', 'Support email address', 'Support', true),
  'support.phone': def(z.string().max(30), '', 'Support phone number', 'Support', true),
  'limits.maxBulkUrls': def(z.number().int().min(1).max(1000), 100, 'Links allowed in one bulk import', 'Usage limits', true),
  'limits.maxFileSizeMb': def(z.number().int().min(1).max(10240), 500, 'Largest file, in MB', 'Usage limits', true),
  'limits.maxActiveJobs': def(z.number().int().min(1).max(1000), 100, 'Unfinished downloads allowed per customer', 'Usage limits'),
  'downloads.concurrency': def(z.number().int().min(0).max(50), 0, 'Downloads run at the same time (0 uses the server setting)', 'Downloads'),
  'downloads.timeoutMinutes': def(z.number().int().min(1).max(720), 60, 'Minutes before a download is stopped', 'Downloads'),
  'notifications.batches': def(z.boolean(), true, 'Tell customers when a bulk download has finished', 'Downloads'),
  'media.retentionDays': def(z.number().int().min(1).max(3650), 30, 'Days files are kept before deletion', 'Usage limits', true),
  'subscriptions.maxDays': def(z.number().int().min(1).max(365), 30, 'Most days sold in one payment', 'Subscriptions', true),
  'subscriptions.renewalReminders': def(z.boolean(), true, 'Send renewal reminders', 'Subscriptions'),
  'ads.enabled': def(z.boolean(), false, 'Show advertisements on the Free plan', 'Advertisements'),
  'ads.title': def(z.string().max(80), '', 'Advertisement title', 'Advertisements'),
  'ads.body': def(z.string().max(200), '', 'Advertisement text', 'Advertisements'),
  'ads.linkUrl': def(z.union([z.url({ protocol: /^https$/ }), z.literal('')]), '', 'Advertisement link', 'Advertisements'),
  'ads.imageUrl': def(z.union([z.url({ protocol: /^https$/ }), z.literal('')]), '', 'Advertisement image', 'Advertisements'),
} as const;
export type SettingKey = keyof typeof SETTINGS;
export type Settings = { [K in SettingKey]: z.output<(typeof SETTINGS)[K]['schema']> };

let cache: { at: number; value: Settings } | undefined;
export const clearSettingsCache = () => { cache = undefined; };

export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < 5000) return cache.value;
  const rows = new Map((await db.systemSetting.findMany()).map((r) => [r.key, r.value]));
  const value = Object.fromEntries(
    Object.entries(SETTINGS).map(([k, d]) => {
      const p = rows.has(k) ? d.schema.safeParse(rows.get(k)) : undefined;
      return [k, p?.success ? p.data : d.value];
    }),
  ) as Settings;
  cache = { at: Date.now(), value };
  return value;
}
