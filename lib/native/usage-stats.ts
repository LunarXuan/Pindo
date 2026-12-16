'use client';

import { Capacitor } from '@capacitor/core';

export const STATS_API_URL = 'https://pindo.wiki/api/stats';
export const STATS_HIT_URL = 'https://pindo.wiki/api/stats/hit';

const DEVICE_ID_STORAGE_KEY = 'pindo_anon_device_id';
const LAST_VISIT_DAY_KEY = 'pindo_last_visit_reported_day';

export interface UsageStatsSummary {
  ok: boolean;
  totalUsers: number;
  webUsers: number;
  androidUsers: number;
  totalExports: number;
  todayVisits: number;
  updatedAt?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function formatUtc8DateKey(date = new Date()): string {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function generateRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  const partA = Math.random().toString(36).slice(2, 12);
  const partB = Date.now().toString(36);
  return `pd_${partB}_${partA}`;
}

export function getOrCreateAnonDeviceId(storage: StorageLike): string {
  try {
    const existing = storage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = generateRandomId();
    storage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateRandomId();
  }
}

export function shouldReportVisitToday(storage: StorageLike, todayKey: string): boolean {
  try {
    return storage.getItem(LAST_VISIT_DAY_KEY) !== todayKey;
  } catch {
    return false;
  }
}

export function markVisitReported(storage: StorageLike, todayKey: string): void {
  try {
    storage.setItem(LAST_VISIT_DAY_KEY, todayKey);
  } catch {
    // ignore storage errors
  }
}

export function detectReportPlatform(): 'web' | 'android' | null {
  if (typeof window === 'undefined') return null;
  if (Capacitor.isNativePlatform()) return 'android';
  const host = window.location.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.endsWith('.local')) {
    return null;
  }
  return 'web';
}

export function parseUsageStatsPayload(raw: unknown): UsageStatsSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.ok !== true) return null;

  const toNonNegInt = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };

  return {
    ok: true,
    totalUsers: toNonNegInt(obj.totalUsers),
    webUsers: toNonNegInt(obj.webUsers),
    androidUsers: toNonNegInt(obj.androidUsers),
    totalExports: toNonNegInt(obj.totalExports),
    todayVisits: toNonNegInt(obj.todayVisits),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}

async function postHit(
  platform: 'web' | 'android',
  event: 'visit' | 'export',
): Promise<UsageStatsSummary | null> {
  if (typeof window === 'undefined') return null;
  const deviceId = getOrCreateAnonDeviceId(window.localStorage);
  try {
    const res = await fetch(STATS_HIT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, platform, event }),
      keepalive: true,
    });
    if (!res.ok) return null;
    const raw = await res.json();
    return parseUsageStatsPayload(raw);
  } catch {
    return null;
  }
}

export async function fetchUsageStats(): Promise<UsageStatsSummary | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(STATS_API_URL, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const raw = await res.json();
    return parseUsageStatsPayload(raw);
  } catch {
    return null;
  }
}

/**
 * Silently reports an anonymous daily visit (at most once per device per day) and returns
 * the latest public usage summary when available. Skips localhost web dev sessions.
 */
export async function syncAnonymousUsageStats(): Promise<UsageStatsSummary | null> {
  if (typeof window === 'undefined') return null;
  const platform = detectReportPlatform();
  if (!platform) return null;

  const today = formatUtc8DateKey();
  if (shouldReportVisitToday(window.localStorage, today)) {
    const updated = await postHit(platform, 'visit');
    if (updated) {
      markVisitReported(window.localStorage, today);
      return updated;
    }
  }
  return fetchUsageStats();
}

export async function reportPatternExport(): Promise<void> {
  const platform = detectReportPlatform();
  if (!platform) return;
  await postHit(platform, 'export');
}
