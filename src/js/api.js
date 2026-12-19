/**
 * CALLSHEET - FRONTEND API CLIENT
 * Keep this file in the same location currently imported by the app.
 * The API token must NEVER be placed in this browser-side file.
 *
 * Timeout khusus Dashboard Summary/Worker Monitor diselaraskan dengan proxy.
 * Timeout submit sengaja TIDAK diubah pada revisi ini agar alur transaksi
 * yang sudah berjalan tidak ikut berubah.
 */

const API_TIMEOUT_MS = 30000;
const API_DASHBOARD_LONG_TIMEOUT_MS = 60000;
const API_SUBMIT_TIMEOUT_MS = 30000;

export async function api(action, payload = {}) {
  const controller = new AbortController();
  const isLongDashboardAction = ["summary", "workerMonitor", "workerHealth"].includes(action);
  const requestTimeout = action === "submit"
    ? API_SUBMIT_TIMEOUT_MS
    : isLongDashboardAction
      ? API_DASHBOARD_LONG_TIMEOUT_MS
      : API_TIMEOUT_MS;

  const timeoutId = setTimeout(
    () => controller.abort(),
    requestTimeout
  );

  try {
    const response = await fetch("/api/proxy", {
      method: "POST",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache"
      },
      body: JSON.stringify({
        action,
        payload,
        _ts: Date.now()
      })
    });

    const raw = await response.text();

    let result;
    try {
      result = raw ? JSON.parse(raw) : {};
    } catch {
      const contentType = response.headers.get("content-type") || "unknown";
      const snippet = raw.replace(/\s+/g, " ").slice(0, 350);
      const isHtml = /text\/html/i.test(contentType) || /<!doctype html|<html/i.test(raw);
      throw new Error(
        isHtml
          ? `Cloudflare tidak mengirim JSON dari /api/proxy (HTTP ${response.status}, ${contentType}). Kemungkinan Pages Function belum ikut ter-deploy atau URL domain mengarah ke build lama. Cuplikan: ${snippet}`
          : `Respons /api/proxy bukan JSON (HTTP ${response.status}, ${contentType}): ${snippet}`
      );
    }

    // submitStatus must return FAILED/REVIEW_REQUIRED as data.
    // Throwing here would hide the server state from submitWithRecovery_().
    if (!response.ok || (result.ok === false && action !== "submitStatus")) {
      const error = new Error(
        result.message ||
        result.error ||
        `Request "${action}" gagal (HTTP ${response.status}).`
      );
      error.apiResponse = result;
      throw error;
    }

    return result;
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(
        `Request "${action}" melewati batas waktu ${requestTimeout / 1000} detik. Status submit akan diperiksa tanpa mengirim transaksi baru.`
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        `Tidak dapat menghubungi /api/proxy: ${error.message}`
      );
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
