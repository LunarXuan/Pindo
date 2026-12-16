'use client';

import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, Smartphone } from 'lucide-react';

const APK_DOWNLOAD_HREF = '/downloads/Pindo-latest.apk';

function isInAppWebViewBrowser(ua: string): boolean {
  return /MicroMessenger|MQQBrowser|QQ\//i.test(ua);
}

export default function AndroidDownloadButton() {
  const [visible, setVisible] = useState(false);
  const [inAppHint, setInAppHint] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const rafId = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  if (!visible) return null;

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (typeof navigator !== 'undefined' && isInAppWebViewBrowser(navigator.userAgent)) {
      e.preventDefault();
      setInAppHint(true);
    }
  };

  return (
    <div className="flex flex-col items-start sm:items-end gap-1">
      <a
        href={APK_DOWNLOAD_HREF}
        download="Pindo-latest.apk"
        onClick={handleClick}
        title="下载最新 Pindo 安卓离线版 APK（约 4.1 MB，免费无广告）"
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 shadow-xs transition hover:border-emerald-300 hover:bg-emerald-100"
      >
        <Smartphone className="h-3.5 w-3.5 shrink-0" />
        <span>下载安卓 App</span>
        <Download className="h-3 w-3 shrink-0 opacity-80" />
      </a>
      {inAppHint && (
        <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
          微信/QQ 内暂不支持直接下载，请点右上角「···」选择「在浏览器打开」后下载
        </span>
      )}
    </div>
  );
}
