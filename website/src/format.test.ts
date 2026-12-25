import { expect, it } from 'vitest';
import { bytes, dateTime, rupees } from './format';
it('formats sizes, money and India time', () => {
  expect([bytes(null), bytes(512), bytes(1536), bytes(200_028)]).toEqual(['Size unknown', '512 B', '1.5 KB', '195 KB']);
  expect([rupees(500), rupees(1050)]).toEqual(['₹5', '₹10.50']);
  expect(dateTime('2026-12-23T18:30:00Z')).toMatch(/24 Dec.*12:00/);
});
