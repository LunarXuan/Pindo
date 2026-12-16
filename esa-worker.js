/* global EdgeKV */

const KV_NAMESPACE = 'pindo_stats';
const SUMMARY_KEY = 'summary';
const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, max-age=0',
  'Content-Type': 'application/json; charset=utf-8',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: CORS_HEADERS,
  });
}

function getTodayUtc8() {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function emptySummary() {
  return {
    totalUsers: 0,
    webUsers: 0,
    androidUsers: 0,
    totalExports: 0,
    updatedAt: '',
  };
}

async function readSummary(kv) {
  const raw = await kv.get(SUMMARY_KEY, { type: 'json' });
  if (!raw || typeof raw !== 'object') return emptySummary();
  return {
    totalUsers: Number(raw.totalUsers) || 0,
    webUsers: Number(raw.webUsers) || 0,
    androidUsers: Number(raw.androidUsers) || 0,
    totalExports: Number(raw.totalExports) || 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

async function readDailyCount(kv, dayKey) {
  const val = await kv.get(`daily_${dayKey}`, { type: 'text' });
  const n = Number.parseInt(val || '0', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const worker = {
  async fetch(request) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/stats')) {
      return new Response('Not Found', { status: 404 });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    let kv;
    try {
      kv = new EdgeKV({ namespace: KV_NAMESPACE });
    } catch (err) {
      return jsonResponse({
        ok: false,
        ready: false,
        hint: `Create ESA KV namespace "${KV_NAMESPACE}" in console to enable persistent stats.`,
        error: err && err.message ? err.message : 'EdgeKV unavailable',
        ...emptySummary(),
        todayVisits: 0,
      });
    }

    const today = getTodayUtc8();

    try {
      if (request.method === 'GET' && (pathname === '/api/stats' || pathname === '/api/stats/')) {
        const [summary, todayVisits] = await Promise.all([
          readSummary(kv),
          readDailyCount(kv, today),
        ]);
        return jsonResponse({
          ok: true,
          ready: true,
          today,
          todayVisits,
          ...summary,
        });
      }

      if (request.method === 'POST' && pathname === '/api/stats/hit') {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
          return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
        }

        const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
        const platform = body.platform === 'android' ? 'android' : 'web';
        const event = body.event === 'export' ? 'export' : 'visit';

        if (!DEVICE_ID_RE.test(deviceId)) {
          return jsonResponse({ ok: false, error: 'Invalid deviceId' }, 400);
        }

        const summary = await readSummary(kv);
        let todayVisits = await readDailyCount(kv, today);
        let isNewUser = false;

        if (event === 'visit') {
          const userKey = `u_${deviceId}`;
          const existingUser = await kv.get(userKey, { type: 'text' });
          if (!existingUser) {
            isNewUser = true;
            await kv.put(userKey, platform);
            summary.totalUsers += 1;
            if (platform === 'android') summary.androidUsers += 1;
            else summary.webUsers += 1;
          }

          const dayDeviceKey = `d_${today}_${deviceId}`;
          const seenToday = await kv.get(dayDeviceKey, { type: 'text' });
          if (!seenToday) {
            await kv.put(dayDeviceKey, '1');
            todayVisits += 1;
            await kv.put(`daily_${today}`, String(todayVisits));
          }
        } else {
          summary.totalExports += 1;
        }

        summary.updatedAt = new Date().toISOString();
        await kv.put(SUMMARY_KEY, JSON.stringify(summary));

        return jsonResponse({
          ok: true,
          ready: true,
          isNewUser,
          today,
          todayVisits,
          ...summary,
        });
      }

      return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
    } catch (err) {
      return jsonResponse({
        ok: false,
        ready: false,
        hint: `Check that ESA KV namespace "${KV_NAMESPACE}" exists.`,
        error: err && err.message ? err.message : 'KV operation failed',
        ...emptySummary(),
        todayVisits: 0,
      });
    }
  },
};

export default worker;
