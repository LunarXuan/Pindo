'use client';

import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  checkForAndroidUpdate,
  getInstalledAppInfo,
  ignoreUpdateVersion,
  isVersionIgnored,
  markAutoPromptShown,
  openDownloadUrl,
  shouldAutoPromptUpdate,
  type InstalledAppInfo,
  type RemoteVersionInfo,
} from '@/lib/native/app-updater';

export default function AndroidUpdateChecker() {
  const [isNative, setIsNative] = useState(false);
  const [appInfo, setAppInfo] = useState<InstalledAppInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [availableUpdate, setAvailableUpdate] = useState<RemoteVersionInfo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const runCheck = useCallback(async (manual: boolean) => {
    setChecking(true);
    if (manual) setStatusMsg('');
    try {
      const result = await checkForAndroidUpdate();
      if (!result) return;
      setAppInfo(result.current);

      if (result.status === 'update-available' && result.remote) {
        setAvailableUpdate(result.remote);
        if (manual) {
          setModalOpen(true);
        } else if (!isVersionIgnored(result.remote.versionName) && shouldAutoPromptUpdate()) {
          markAutoPromptShown();
          setModalOpen(true);
        }
      } else if (result.status === 'up-to-date') {
        setAvailableUpdate(null);
        if (manual) setStatusMsg(`已是最新版本 v${result.current.versionName}`);
      } else if (manual) {
        setStatusMsg(result.errorMessage ?? '检查更新失败，请稍后重试');
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;

    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) setIsNative(true);
    });

    getInstalledAppInfo().then(info => {
      if (!cancelled && info) setAppInfo(info);
    });

    const timer = window.setTimeout(() => {
      if (!cancelled) void runCheck(false);
    }, 2500);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
    };
  }, [runCheck]);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(''), 3500);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  if (!isNative) return null;

  const handleOpenDownload = async (url: string) => {
    await openDownloadUrl(url);
    setModalOpen(false);
  };

  const handleIgnore = () => {
    if (availableUpdate) ignoreUpdateVersion(availableUpdate.versionName);
    setModalOpen(false);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (availableUpdate && !checking ? setModalOpen(true) : void runCheck(true))}
          disabled={checking}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
            availableUpdate
              ? 'border-pink-300 bg-pink-50 text-pink-700 hover:bg-pink-100'
              : 'border-gray-200 bg-white text-gray-600 hover:border-pink-300 hover:text-gray-900'
          } disabled:opacity-60`}
        >
          <RefreshCw className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
          <span>
            {checking
              ? '检查更新中...'
              : availableUpdate
                ? `发现新版 v${availableUpdate.versionName}`
                : appInfo
                  ? `v${appInfo.versionName} · 检查更新`
                  : '检查更新'}
          </span>
          {availableUpdate && !checking && (
            <span className="h-1.5 w-1.5 rounded-full bg-pink-500" />
          )}
        </button>
        {statusMsg && <span className="text-xs text-gray-500">{statusMsg}</span>}
      </div>

      {modalOpen && availableUpdate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pindo-update-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-pink-50 text-pink-600">
                  <Sparkles className="h-5 w-5" />
                </span>
                <div>
                  <h3 id="pindo-update-title" className="text-base font-bold text-gray-900">
                    发现新版本 v{availableUpdate.versionName}
                  </h3>
                  <p className="text-xs text-gray-500">
                    当前版本 v{appInfo?.versionName ?? '未知'}
                    {availableUpdate.releasedAt ? ` · ${availableUpdate.releasedAt}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="关闭更新提示"
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {availableUpdate.notes.length > 0 && (
              <div className="mt-4 rounded-xl bg-gray-50 p-3">
                <p className="mb-1.5 text-xs font-semibold text-gray-700">更新内容</p>
                <ul className="space-y-1 text-xs leading-relaxed text-gray-600">
                  {availableUpdate.notes.map((note, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-pink-400" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="mt-3 text-[11px] text-gray-400">
              点击下方按钮将调用系统浏览器打开下载页面，下载完成后直接覆盖安装即可，不会清除原有数据。
            </p>

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void handleOpenDownload(availableUpdate.downloadUrl)}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                <Download className="h-4 w-4" />
                <span>前往浏览器下载</span>
              </button>

              {availableUpdate.fallbackUrl &&
                availableUpdate.fallbackUrl !== availableUpdate.downloadUrl && (
                  <button
                    type="button"
                    onClick={() => void handleOpenDownload(availableUpdate.fallbackUrl!)}
                    className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-600 hover:bg-gray-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>备用链接（网页版）</span>
                  </button>
                )}

              <div className="mt-0.5 flex items-center justify-between px-1 text-xs">
                <button
                  type="button"
                  onClick={handleIgnore}
                  className="text-gray-400 hover:text-gray-600"
                >
                  忽略此版本
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="font-medium text-gray-600 hover:text-gray-900"
                >
                  稍后提醒
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
