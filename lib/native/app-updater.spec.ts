import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  DEFAULT_DOWNLOAD_URL,
  isUpdateAvailable,
  parseGithubReleasePayload,
  parseVercelVersionPayload,
} from './app-updater';

describe('app-updater version comparison', () => {
  it('compares semantic versions accurately including v-prefixes and multi-digit segments', () => {
    expect(compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemver('v1.2.10', '1.2.3')).toBe(1);
    expect(compareSemver('1.2.2', '1.2.3')).toBe(-1);
    expect(compareSemver('2.0', '1.9.9')).toBe(1);
  });

  it('prefers versionCode when available and falls back to semver comparison', () => {
    expect(
      isUpdateAvailable({ versionCode: 6, versionName: '1.2.2' }, { versionCode: 7, versionName: '1.2.3' }),
    ).toBe(true);
    expect(
      isUpdateAvailable({ versionCode: 7, versionName: '1.2.3' }, { versionCode: 7, versionName: '1.2.3' }),
    ).toBe(false);
    expect(
      isUpdateAvailable({ versionCode: 7, versionName: '1.2.3' }, { versionCode: 6, versionName: '1.2.9' }),
    ).toBe(false);
    // GitHub release fallback without versionCode
    expect(
      isUpdateAvailable({ versionCode: 6, versionName: '1.2.2' }, { versionName: '1.2.3' }),
    ).toBe(true);
    expect(
      isUpdateAvailable({ versionCode: 7, versionName: '1.2.3' }, { versionName: '1.2.3' }),
    ).toBe(false);
  });
});

describe('app-updater payload parsers', () => {
  it('parses valid Vercel app-version.json and rejects unsafe URL schemes', () => {
    const valid = parseVercelVersionPayload({
      versionCode: 8,
      versionName: 'v1.2.4',
      releasedAt: '2026-12-20',
      downloadUrl: 'https://example.com/pindo-v1.2.4.apk',
      fallbackUrl: 'javascript:alert(1)',
      notes: ['修复若干问题', '  新增功能  '],
    });
    expect(valid).toEqual({
      versionCode: 8,
      versionName: '1.2.4',
      releasedAt: '2026-12-20',
      downloadUrl: 'https://example.com/pindo-v1.2.4.apk',
      fallbackUrl: undefined,
      notes: ['修复若干问题', '新增功能'],
      source: 'vercel',
    });

    const badUrl = parseVercelVersionPayload({
      versionCode: 9,
      versionName: '1.3.0',
      downloadUrl: 'file:///etc/passwd',
    });
    expect(badUrl?.downloadUrl).toBe(DEFAULT_DOWNLOAD_URL);
  });

  it('parses GitHub releases/latest preferring APK asset URL with HTML page fallback', () => {
    const withApk = parseGithubReleasePayload({
      tag_name: 'v1.3.0',
      html_url: 'https://github.com/LunarXuan/Pindo/releases/tag/v1.3.0',
      published_at: '2026-12-22T08:00:00Z',
      body: '- 新增底部工具栏\n- 优化全屏编辑手感',
      assets: [
        { name: 'checksums.txt', browser_download_url: 'https://github.com/a/checksums.txt' },
        { name: 'Pindo-v1.3.0-release.apk', browser_download_url: 'https://github.com/a/Pindo-v1.3.0-release.apk' },
      ],
    });
    expect(withApk).toEqual({
      versionName: '1.3.0',
      releasedAt: '2026-12-22',
      downloadUrl: 'https://github.com/a/Pindo-v1.3.0-release.apk',
      fallbackUrl: 'https://github.com/LunarXuan/Pindo/releases/tag/v1.3.0',
      notes: ['新增底部工具栏', '优化全屏编辑手感'],
      source: 'github',
    });

    const withoutApk = parseGithubReleasePayload({
      tag_name: 'v1.3.1',
      html_url: 'https://github.com/LunarXuan/Pindo/releases/tag/v1.3.1',
      assets: [],
    });
    expect(withoutApk?.downloadUrl).toBe('https://github.com/LunarXuan/Pindo/releases/tag/v1.3.1');
    expect(withoutApk?.fallbackUrl).toBeUndefined();
  });
});
