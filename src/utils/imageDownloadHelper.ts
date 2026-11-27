import { normalizeImageUrl } from './imageHelper';

/**
 * Utility to download opened/previewed images cleanly without navigating the app frame away.
 * Only triggers <a download> using data: or same-origin blob: URLs so the browser ALWAYS downloads
 * the file rather than opening/navigating to a cross-origin image in place of the application.
 */

function sanitizeFileName(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
}

function inferExtensionFromUrlOrMime(url: string, mime?: string | null): string {
  if (mime) {
    const m = mime.toLowerCase();
    if (m.includes('png')) return 'png';
    if (m.includes('webp')) return 'webp';
    if (m.includes('gif')) return 'gif';
    if (m.includes('svg')) return 'svg';
    if (m.includes('bmp')) return 'bmp';
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  }

  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  const extMatch = cleanUrl.match(/\.(png|jpe?g|webp|gif|svg|bmp)$/);
  if (extMatch) {
    return extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1];
  }

  return 'jpg';
}

function triggerBlobOrDataDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadImage(
  imageUrl: string,
  suggestedName = 'termek_kep'
): Promise<{ ok: boolean; method: 'blob' | 'proxy' | 'error'; errorMessage?: string }> {
  if (!imageUrl || !imageUrl.trim()) {
    return { ok: false, method: 'error', errorMessage: 'Nincs érvényes kép URL.' };
  }

  const rawTrimmed = imageUrl.trim();
  const cleanUrl = rawTrimmed.startsWith('data:') ? rawTrimmed : normalizeImageUrl(rawTrimmed);
  const baseName = sanitizeFileName(suggestedName) || 'kep';

  // 1. Data URLs (already embedded base64 / svg — always safe to download directly)
  if (cleanUrl.startsWith('data:')) {
    const mimeMatch = cleanUrl.match(/^data:([^;]+);/);
    const ext = inferExtensionFromUrlOrMime(cleanUrl, mimeMatch ? mimeMatch[1] : null);
    triggerBlobOrDataDownload(cleanUrl, `${baseName}.${ext}`);
    return { ok: true, method: 'blob' };
  }

  // 2. Try direct CORS fetch -> Blob -> blob: object URL download
  try {
    const response = await fetch(cleanUrl, { mode: 'cors' });
    if (response.ok) {
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType || contentType.startsWith('image/') || contentType === 'application/octet-stream') {
        const blob = await response.blob();
        const ext = inferExtensionFromUrlOrMime(cleanUrl, blob.type);
        const objectUrl = URL.createObjectURL(blob);
        triggerBlobOrDataDownload(objectUrl, `${baseName}.${ext}`);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
        return { ok: true, method: 'blob' };
      }
    }
  } catch {
    // CORS restriction — use same-origin backend proxy endpoint
  }

  // 3. Use same-origin server endpoint (/api/download-image) -> Blob -> blob: object URL download
  try {
    const proxyUrl = `/api/download-image?url=${encodeURIComponent(cleanUrl)}&name=${encodeURIComponent(baseName)}`;
    const proxyResp = await fetch(proxyUrl);
    if (proxyResp.ok) {
      const contentType = (proxyResp.headers.get('content-type') || '').toLowerCase();
      if (contentType.startsWith('image/')) {
        const blob = await proxyResp.blob();
        const ext = inferExtensionFromUrlOrMime(cleanUrl, blob.type || contentType);
        const objectUrl = URL.createObjectURL(blob);
        triggerBlobOrDataDownload(objectUrl, `${baseName}.${ext}`);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
        return { ok: true, method: 'proxy' };
      }
    }

    let serverError = 'A kép letöltése sikertelen.';
    try {
      const errJson = (await proxyResp.json()) as { error?: string };
      if (errJson?.error) serverError = errJson.error;
    } catch {
      // Ignore JSON parse error
    }
    return { ok: false, method: 'error', errorMessage: serverError };
  } catch {
    return {
      ok: false,
      method: 'error',
      errorMessage: 'Nem sikerült kapcsolódni a letöltési szolgáltatáshoz.'
    };
  }
}
