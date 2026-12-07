/**
 * REPORT PENGIRIMAN - CLOUDFLARE PAGES FUNCTION
 * Route: POST /api/proxy
 *
 * Set these as Cloudflare Pages environment variables:
 *   CALLSHEET_GAS_URL
 *   CALLSHEET_API_TOKEN (mark as Secret)
 *
 * Google Apps Script backend and request contract are unchanged.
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
    }), {
      status: 405,
      headers: { ...NO_CACHE, "Allow": "POST" }
    });
  }

  const gasUrl = env.CALLSHEET_GAS_URL;
  const apiToken = env.CALLSHEET_API_TOKEN;

  if (!gasUrl || !apiToken) {
    return json({
      ok: false,
      message: "Environment Variables belum lengkap: CALLSHEET_GAS_URL dan CALLSHEET_API_TOKEN wajib diisi."
    }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, message: "Body request bukan JSON yang valid." }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, message: "Body request harus berupa object JSON." }, 400);
  }

  const action = String(body.action || "").trim();
  if (!action) {
    return json({ ok: false, message: "Action tidak ditemukan." }, 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(gasUrl, {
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
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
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
