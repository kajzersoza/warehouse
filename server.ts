import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import dns from 'dns/promises';
import net from 'net';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
const FETCH_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 5;

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrBlockedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isPrivateOrBlockedIpv4(ip);
  }
  if (ipVersion === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrBlockedIpv4(mapped);
      }
    }
    // fc00::/7 (Unique Local Address)
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    // fe80::/10 (Link-local)
    if (/^fe[89ab]/.test(ip)) return true;
    // ff00::/8 (Multicast)
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function validateExternalHttpUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || rawUrl.length > 2048) {
    throw new Error('Érvénytelen vagy túl hosszú kép URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Hibás kép URL formátum.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Csak HTTP és HTTPS URL engedélyezett.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Hitelesítési adatok nem szerepelhetnek az URL-ben.');
  }

  const hostname = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Belső hálózati cím nem engedélyezett.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Privát vagy helyi IP-cím nem engedélyezett.');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('A kép szerver neve nem oldható fel.');
  }
  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('Belső vagy privát IP-címre mutató domain nem engedélyezett.');
    }
  }

  return parsed;
}

async function fetchPublicImageWithRedirects(initialUrl: string): Promise<{
  response: globalThis.Response;
  finalUrl: URL;
}> {
  let currentUrl = await validateExternalHttpUrl(initialUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let resp: globalThis.Response;
    try {
      resp = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'Accept-Language': 'hu-HU,hu;q=0.9,en-US;q=0.8,en;q=0.7',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        }
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error('Érvénytelen átirányítás a kép szerverről.');
      }
      const nextUrl = new URL(location, currentUrl);
      currentUrl = await validateExternalHttpUrl(nextUrl.toString());
      continue;
    }

    return { response: resp, finalUrl: currentUrl };
  }

  throw new Error('Túl sok átirányítás a kép letöltése közben.');
}

function inferExtensionFromMime(mime: string, fallbackUrl: string): string {
  const m = mime.toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  if (m.includes('bmp')) return 'bmp';
  if (m.includes('svg')) return 'svg';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';

  const clean = fallbackUrl.split('?')[0].split('#')[0].toLowerCase();
  const match = clean.match(/\.(png|jpe?g|webp|gif|bmp|svg)$/);
  if (match) {
    return match[1] === 'jpeg' ? 'jpg' : match[1];
  }
  return 'jpg';
}

function sanitizeDownloadBaseName(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'kep';
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
  return cleaned || 'kep';
}

function extractGoogleDriveIdFromUrl(rawUrl: string): string | null {
  const m1 = rawUrl.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
  if (m1 && m1[1]) return m1[1];
  const m2 = rawUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m2 && m2[1]) return m2[1];
  const m3 = rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m3 && m3[1]) return m3[1];
  return null;
}

async function fetchPublicImageWithDriveFallbacks(rawUrl: string): Promise<{
  response: globalThis.Response;
  finalUrl: URL;
}> {
  const candidates = [rawUrl];
  const driveId = extractGoogleDriveIdFromUrl(rawUrl);
  if (driveId) {
    const alts = [
      `https://lh3.googleusercontent.com/d/${driveId}=w2000`,
      `https://drive.google.com/uc?export=download&id=${driveId}`,
      `https://drive.usercontent.google.com/download?id=${driveId}&export=download`
    ];
    for (const alt of alts) {
      if (alt !== rawUrl) candidates.push(alt);
    }
  }

  let lastResult: { response: globalThis.Response; finalUrl: URL } | null = null;
  for (const candidate of candidates) {
    const attempt = await fetchPublicImageWithRedirects(candidate);
    lastResult = attempt;
    const ct = (attempt.response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (attempt.response.ok && ct.startsWith('image/')) {
      return attempt;
    }
  }

  return lastResult!;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  app.get('/api/download-image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const requestedName = sanitizeDownloadBaseName(req.query.name);

    if (!rawUrl) {
      res.status(400).json({ error: 'Hiányzó kép URL paraméter.' });
      return;
    }

    try {
      const { response, finalUrl } = await fetchPublicImageWithDriveFallbacks(rawUrl);

      if (!response.ok) {
        res.status(502).json({ error: `A külső képszerver hibával tért vissza (${response.status}).` });
        return;
      }

      const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'A megadott hivatkozás nem képfájlra mutat.' });
        return;
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: 'A kép mérete meghaladja a 20 MB-os korlátot.' });
        return;
      }

      if (!response.body) {
        res.status(502).json({ error: 'Üres válasz érkezett a képszervertől.' });
        return;
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_IMAGE_BYTES) {
            await reader.cancel();
            res.status(413).json({ error: 'A kép mérete meghaladja a 20 MB-os korlátot.' });
            return;
          }
          chunks.push(value);
        }
      }

      const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      const ext = inferExtensionFromMime(contentType, finalUrl.toString());
      const safeFileName = `${requestedName}.${ext}`;
      const asciiFallback = safeFileName.replace(/[^\x20-\x7E]/g, '_');

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeFileName)}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(buffer);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ismeretlen hiba a kép letöltése közben.';
      const isValidationError =
        msg.includes('URL') ||
        msg.includes('engedélyezett') ||
        msg.includes('IP-cím') ||
        msg.includes('nem oldható fel');
      res.status(isValidationError ? 400 : 502).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {}
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
