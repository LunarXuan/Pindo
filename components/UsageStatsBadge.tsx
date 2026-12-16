'use client';

import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { syncAnonymousUsageStats, type UsageStatsSummary } from '@/lib/native/usage-stats';

export default function UsageStatsBadge() {
  const [stats, setStats] = useState<UsageStatsSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    syncAnonymousUsageStats().then(summary => {
      if (!cancelled && summary && summary.totalUsers > 0) {
        setStats(summary);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!stats || stats.totalUsers <= 0) return null;

  return (
    <div className="inline-flex items-center gap-1.5 rounded-full border border-pink-100 bg-white/85 px-2.5 py-0.5 text-[11px] sm:text-xs text-gray-600 shadow-xs">
      <Users className="h-3 w-3 text-pink-500 shrink-0" />
      <span>
        已累计服务 <b className="text-gray-800">{stats.totalUsers.toLocaleString()}</b> 位玩家
        {stats.totalExports > 0 ? (
          <>
            {' '}· 导出 <b className="text-gray-800">{stats.totalExports.toLocaleString()}</b> 张图纸
          </>
        ) : null}
      </span>
    </div>
  );
}
