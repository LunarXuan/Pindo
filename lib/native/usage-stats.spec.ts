import { describe, expect, it } from 'vitest';
import {
  formatUtc8DateKey,
  getOrCreateAnonDeviceId,
  markVisitReported,
  parseUsageStatsPayload,
  shouldReportVisitToday,
  type StorageLike,
} from './usage-stats';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('usage-stats helpers', () => {
  it('generates and persists a valid anonymous device ID across reads', () => {
    const storage = createMemoryStorage();
    const id1 = getOrCreateAnonDeviceId(storage);
    const id2 = getOrCreateAnonDeviceId(storage);
    expect(id1).toBe(id2);
    expect(/^[a-zA-Z0-9_-]{8,64}$/.test(id1)).toBe(true);
  });

  it('throttles daily visit reporting per UTC+8 calendar day', () => {
    const storage = createMemoryStorage();
    const day1 = formatUtc8DateKey(new Date('2026-12-16T16:30:00Z')); // 2026-12-17 00:30 CST
    expect(day1).toBe('2026-12-17');
    expect(shouldReportVisitToday(storage, day1)).toBe(true);

    markVisitReported(storage, day1);
    expect(shouldReportVisitToday(storage, day1)).toBe(false);
    expect(shouldReportVisitToday(storage, '2026-12-18')).toBe(true);
  });

  it('parses valid ESA stats payloads and ignores not-ready / malformed payloads', () => {
    expect(
      parseUsageStatsPayload({
        ok: true,
        totalUsers: 128,
        webUsers: 80,
        androidUsers: 48,
        totalExports: 512,
        todayVisits: 19,
        updatedAt: '2026-12-17T00:10:00Z',
      }),
    ).toEqual({
      ok: true,
      totalUsers: 128,
      webUsers: 80,
      androidUsers: 48,
      totalExports: 512,
      todayVisits: 19,
      updatedAt: '2026-12-17T00:10:00Z',
    });

    expect(parseUsageStatsPayload({ ok: false, ready: false, totalUsers: 0 })).toBeNull();
    expect(parseUsageStatsPayload(null)).toBeNull();
  });
});
