export const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000; // Asia/Kolkata is UTC+05:30 all year, with no DST.

/** Calendar date in Asia/Kolkata as YYYY-MM-DD. */
export const istDate = (d = new Date()) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** The next midnight in Asia/Kolkata, when daily usage resets. */
export const nextIstMidnight = (d = new Date()) =>
  new Date(Date.parse(`${istDate(d)}T00:00:00.000Z`) - IST_OFFSET_MS + DAY_MS);

export const istDayStart = (date: string) => new Date(Date.parse(`${date}T00:00:00.000Z`) - IST_OFFSET_MS);
