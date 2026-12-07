/**
 * Cloudflare Pages Function: POST /api/proxy
 *
 * CALLSHEET_GAS_URL              = endpoint Apps Script lama (MasterRouter/submit)
 * CALLSHEET_DASHBOARD_GAS_URL    = endpoint Web App project DASHBOARD AREA
 * CALLSHEET_API_TOKEN            = token API yang sama untuk kedua endpoint
 *
 * Submit dan submitStatus tetap menuju MasterRouter agar penerimaan transaksi
 * ke 11 Area Worker tidak berubah. Semua action dashboard/summary/monitor
 * menuju project DASHBOARD AREA.
 */
const NO_CACHE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  "Pragma": "no-cache",
  "Expires": "0",
  "Content-Type": "application/json; charset=utf-8"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: NO_CACHE });
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({
      ok: false,
      message: "Method not allowed. Endpoint ini hanya menerima POST."
    }), { status: 405, headers: { ...NO_CACHE, "Allow": "POST" } });
  }

  const dashboardUrl = env.CALLSHEET_DASHBOARD_GAS_URL;
  const submitUrl = env.CALLSHEET_SUBMIT_GAS_URL || env.CALLSHEET_GAS_URL;
  const apiToken = env.CALLSHEET_API_TOKEN;

  if (!dashboardUrl || !submitUrl || !apiToken) {
    return json({
      ok: false,
      message: "Environment Variables wajib: CALLSHEET_DASHBOARD_GAS_URL, CALLSHEET_GAS_URL (atau CALLSHEET_SUBMIT_GAS_URL), dan CALLSHEET_API_TOKEN."
    }, 500);
  }

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, message: "Body request bukan JSON yang valid." }, 400); }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, message: "Body request harus berupa object JSON." }, 400);
  }

  const action = String(body.action || "").trim();
  if (!action) return json({ ok: false, message: "Action tidak ditemukan." }, 400);

  // Hanya penerimaan submit dan pemeriksaan status antrean submit yang tetap di MasterRouter.
  const legacyActions = new Set(["submit", "submitStatus"]);
  const targetUrl = legacyActions.has(action) ? submitUrl : dashboardUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(targetUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        payload: body.payload || {},
        token: apiToken,
        _ts: body._ts || Date.now()
      }),
      signal: controller.signal
    });

    const raw = await upstream.text();
    let data;
    try { data = raw ? JSON.parse(raw) : {}; }
    catch {
      return json({
        ok: false,
        message: "Google Apps Script mengembalikan respons yang bukan JSON.",
        upstreamStatus: upstream.status,
        detail: raw.slice(0, 400)
      }, 502);
    }

    if (!upstream.ok) {
      return json({
        ok: false,
        message: data.message || `Google Apps Script HTTP ${upstream.status}.`,
        upstreamStatus: upstream.status
      }, 502);
    }
    return json(data, 200);
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    return json({
      ok: false,
      message: timedOut
        ? "Google Apps Script tidak merespons dalam 25 detik."
        : `Proxy gagal menghubungi Google Apps Script: ${String(err?.message || err)}`
    }, timedOut ? 504 : 502);
  } finally {
    clearTimeout(timeout);
  }
}
