/**
 * CALLSHEET - FRONTEND API CLIENT
 * Keep this file in the same location currently imported by the app.
 * The API token must NEVER be placed in this browser-side file.
 */

const API_TIMEOUT_MS = 30000;

export async function api(action, payload = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    API_TIMEOUT_MS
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
      throw new Error(
        `Proxy mengembalikan respons bukan JSON (HTTP ${response.status}): ${raw.slice(0, 250)}`
      );
    }

    if (!response.ok || result.ok === false) {
      throw new Error(
        result.message ||
        result.error ||
        `Request "${action}" gagal (HTTP ${response.status}).`
      );
    }

    return result;
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(
        `Request "${action}" melewati batas waktu ${API_TIMEOUT_MS / 1000} detik. Periksa koneksi proxy dan Google Apps Script.`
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
