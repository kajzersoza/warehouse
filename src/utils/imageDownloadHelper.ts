import { normalizeImageUrl } from './imageHelper';

/**
 * Utility to download opened/previewed images cleanly without navigating the app frame away.
 * - Uses `cache: 'no-store'` on CORS fetch so cached non-CORS <img> responses (e.g. Google Drive CDN)
 *   do not cause false CORS failures on static hosting like Netlify.
 * - Falls back to same-origin `/api/download-image` (Express or Netlify Function).
 * - If deployed statically without backend functions and CORS is strictly blocked by the origin,
 *   uses safe attachment links with `target="_blank"` for Drive/Dropbox rather than ever navigating
 *   the current application window away.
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
    // Bypass non-CORS cached <img> entries (critical for lh3.googleusercontent.com vary: Origin!)
    const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (response.ok) {
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType || contentType.startsWith('image/') || contentType === 'application/octet-stream') {
        return await response.blob();
      }
    }
  } catch {
    // Ignore and try next strategy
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

  // 1. Data URLs (already embedded base64 / svg — always safe to download directly)
  if (cleanUrl.startsWith('data:')) {
    const mimeMatch = cleanUrl.match(/^data:([^;]+);/);
    const ext = inferExtensionFromUrlOrMime(cleanUrl, mimeMatch ? mimeMatch[1] : null);
    triggerBlobOrDataDownload(cleanUrl, `${baseName}.${ext}`);
    return { ok: true, method: 'blob' };
  }

  // 2. Try direct CORS fetch with cache: 'no-store' (works cleanly on static Netlify for Drive CDN, Firebase, etc.)
  const directBlob = await tryCorsBlobFetch(cleanUrl);
  if (directBlob) {
    const ext = inferExtensionFromUrlOrMime(cleanUrl, directBlob.type);
    const objectUrl = URL.createObjectURL(directBlob);
    triggerBlobOrDataDownload(objectUrl, `${baseName}.${ext}`);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
    return { ok: true, method: 'blob' };
  }

  // 3. Try same-origin server / Netlify Function endpoint (/api/download-image)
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
    // Proxy unavailable
  }

  // 4. Safe fallback for Google Drive / Dropbox attachment links on static drag-and-drop hosting
  // Uses target="_blank" so it NEVER replaces or closes the running React application
  const forcedAttachment = getForcedAttachmentUrl(rawTrimmed) || getForcedAttachmentUrl(cleanUrl);
  if (forcedAttachment) {
    const ext = inferExtensionFromUrlOrMime(cleanUrl, null);
    triggerNewTabAttachmentDownload(forcedAttachment, `${baseName}.${ext}`);
    return { ok: true, method: 'attachment' };
  }

  return {
    ok: false,
    method: 'error',
    errorMessage: 'A külső képszerver tiltja a közvetlen letöltést.'
  };
}
