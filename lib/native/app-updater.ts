'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';

export interface InstalledAppInfo {
  versionName: string;
  versionCode: number;
  packageName: string;
}

export interface FetchJsonResult {
  status: number;
  body: string;
}

export interface AppUpdaterPlugin {
  getAppInfo(): Promise<InstalledAppInfo>;
  fetchJson(options: { url: string; timeoutMs?: number }): Promise<FetchJsonResult>;
  openExternalUrl(options: { url: string }): Promise<void>;
}

export const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

export const PRIMARY_VERSION_URL = 'https://pindo.wiki/app-version.json';
export const SECONDARY_VERSION_URL = 'https://pindo-eight.vercel.app/app-version.json';
export const GITHUB_RELEASE_API_URL = 'https://api.github.com/repos/LunarXuan/Pindo/releases/latest';
export const DEFAULT_DOWNLOAD_URL = 'https://github.com/LunarXuan/Pindo/releases/latest';

export interface RemoteVersionInfo {
  versionName: string;
  versionCode?: number;
  releasedAt?: string;
  downloadUrl: string;
  fallbackUrl?: string;
  notes: string[];
  source: 'vercel' | 'github';
}

export interface UpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'error';
  current: InstalledAppInfo;
  remote?: RemoteVersionInfo;
  errorMessage?: string;
}

const IGNORED_VERSION_KEY = 'pindo_ignored_update_version';
const LAST_AUTO_PROMPT_KEY = 'pindo_last_update_prompt_at';
const AUTO_PROMPT_COOLDOWN_MS = 12 * 60 * 60 * 1000;

export function normalizeVersionString(version: string): string {
  return version.trim().replace(/^[vV]/, '');
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    normalizeVersionString(v)
      .split('-')[0]
      .split('.')
      .map(part => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function isUpdateAvailable(
  current: Pick<InstalledAppInfo, 'versionCode' | 'versionName'>,
  remote: Pick<RemoteVersionInfo, 'versionCode' | 'versionName'>,
): boolean {
  if (
    typeof remote.versionCode === 'number' &&
    remote.versionCode > 0 &&
    typeof current.versionCode === 'number' &&
    current.versionCode > 0
  ) {
    if (remote.versionCode !== current.versionCode) {
      return remote.versionCode > current.versionCode;
    }
  }
  return compareSemver(remote.versionName, current.versionName) > 0;
}

function isSafeHttpUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseVercelVersionPayload(raw: unknown): RemoteVersionInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const versionName =
    typeof obj.versionName === 'string' ? normalizeVersionString(obj.versionName) : '';
  const versionCode =
    typeof obj.versionCode === 'number' && Number.isFinite(obj.versionCode)
      ? Math.floor(obj.versionCode)
      : undefined;

  if (!versionName && !versionCode) return null;

  const downloadUrl = isSafeHttpUrl(obj.downloadUrl)
    ? obj.downloadUrl.trim()
    : DEFAULT_DOWNLOAD_URL;
  const fallbackUrl = isSafeHttpUrl(obj.fallbackUrl) ? obj.fallbackUrl.trim() : undefined;
  const releasedAt = typeof obj.releasedAt === 'string' ? obj.releasedAt.trim() : undefined;

  let notes: string[] = [];
  if (Array.isArray(obj.notes)) {
    notes = obj.notes
      .filter((n): n is string => typeof n === 'string')
      .map(s => s.trim())
      .filter(Boolean);
  } else if (typeof obj.notes === 'string') {
    notes = obj.notes
      .split(/\r?\n/)
      .map(s => s.replace(/^[-*•]\s*/, '').trim())
      .filter(Boolean);
  }

  return {
    versionName: versionName || String(versionCode ?? ''),
    versionCode,
    releasedAt,
    downloadUrl,
    fallbackUrl,
    notes,
    source: 'vercel',
  };
}

export function parseGithubReleasePayload(raw: unknown): RemoteVersionInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const tagName = typeof obj.tag_name === 'string' ? normalizeVersionString(obj.tag_name) : '';
  if (!tagName) return null;

  let apkUrl: string | undefined;
  if (Array.isArray(obj.assets)) {
    for (const asset of obj.assets) {
      if (!asset || typeof asset !== 'object') continue;
      const rec = asset as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.toLowerCase() : '';
      const dl = rec.browser_download_url;
      if (name.endsWith('.apk') && isSafeHttpUrl(dl)) {
        apkUrl = dl.trim();
        break;
      }
    }
  }

  const pageUrl = isSafeHttpUrl(obj.html_url) ? obj.html_url.trim() : DEFAULT_DOWNLOAD_URL;
  const publishedAt =
    typeof obj.published_at === 'string' ? obj.published_at.slice(0, 10) : undefined;
  const body = typeof obj.body === 'string' ? obj.body : '';
  const notes = body
    .split(/\r?\n/)
    .map(line => line.replace(/^[-*•#>\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 6);

  return {
    versionName: tagName,
    releasedAt: publishedAt,
    downloadUrl: apkUrl ?? pageUrl,
    fallbackUrl: apkUrl ? pageUrl : undefined,
    notes,
    source: 'github',
  };
}

async function fetchJsonViaNativeOrWeb(url: string, timeoutMs = 8000): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await AppUpdater.fetchJson({ url, timeoutMs });
      if (res.status >= 200 && res.status < 300 && res.body) {
        return JSON.parse(res.body);
      }
    } catch {
      // Fall through to standard fetch as secondary transport
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

export async function getInstalledAppInfo(): Promise<InstalledAppInfo | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await AppUpdater.getAppInfo();
  } catch {
    return null;
  }
}

export async function openDownloadUrl(url: string): Promise<void> {
  if (!isSafeHttpUrl(url)) return;
  if (Capacitor.isNativePlatform()) {
    try {
      await AppUpdater.openExternalUrl({ url });
      return;
    } catch {
      // Fallback to window.open if native intent fails
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function checkForAndroidUpdate(): Promise<UpdateCheckResult | null> {
  const current = await getInstalledAppInfo();
  if (!current) return null;

  const bust = Date.now();
  const sources: Array<{
    url: string;
    parse: (raw: unknown) => RemoteVersionInfo | null;
  }> = [
    { url: `${PRIMARY_VERSION_URL}?t=${bust}`, parse: parseVercelVersionPayload },
    { url: `${SECONDARY_VERSION_URL}?t=${bust}`, parse: parseVercelVersionPayload },
    { url: GITHUB_RELEASE_API_URL, parse: parseGithubReleasePayload },
  ];

  for (const src of sources) {
    try {
      const raw = await fetchJsonViaNativeOrWeb(src.url, 8000);
      const remote = src.parse(raw);
      if (!remote) continue;
      return {
        status: isUpdateAvailable(current, remote) ? 'update-available' : 'up-to-date',
        current,
        remote,
      };
    } catch {
      // Try next fallback source
    }
  }

  return {
    status: 'error',
    current,
    errorMessage: '检查更新失败，请检查网络连接后重试',
  };
}

export function isVersionIgnored(versionName: string): boolean {
  try {
    return window.localStorage.getItem(IGNORED_VERSION_KEY) === normalizeVersionString(versionName);
  } catch {
    return false;
  }
}

export function ignoreUpdateVersion(versionName: string): void {
  try {
    window.localStorage.setItem(IGNORED_VERSION_KEY, normalizeVersionString(versionName));
  } catch {
    // ignore storage quota failures
  }
}

export function shouldAutoPromptUpdate(nowMs = Date.now()): boolean {
  try {
    const prev = Number(window.localStorage.getItem(LAST_AUTO_PROMPT_KEY) || '0');
    return !Number.isFinite(prev) || nowMs - prev >= AUTO_PROMPT_COOLDOWN_MS;
  } catch {
    return true;
  }
}

export function markAutoPromptShown(nowMs = Date.now()): void {
  try {
    window.localStorage.setItem(LAST_AUTO_PROMPT_KEY, String(nowMs));
  } catch {
    // ignore storage failures
  }
}
