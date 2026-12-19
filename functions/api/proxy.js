/**
 * Cloudflare Pages Function: POST /api/proxy
 * DIRECT AREA ROUTING:
 * - submit -> masing-masing Area Worker (tanpa antrean submit MasterRouter)
 * - submitStatus -> MasterRouter hanya untuk kompatibilitas transaksi lama
 * - action lain -> Dashboard Area
 */
const NO_CACHE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  "Pragma": "no-cache",
  "Expires": "0",
  "Content-Type": "application/json; charset=utf-8"
};
const SHARED_SECRET = "CALLSHEET_SHARD_2026";
const AREA_ENDPOINTS = {
  "ADW Serang": "https://script.google.com/macros/s/AKfycbyVvr_8ScMy9hPV7Spe8o0lnVZOkiEAN7Nw1-67BDfg0l77N2o8TfOTPUD1o66tPtBjUA/exec",
  "ADW Bogor": "https://script.google.com/macros/s/AKfycbwzwkxt4qJ-I1y5SBghc8EZFNHkc2LrsfN42tEAea25P1Rd1XM2SlWtFptFLakXdleB/exec",
  "ADW Jakarta Pusat": "https://script.google.com/macros/s/AKfycbxbbvMgpr73iwTDRAb9IWW4DbTttkzwdJcYsnlgfMWzs-CX7yxKurD4LRSh9Kjdkm0Qxw/exec",
  "ADW Jakarta Selatan": "https://script.google.com/macros/s/AKfycbxzLkjzdxnmdKBiZ3UPNxoJwed0rXzOueaqMl9ZUGumUbzP-aCFffYX1fNKhEzP0sc-/exec",
  "ADW Jakarta Timur A": "https://script.google.com/macros/s/AKfycbzM21sFg0VvOQx0yHVBg3JQG8jxd9SkTLB6qQLrVdWbGmpgeiB-eONVw22BkzO1pXXI/exec",
  "ADW Jakarta Utara (Sunter)": "https://script.google.com/macros/s/AKfycbzTx7qbEhp6Vsd-WLZzxrF-VotabWMsI7RwiAR_Z9iCQIHPsxhFJYI1QNaIx5SDU2u_QQ/exec",
  "ADW Tangerang": "https://script.google.com/macros/s/AKfycbx_lpKWWo1gezTpC-YdfU82Tj7QxaIzGcBhUj1pJ0KVYMD93aZVSCnEISzHC4LOV2e_TQ/exec",
  "DC Cikarang": "https://script.google.com/macros/s/AKfycbxWzoCkUH9C2Y5CuUVvg_RoCcbUJaqBYDw_gU1oDgJd53D3D8xu_K-3Co7P940cDBun/exec",
  "DPC Bogor (Dramaga)": "https://script.google.com/macros/s/AKfycbxnnCD2ukYNRayO-l6F_dGL_S0lk2khpKDIOPBCDzNjmpayW7Kgm6tvaf3ykalJHGl9mw/exec",
  "DPC Jakarta Timur (Halim)": "https://script.google.com/macros/s/AKfycbz9cklmPqho-SrELtwXvJSwTR6RKgzauLISNyLprU0_51mEK1_hpaocT8pz9e5MqeNo/exec",
  "DPC Pondok Pinang": "https://script.google.com/macros/s/AKfycbwx1tt1sRfEcPbfP_36EmwIZGuuNlu8_U0YyKoa1WKCnWBSgHrXb6Zcwfa17WzDGUrJ-w/exec",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: NO_CACHE });
}
function normArea(v) {
  return String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
}
function resolveAreaUrl(area) {
  const target = normArea(area);
  for (const [name, url] of Object.entries(AREA_ENDPOINTS)) {
    if (normArea(name) === target) return url;
  }
  if (target.includes("dpc jakarta timur")) return AREA_ENDPOINTS["DPC Jakarta Timur (Halim)"];
  if (target.includes("adw jakarta utara")) return AREA_ENDPOINTS["ADW Jakarta Utara (Sunter)"];
  if (target.includes("dpc bogor")) return AREA_ENDPOINTS["DPC Bogor (Dramaga)"];
  if (target.includes("bogor")) return AREA_ENDPOINTS["ADW Bogor"];
  if (target.includes("cikarang")) return AREA_ENDPOINTS["DC Cikarang"];
  if (target.includes("tangerang")) return AREA_ENDPOINTS["ADW Tangerang"];
  if (target.includes("serang")) return AREA_ENDPOINTS["ADW Serang"];
  if (target.includes("jakarta pusat")) return AREA_ENDPOINTS["ADW Jakarta Pusat"];
  if (target.includes("pondok pinang")) return AREA_ENDPOINTS["DPC Pondok Pinang"];
  if (target.includes("jakarta timur a")) return AREA_ENDPOINTS["ADW Jakarta Timur A"];
  if (target.includes("jakarta selatan")) return AREA_ENDPOINTS["ADW Jakarta Selatan"];
  return "";
}

// Job PDF lokal dibuat dengan format:
// PREFIX_AREA__UUID
// PREFIX_AREA mengikuti areaPrefix_() pada Worker V3.2:
// uppercase, hanya A-Z/0-9, maksimal 12 karakter.
function areaJobPrefix(area) {
  return String(area || "AREA").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

function resolveAreaUrlFromJobId(jobId) {
  const raw = String(jobId || "").trim();
  const sep = raw.indexOf("__");
  if (sep <= 0) return "";

  const prefix = raw.slice(0, sep).toUpperCase();
  const matches = Object.entries(AREA_ENDPOINTS).filter(
    ([name]) => areaJobPrefix(name) === prefix
  );

  // Jangan menebak jika prefix tidak dikenal atau ternyata bentrok.
  return matches.length === 1 ? matches[0][1] : "";
}
async function postGas(url, payload, signal) {
  const upstream = await fetch(url, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal
  });
  const raw = await upstream.text();
  const contentType = upstream.headers.get("content-type") || "(content-type tidak tersedia)";
  let data;
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    // Apps Script Web App seharusnya selalu mengembalikan JSON.
    // HTML biasanya menandakan URL deployment salah, akses Web App belum
    // dibuka untuk Anyone, deployment sudah tidak valid, atau endpoint
    // mengarah ke halaman Google (login/error), bukan doPost API.
    const compact = raw.replace(/\s+/g, " ").slice(0, 500);
    const finalUrl = upstream.url || url;
    throw new Error(
      "Endpoint Google Apps Script tidak mengembalikan JSON. " +
      `HTTP ${upstream.status}; Content-Type: ${contentType}; ` +
      `URL akhir: ${finalUrl}; ` +
      `Cuplikan: ${compact}. ` +
      "Periksa CALLSHEET_DASHBOARD_GAS_URL: gunakan URL Web App /exec " +
      "deployment Dashboard yang benar, pastikan aksesnya Anyone, lalu deploy versi terbaru."
    );
  }
  if (!upstream.ok) {
    throw new Error(data.message || data.error || `Google Apps Script HTTP ${upstream.status}`);
  }
  return data;
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") {
    return json({ ok:false, message:"Method not allowed. Endpoint ini hanya menerima POST." },405);
  }
  const dashboardUrl = env.CALLSHEET_DASHBOARD_GAS_URL;
  const legacySubmitUrl = env.CALLSHEET_SUBMIT_GAS_URL || env.CALLSHEET_GAS_URL;
  const apiToken = env.CALLSHEET_API_TOKEN;
  if (!dashboardUrl || !legacySubmitUrl || !apiToken) {
    return json({
      ok:false,
      status:"CONFIG_ERROR",
      message:"Environment Variables belum lengkap. Wajib: CALLSHEET_DASHBOARD_GAS_URL, CALLSHEET_API_TOKEN, dan salah satu CALLSHEET_SUBMIT_GAS_URL / CALLSHEET_GAS_URL."
    },500);
  }
  for (const [label, value] of [
    ["CALLSHEET_DASHBOARD_GAS_URL", dashboardUrl],
    ["CALLSHEET_SUBMIT_GAS_URL/CALLSHEET_GAS_URL", legacySubmitUrl]
  ]) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:" || parsed.hostname !== "script.google.com" || !parsed.pathname.includes("/macros/s/") || !parsed.pathname.endsWith("/exec")) {
        throw new Error("format URL tidak sesuai");
      }
    } catch {
      return json({
        ok:false,
        status:"CONFIG_ERROR",
        message:`${label} harus berupa URL Web App Google Apps Script HTTPS yang berakhir dengan /exec.`
      },500);
    }
  }
  let body;
  try { body = await request.json(); }
  catch { return json({ok:false,message:"Body request bukan JSON yang valid."},400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ok:false,message:"Body request harus berupa object JSON."},400);
  const action = String(body.action || "").trim();
  const payload = body.payload || {};
  if (!action) return json({ok:false,message:"Action tidak ditemukan."},400);

  let targetUrl = dashboardUrl;
  let gasAction = action;
  let gasPayload = payload;

  if (action === "submit") {
    const area = String(payload?.header?.area || "").trim();
    targetUrl = resolveAreaUrl(area);
    if (!targetUrl) return json({ok:false,status:"FAILED",message:"Area tidak terdaftar pada direct routing: " + area},400);
    gasAction = "directSubmit";
  } else if (action === "status") {
    // PDF transaksi baru berada di antrean lokal Area.
    // Job ID membawa prefix Area sehingga status bisa diarahkan tanpa mengubah app.js.
    const jobId = String(payload?.jobId || body?.jobId || "").trim();
    if (!jobId) {
      return json({ok:false,status:"FAILED",message:"Job ID tidak ditemukan untuk pemeriksaan status PDF."},400);
    }
    targetUrl = resolveAreaUrlFromJobId(jobId);
    if (!targetUrl) {
      return json({
        ok:false,
        status:"UNKNOWN_SHARD",
        found:false,
        jobId,
        message:"Prefix Job ID tidak dikenali atau tidak unik. Status PDF tidak diteruskan ke Area yang salah."
      },404);
    }
    // Worker V3.2 membaca req.jobId di level teratas, bukan payload.jobId.
    gasPayload = {};
  } else if (action === "submitStatus") {
    // Backward compatibility untuk requestId dari sistem antrean MasterRouter lama.
    targetUrl = legacySubmitUrl;
  }

  const controller = new AbortController();

  // Timeout dipisahkan berdasarkan jenis request.
  // Jalur submit dan routing Area/PDF tetap dipertahankan seperti versi sebelumnya.
  const DASHBOARD_LONG_ACTIONS = new Set(["summary", "workerMonitor", "workerHealth"]);
  const timeoutMs = action === "submit"
    ? 110000
    : DASHBOARD_LONG_ACTIONS.has(action)
      ? 55000
      : 25000;

  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstreamBody = {
      action: gasAction,
      payload: gasPayload,
      token: apiToken,
      secret: SHARED_SECRET,
      _ts: body._ts || Date.now()
    };

    // Kontrak status Area Worker: req.jobId harus berada di root JSON.
    if (action === "status") {
      upstreamBody.jobId = String(payload?.jobId || body?.jobId || "").trim();
    }

    const result = await postGas(targetUrl, upstreamBody, controller.signal);
    return json(result,200);
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    const isSubmit = action === "submit";
    const isMonitor = action === "workerMonitor" || action === "workerHealth";

    let message;
    if (timedOut && isSubmit) {
      // Pertahankan pesan REVIEW_REQUIRED khusus transaksi submit.
      message = "Worker Area belum merespons dalam batas waktu. Jangan submit ulang dengan requestId baru; periksa transaksi di Sheet Area.";
    } else if (timedOut && isMonitor) {
      message = `Pemeriksaan Worker Area melewati batas waktu ${timeoutMs / 1000} detik. Sebagian Worker mungkin lambat merespons; coba muat ulang monitoring.`;
    } else if (timedOut) {
      message = `Dashboard API (${action}) melewati batas waktu ${timeoutMs / 1000} detik. Coba muat ulang; tidak ada transaksi yang dikirim.`;
    } else {
      message = `Gagal menghubungi ${isSubmit ? "Worker Area" : "Dashboard API"}: ` + String(err?.message || err);
    }

    return json({
      ok:false,
      status: timedOut ? (isSubmit ? "REVIEW_REQUIRED" : "TIMEOUT") : "FAILED",
      message
    }, timedOut ? 504 : 502);
  } finally {
    clearTimeout(timeout);
  }
}
