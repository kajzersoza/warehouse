import { normalizeImageUrl } from './imageHelper';

/**
 * Utility to download opened/previewed images cleanly without ever navigating the app window away.
 * Cascade:
 *  1. `data:` URLs -> immediate local download.
 *  2. Direct CORS `fetch(url, { mode: 'cors', cache: 'no-store' })` -> Blob download.
 *  3. Same-origin `/api/download-image` proxy (Express / Netlify Function) -> Blob download.
 *  4. Browser-session fallback via `target="_blank"` (Google Drive `uc?export=download`, Dropbox `dl=1`,
 *     or cookie-protected origin URLs that return 403 to unauthenticated server proxies) — uses a new tab
 *     with `rel="noopener noreferrer"` so the app frame is NEVER replaced or closed.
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

function extractGoogleDriveFileId(url: string): string | null {
  const m1 = url.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
  if (m1 && m1[1]) return m1[1];

  const m2 = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m2 && m2[1]) return m2[1];

  const m3 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m3 && m3[1]) return m3[1];

  return null;
}

function getForcedAttachmentUrl(url: string): string | null {
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://drive.google.com/uc?export=download&id=${driveId}`;
  }
  if (url.includes('dropbox.com')) {
    if (url.includes('raw=1')) return url.replace('raw=1', 'dl=1');
    if (url.includes('dl=0')) return url.replace('dl=0', 'dl=1');
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}dl=1`;
  }
  return null;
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

function triggerNewTabAttachmentDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

async function tryCorsBlobFetch(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (response.ok) {
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType || contentType.startsWith('image/') || contentType === 'application/octet-stream') {
        return await response.blob();
      }
    }
  } catch {
    // Try next strategy
  }
  return null;
}

export async function downloadImage(
  imageUrl: string,
  suggestedName = 'termek_kep'
): Promise<{ ok: boolean; method: 'blob' | 'proxy' | 'attachment' | 'error'; errorMessage?: string }> {
  if (!imageUrl || !imageUrl.trim()) {
    return { ok: false, method: 'error', errorMessage: 'Nincs érvényes kép URL.' };
  }

  const rawTrimmed = imageUrl.trim();
  const cleanUrl = rawTrimmed.startsWith('data:') ? rawTrimmed : normalizeImageUrl(rawTrimmed);
  const baseName = sanitizeFileName(suggestedName) || 'kep';

  // 1. Data URLs
  if (cleanUrl.startsWith('data:')) {
    const mimeMatch = cleanUrl.match(/^data:([^;]+);/);
    const ext = inferExtensionFromUrlOrMime(cleanUrl, mimeMatch ? mimeMatch[1] : null);
    triggerBlobOrDataDownload(cleanUrl, `${baseName}.${ext}`);
    return { ok: true, method: 'blob' };
  }

  // 2. Direct CORS fetch bypassing non-CORS <img> cache
  const directBlob = await tryCorsBlobFetch(cleanUrl);
  if (directBlob) {
    const ext = inferExtensionFromUrlOrMime(cleanUrl, directBlob.type);
    const objectUrl = URL.createObjectURL(directBlob);
    triggerBlobOrDataDownload(objectUrl, `${baseName}.${ext}`);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
    return { ok: true, method: 'blob' };
  }

  // 3. Same-origin / Netlify Function proxy (/api/download-image)
  try {
    const proxyUrl = `/api/download-image?url=${encodeURIComponent(cleanUrl)}&name=${encodeURIComponent(baseName)}`;
    const proxyResp = await fetch(proxyUrl, { cache: 'no-store' });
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
  } catch {
    // Proxy unavailable or blocked — fall back to browser-authenticated download
  }

  // 4. Google Drive / Dropbox forced attachment fallback in new tab (preserves browser cookies, never leaves app)
  const ext = inferExtensionFromUrlOrMime(cleanUrl, null);
  const forcedAttachment = getForcedAttachmentUrl(rawTrimmed) || getForcedAttachmentUrl(cleanUrl);
  if (forcedAttachment) {
    triggerNewTabAttachmentDownload(forcedAttachment, `${baseName}.${ext}`);
    return { ok: true, method: 'attachment' };
  }

  // 5. Final fallback for cookie-protected or hotlink-protected external servers (opens safely in a new tab, never navigates app)
  if (/^https?:\/\//i.test(cleanUrl)) {
    triggerNewTabAttachmentDownload(cleanUrl, `${baseName}.${ext}`);
    return { ok: true, method: 'attachment' };
  }

  return {
    ok: false,
    method: 'error',
    errorMessage: 'A kép letöltése sikertelen.'
  };
}
