import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Product, ProductNote, WarehouseTransaction } from '../types/product';
import { MaintenanceRecord } from '../types/maintenance';
import { KanbanItem, KANBAN_STATUS_CONFIG } from '../types/kanban';
import { ProductOrder, ORDER_STATUS_CONFIG } from '../types/order';
import { ConnectedTerminalFejItem } from '../services/terminalFejService';
import { normalizeImageUrl } from './imageHelper';
import type {
  SelectedConnectorReq,
  MeterBoxMatchResult,
  MeterBoxCombinationResult
} from '../components/MeterBoxFinderView';

// ============================================================================
// Font loading (LiberationSans UTF-8 with full Hungarian ő / ű / Ő / Ű support)
// ============================================================================

interface CachedFontPack {
  regular: string;
  bold: string;
  italic: string;
}

let cachedFontsPromise: Promise<CachedFontPack> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function fetchFontBase64(path: string): Promise<string> {
  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(`Nem sikerült betölteni a betűtípust: ${path} (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  return arrayBufferToBase64(buf);
}

async function loadHungarianFonts(): Promise<CachedFontPack> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = Promise.all([
      fetchFontBase64('/fonts/LiberationSans-Regular.ttf'),
      fetchFontBase64('/fonts/LiberationSans-Bold.ttf'),
      fetchFontBase64('/fonts/LiberationSans-Italic.ttf')
    ])
      .then(([regular, bold, italic]) => ({ regular, bold, italic }))
      .catch((err) => {
        cachedFontsPromise = null;
        throw err;
      });
  }
  return cachedFontsPromise;
}

const FONT_NAME = 'LiberationSans';

async function createHungarianPdf(orientation: 'portrait' | 'landscape' = 'portrait'): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  try {
    const fonts = await loadHungarianFonts();
    doc.addFileToVFS('LiberationSans-Regular.ttf', fonts.regular);
    doc.addFont('LiberationSans-Regular.ttf', FONT_NAME, 'normal');

    doc.addFileToVFS('LiberationSans-Bold.ttf', fonts.bold);
    doc.addFont('LiberationSans-Bold.ttf', FONT_NAME, 'bold');

    doc.addFileToVFS('LiberationSans-Italic.ttf', fonts.italic);
    doc.addFont('LiberationSans-Italic.ttf', FONT_NAME, 'italic');

    doc.setFont(FONT_NAME, 'normal');
  } catch (err) {
    console.warn('LiberationSans font loading failed, falling back to default PDF font:', err);
  }

  return doc;
}

function getLastAutoTableY(doc: jsPDF, fallbackY: number): number {
  const y = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
  return typeof y === 'number' ? y : fallbackY;
}

function sanitizePdfFilename(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
}

function formatDateNowHu(): string {
  try {
    return new Date().toLocaleString('hu-HU', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ');
  }
}

function formatDateIsoShort(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function applyPdfFooters(doc: jsPDF, documentLabel: string): void {
  const totalPages = doc.getNumberOfPages();
  const timestamp = formatDateNowHu();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const y = pageHeight - 8;

    doc.setDrawColor(219, 216, 213);
    doc.setLineWidth(0.25);
    doc.line(12, y - 3.5, pageWidth - 12, y - 3.5);

    doc.setFont(FONT_NAME, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110, 110, 110);
    doc.text(`World Wires Kft. — ${documentLabel}  |  Készült: ${timestamp}`, 12, y);
    doc.text(`Oldal ${i} / ${totalPages}`, pageWidth - 12, y, { align: 'right' });
  }
}

interface LoadedPdfImage {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

function drawImgToPdfDataUrl(img: HTMLImageElement, maxDim: number): LoadedPdfImage | null {
  try {
    const natW = img.naturalWidth || img.width || 400;
    const natH = img.naturalHeight || img.height || 400;
    const ratio = Math.min(1, maxDim / Math.max(natW, natH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(natW * ratio));
    canvas.height = Math.max(1, Math.round(natH * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    return {
      dataUrl,
      format: 'JPEG',
      width: canvas.width,
      height: canvas.height
    };
  } catch {
    return null;
  }
}

async function tryLoadImageViaCrossOriginImg(url: string, maxDim: number): Promise<LoadedPdfImage | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(drawImgToPdfDataUrl(img, maxDim));
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function tryLoadImageAsDataUrl(rawUrl?: string, maxDim = 900): Promise<LoadedPdfImage | null> {
  if (!rawUrl || !rawUrl.trim()) return null;
  const url = normalizeImageUrl(rawUrl.trim());
  if (!url) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  let objectUrlToRevoke: string | null = null;
  try {
    let imgSrc = url;
    if (!url.startsWith('data:')) {
      let blob: Blob | null = null;
      try {
        const resp = await fetch(url, { mode: 'cors', cache: 'no-store', signal: controller.signal });
        if (resp.ok) {
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          if (!ct || ct.startsWith('image/') || ct === 'application/octet-stream') {
            blob = await resp.blob();
          }
        }
      } catch {
        // Direct CORS fetch failed — try next method
      }

      if (!blob) {
        const viaImg = await tryLoadImageViaCrossOriginImg(url, maxDim);
        if (viaImg) return viaImg;
      }

      if (!blob) {
        try {
          const proxyResp = await fetch(`/api/download-image?url=${encodeURIComponent(url)}`, {
            cache: 'no-store',
            signal: controller.signal
          });
          if (proxyResp.ok && (proxyResp.headers.get('content-type') || '').toLowerCase().startsWith('image/')) {
            blob = await proxyResp.blob();
          }
        } catch {
          // Proxy also unavailable
        }
      }

      if (!blob) return null;
      objectUrlToRevoke = URL.createObjectURL(blob);
      imgSrc = objectUrlToRevoke;
    }

    const loaded = await new Promise<LoadedPdfImage | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(drawImgToPdfDataUrl(img, maxDim));
      img.onerror = () => resolve(null);
      img.src = imgSrc;
    });

    return loaded;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }
}

function drawSectionHeader(doc: jsPDF, title: string, countLabel: string, startY: number, accentRgb: [number, number, number]): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY;

  // Ensure enough space so header doesn't sit orphaned at very bottom of page
  if (y > pageHeight - 36) {
    doc.addPage();
    y = 14;
  }

  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.roundedRect(12, y, pageWidth - 24, 7.5, 1.5, 1.5, 'F');

  doc.setFont(FONT_NAME, 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(title, 15, y + 5.1);

  if (countLabel) {
    doc.setFont(FONT_NAME, 'normal');
    doc.setFontSize(8.5);
    doc.text(countLabel, pageWidth - 15, y + 5.1, { align: 'right' });
  }

  return y + 9.5;
}

// ============================================================================
// 1. PRODUCT DETAIL SHEET PDF EXPORT
// ============================================================================

export interface ProductRelationPdfRow {
  id: string;
  product: Product;
  isRegistered: boolean;
  quantity?: number;
  note?: string;
  stock: number;
  positions?: string[];
}

export interface ProductSheetPdfData {
  product: Product;
  totalStock: number;
  activeWarehousePositions: Array<{ positionId: string; quantity: number }>;
  kanbanItem?: KanbanItem | null;
  orderItem?: ProductOrder | null;
  components: ProductRelationPdfRow[];
  meterBoxes: ProductRelationPdfRow[];
  connectorTerminals: ProductRelationPdfRow[];
  matingPairs: ProductRelationPdfRow[];
  terminalFejek: Array<ConnectedTerminalFejItem & { stock: number }>;
  similars: ProductRelationPdfRow[];
  notes: ProductNote[];
  maintenances: MaintenanceRecord[];
  transactions: WarehouseTransaction[];
}

export async function exportProductSheetToPdf(data: ProductSheetPdfData): Promise<void> {
  const doc = await createHungarianPdf('portrait');
  const pageWidth = doc.internal.pageSize.getWidth();
  const { product } = data;

  // Top Brand Header Bar
  doc.setFillColor(58, 93, 107); // #3A5D6B
  doc.rect(0, 0, pageWidth, 22, 'F');

  doc.setFont(FONT_NAME, 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('TERMÉK ADATLAP', 12, 10);

  doc.setFont(FONT_NAME, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(121, 182, 184); // #79B6B8
  doc.text(`Cikkszám / Termék ID: ${product.productId || '-'}`, 12, 16.5);

  doc.setFont(FONT_NAME, 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(`Készlet: ${data.totalStock} db`, pageWidth - 12, 10.5, { align: 'right' });

  doc.setFont(FONT_NAME, 'normal');
  doc.setFontSize(8);
  doc.setTextColor(225, 232, 236);
  doc.text(formatDateNowHu(), pageWidth - 12, 16.5, { align: 'right' });

  let cursorY = 28;

  // Try loading primary image cleanly (never blocks PDF if CORS fails)
  const firstImgUrl = product.images && product.images.length > 0 ? product.images[0] : undefined;
  const loadedImage = await tryLoadImageAsDataUrl(firstImgUrl);

  const imageBoxSize = loadedImage ? 42 : 0;
  const titleMaxWidth = loadedImage ? pageWidth - 24 - imageBoxSize - 6 : pageWidth - 24;

  // Product Name & Main Highlight
  doc.setFont(FONT_NAME, 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(33, 30, 27);
  const nameLines = doc.splitTextToSize(product.name || product.productId || 'Névtelen termék', titleMaxWidth);
  doc.text(nameLines, 12, cursorY + 2);

  let metaY = cursorY + 2 + nameLines.length * 5.8 + 1;

  if (product.factoryCode) {
    doc.setFont(FONT_NAME, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(58, 93, 107);
    doc.text(`Gyári kód: ${product.factoryCode}`, 12, metaY);
    metaY += 5;
  }

  // Optional badges: Category, Kanban, Order
  const statusLines: string[] = [];
  if (product.category) statusLines.push(`Kategória: ${product.category}`);
  if (product.manufacturer) statusLines.push(`Gyártó: ${product.manufacturer}`);
  if (data.kanbanItem) {
    const kLabel = KANBAN_STATUS_CONFIG[data.kanbanItem.status]?.label || data.kanbanItem.status;
    statusLines.push(`Kanban: ${kLabel}${data.kanbanItem.note ? ` (${data.kanbanItem.note})` : ''}`);
  }
  if (data.orderItem) {
    const oLabel = ORDER_STATUS_CONFIG[data.orderItem.status]?.label || data.orderItem.status;
    const oDate =
      data.orderItem.status === 'ordered'
        ? data.orderItem.orderedAt || data.orderItem.recordedAt
        : data.orderItem.status === 'arrived'
        ? data.orderItem.arrivedAt || data.orderItem.recordedAt
        : data.orderItem.recordedAt;
    statusLines.push(`Megrendelés: ${oLabel}${oDate ? ` (${oDate})` : ''}`);
  }

  if (statusLines.length > 0) {
    doc.setFont(FONT_NAME, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(70, 70, 70);
    const badgeWrapped = doc.splitTextToSize(statusLines.join('   |   '), titleMaxWidth);
    doc.text(badgeWrapped, 12, metaY);
    metaY += badgeWrapped.length * 4.4;
  }

  // Place primary image in top-right box if loaded
  if (loadedImage) {
    const boxX = pageWidth - 12 - imageBoxSize;
    const boxY = cursorY - 1;
    doc.setDrawColor(219, 216, 213);
    doc.setFillColor(248, 249, 250);
    doc.roundedRect(boxX, boxY, imageBoxSize, imageBoxSize, 2, 2, 'FD');

    const pad = 1.5;
    const innerMax = imageBoxSize - pad * 2;
    const scale = Math.min(innerMax / loadedImage.width, innerMax / loadedImage.height);
    const drawW = loadedImage.width * scale;
    const drawH = loadedImage.height * scale;
    const imgX = boxX + (imageBoxSize - drawW) / 2;
    const imgY = boxY + (imageBoxSize - drawH) / 2;
    doc.addImage(loadedImage.dataUrl, loadedImage.format, imgX, imgY, drawW, drawH);

    cursorY = Math.max(metaY + 3, boxY + imageBoxSize + 5);
  } else {
    cursorY = metaY + 4;
  }

  // Core Technical Specifications Table
  const specRows: Array<[string, string, string, string]> = [];
  const rawPairs: Array<[string, string]> = [
    ['Termék ID', product.productId || '-'],
    ['Gyári kód', product.factoryCode || '-'],
    ['Kategória', product.category || '-'],
    ['Gyártó', product.manufacturer || '-'],
    ['Adagolás', product.feeding || '-'],
    ['Szigetelés típusa', product.insulationType || '-'],
    ['Szigetelésmegfogó', product.insulationGripperType || '-'],
    ['Konnektor típusa', product.connectorType || '-'],
    ['Saru típusa', product.terminalType || '-'],
    [
      'Pozíciók száma',
      product.positionsCount !== undefined && product.positionsCount !== null
        ? String(product.positionsCount)
        : '-'
    ],
    ['Alap lokáció', product.location || '-'],
    ['Dátum', product.date || '-']
  ];

  for (let i = 0; i < rawPairs.length; i += 2) {
    const left = rawPairs[i];
    const right = rawPairs[i + 1] || ['', ''];
    specRows.push([left[0], left[1], right[0], right[1]]);
  }

  cursorY = drawSectionHeader(doc, 'Műszaki paraméterek és alapadatok', '', cursorY, [58, 93, 107]);
  autoTable(doc, {
    startY: cursorY,
    margin: { left: 12, right: 12 },
    body: specRows,
    theme: 'grid',
    styles: {
      font: FONT_NAME,
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [33, 30, 27],
      lineColor: [219, 216, 213],
      lineWidth: 0.2
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [243, 246, 247], cellWidth: 32, textColor: [58, 93, 107] },
      1: { cellWidth: 61 },
      2: { fontStyle: 'bold', fillColor: [243, 246, 247], cellWidth: 32, textColor: [58, 93, 107] },
      3: { cellWidth: 61 }
    }
  });
  cursorY = getLastAutoTableY(doc, cursorY) + 4;

  if (product.description && product.description.trim()) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      body: [['Leírás', product.description.trim()]],
      theme: 'grid',
      styles: {
        font: FONT_NAME,
        fontSize: 8.2,
        cellPadding: 2.4,
        textColor: [33, 30, 27],
        lineColor: [219, 216, 213],
        lineWidth: 0.2
      },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: [243, 246, 247], cellWidth: 32, textColor: [58, 93, 107] },
        1: { cellWidth: 'auto' }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 5;
  } else {
    cursorY += 2;
  }

  // Helper to render standard relation table sections
  const renderRelationSection = (
    title: string,
    rows: ProductRelationPdfRow[],
    accentRgb: [number, number, number],
    mode: 'qty' | 'note'
  ) => {
    if (!rows || rows.length === 0) return;
    cursorY = drawSectionHeader(doc, title, `${rows.length} db kapcsolat`, cursorY, accentRgb);

    const head =
      mode === 'qty'
        ? [['#', 'Termék ID', 'Megnevezés', 'Gyári kód', 'Kategória', 'Kapcs. db', 'Készlet', 'Lokáció']]
        : [['#', 'Termék ID', 'Megnevezés', 'Gyári kód', 'Kategória', 'Megjegyzés', 'Készlet', 'Lokáció']];

    const body = rows.map((item, idx) => [
      String(idx + 1),
      item.id || item.product.productId || '-',
      item.product.name || '-',
      item.product.factoryCode || '-',
      item.product.category || '-',
      mode === 'qty' ? `${item.quantity || 1} db` : item.note || '-',
      `${item.stock} db`,
      (item.positions && item.positions.length > 0 ? item.positions.join(', ') : item.product.location) || '-'
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head,
      body,
      theme: 'striped',
      styles: {
        font: FONT_NAME,
        fontSize: 7.8,
        cellPadding: 2,
        textColor: [33, 30, 27],
        lineColor: [226, 224, 221]
      },
      headStyles: {
        font: FONT_NAME,
        fontStyle: 'bold',
        fontSize: 7.8,
        fillColor: [241, 245, 249],
        textColor: [33, 30, 27]
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 28, fontStyle: 'bold' },
        5: { cellWidth: mode === 'qty' ? 17 : 28, halign: mode === 'qty' ? 'center' : 'left' },
        6: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
        7: { cellWidth: 22 }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 6;
  };

  // Warehouse Positions
  if (data.activeWarehousePositions && data.activeWarehousePositions.length > 0) {
    cursorY = drawSectionHeader(
      doc,
      'Raktári pozíciók és aktuális készlet',
      `Összesen: ${data.totalStock} db`,
      cursorY,
      [15, 118, 110]
    );
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['#', 'Raktári pozíció', 'Készlet mennyiség']],
      body: data.activeWarehousePositions.map((pos, idx) => [
        String(idx + 1),
        pos.positionId,
        `${pos.quantity} db`
      ]),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 8, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [236, 253, 245], textColor: [6, 78, 59] },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        2: { cellWidth: 36, halign: 'right', fontStyle: 'bold' }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 6;
  }

  // All 6 Relation Sections
  renderRelationSection('Beépülő alkatrészek', data.components, [37, 99, 235], 'qty');
  renderRelationSection('Kapcsolódó Mérődobozok / Gyártandó termékek', data.meterBoxes, [217, 119, 6], 'qty');
  renderRelationSection('Konnektor <-> Saru kapcsolatok', data.connectorTerminals, [13, 148, 136], 'qty');
  renderRelationSection('Konnektor / Saru Ellenpárok', data.matingPairs, [79, 70, 229], 'qty');

  if (data.terminalFejek && data.terminalFejek.length > 0) {
    cursorY = drawSectionHeader(
      doc,
      'Saru <-> Saruzófej kapcsolatok',
      `${data.terminalFejek.length} db kapcsolat`,
      cursorY,
      [234, 88, 12]
    );
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['#', 'Termék ID', 'Megnevezés', 'Gyári kód', 'Kategória', 'Forrás', 'Db', 'Készlet']],
      body: data.terminalFejek.map((item, idx) => [
        String(idx + 1),
        item.relatedProductId,
        item.relatedProduct?.name || '-',
        item.relatedProduct?.factoryCode || '-',
        item.relatedProduct?.category || '-',
        item.source === 'crimp_auto' ? 'Krimpelési tábla' : 'Kézi / DB',
        `${item.quantity || 1} db`,
        `${item.stock} db`
      ]),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 7.8, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [255, 247, 237], textColor: [124, 45, 18] },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 28, fontStyle: 'bold' },
        6: { cellWidth: 14, halign: 'center' },
        7: { cellWidth: 16, halign: 'right', fontStyle: 'bold' }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 6;
  }

  renderRelationSection('Hasonló / Helyettesítő termékek', data.similars, [126, 34, 206], 'note');

  // Notesz bejegyzések
  if (data.notes && data.notes.length > 0) {
    cursorY = drawSectionHeader(
      doc,
      'Notesz bejegyzések',
      `${data.notes.length} db bejegyzés`,
      cursorY,
      [250, 70, 70]
    );
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['Dátum', 'Címke', 'Név / Cím', 'Leírás / Megjegyzés', 'Hivatkozás']],
      body: data.notes.map((n) => [
        n.date || '-',
        n.nameChoice || '-',
        n.title || '-',
        n.description || '-',
        n.url || '-'
      ]),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 7.8, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [254, 242, 242], textColor: [153, 27, 27] },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 26, fontStyle: 'bold' },
        2: { cellWidth: 34, fontStyle: 'bold' },
        4: { cellWidth: 36 }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 6;
  }

  // Karbantartási előzmények
  if (data.maintenances && data.maintenances.length > 0) {
    cursorY = drawSectionHeader(
      doc,
      'Karbantartási előzmények',
      `${data.maintenances.length} db bejegyzés`,
      cursorY,
      [120, 53, 15]
    );
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['Dátum', 'Státusz', 'Leírás', 'Csere alkatrész']],
      body: data.maintenances.map((m) => [
        m.date || '-',
        m.status || '-',
        m.description || '-',
        m.changeItem ? `${m.changeItem}${m.changeItemName ? ` (${m.changeItemName})` : ''}` : '-'
      ]),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 7.8, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [254, 243, 199], textColor: [120, 53, 15] },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 20, fontStyle: 'bold' }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 6;
  }

  // Legutóbbi készletmozgások (max 30 sor)
  if (data.transactions && data.transactions.length > 0) {
    const recentTx = data.transactions.slice(0, 30);
    cursorY = drawSectionHeader(
      doc,
      'Raktári készletmozgások',
      data.transactions.length > 30
        ? `Legutóbbi 30 / ${data.transactions.length} mozgás`
        : `${recentTx.length} db mozgás`,
      cursorY,
      [71, 85, 105]
    );
    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['Dátum', 'Pozíció', 'Mennyiség', 'Megjegyzés']],
      body: recentTx.map((tx) => [
        tx.date || '-',
        tx.positionId || '-',
        `${tx.quantity > 0 ? `+${tx.quantity}` : tx.quantity} db`,
        tx.note || '-'
      ]),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 7.8, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 26 },
        1: { cellWidth: 34, fontStyle: 'bold' },
        2: { cellWidth: 24, halign: 'right', fontStyle: 'bold' }
      }
    });
  }

  applyPdfFooters(doc, `Termék Adatlap: ${product.productId}`);
  const safeId = sanitizePdfFilename(product.productId || product.name || 'termek');
  doc.save(`Termek_Adatlap_${safeId}.pdf`);
}

// ============================================================================
// 2. SEARCH RESULTS LIST PDF EXPORT (ProductListView)
// ============================================================================

export interface SearchResultsPdfItem {
  product: Product;
  effectiveStock: number;
  positions: string[];
  kanbanLabel?: string;
  orderLabel?: string;
}

export interface SearchResultsPdfData {
  items: SearchResultsPdfItem[];
  totalCatalogCount: number;
  searchTerm: string;
  activeFilterLabels: string[];
  sortLabel: string;
}

export async function exportSearchResultsToPdf(data: SearchResultsPdfData): Promise<void> {
  const doc = await createHungarianPdf('landscape');
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header Banner
  doc.setFillColor(58, 93, 107);
  doc.rect(0, 0, pageWidth, 20, 'F');

  doc.setFont(FONT_NAME, 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('TERMÉK KERESÉSI EREDMÉNYEK', 12, 9.5);

  doc.setFont(FONT_NAME, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(121, 182, 184);
  doc.text(
    `Találatok száma: ${data.items.length} db / ${data.totalCatalogCount} db termék   |   Rendezés: ${data.sortLabel}`,
    12,
    15.5
  );

  doc.setFont(FONT_NAME, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(235, 240, 243);
  doc.text(`Készült: ${formatDateNowHu()}`, pageWidth - 12, 12.5, { align: 'right' });

  let cursorY = 25;

  // Active Filters Box
  const filterParts: string[] = [];
  if (data.searchTerm.trim()) {
    filterParts.push(`Keresőszó: "${data.searchTerm.trim()}"`);
  }
  data.activeFilterLabels.forEach((lbl) => filterParts.push(lbl));

  if (filterParts.length > 0) {
    const filterText = `Aktív szűrők: ${filterParts.join('  |  ')}`;
    doc.setFont(FONT_NAME, 'normal');
    doc.setFontSize(8.5);
    const wrapped = doc.splitTextToSize(filterText, pageWidth - 30);
    const boxHeight = wrapped.length * 4.5 + 4;

    doc.setFillColor(243, 246, 247);
    doc.setDrawColor(200, 212, 217);
    doc.roundedRect(12, cursorY, pageWidth - 24, boxHeight, 1.5, 1.5, 'FD');

    doc.setTextColor(33, 30, 27);
    doc.text(wrapped, 15, cursorY + 4.8);
    cursorY += boxHeight + 4;
  } else {
    doc.setFont(FONT_NAME, 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 100, 100);
    doc.text('Szűrő nincs beállítva (teljes szűretlen lista).', 12, cursorY + 3);
    cursorY += 7;
  }

  const totalStockSum = data.items.reduce((sum, item) => sum + (item.effectiveStock || 0), 0);

  autoTable(doc, {
    startY: cursorY,
    margin: { left: 12, right: 12 },
    head: [[
      '#',
      'Termék ID',
      'Megnevezés',
      'Gyári kód',
      'Kategória',
      'Gyártó',
      'Készlet',
      'Lokáció / Pozíció',
      'Kanban / Megrendelés'
    ]],
    body: data.items.map((item, idx) => {
      const p = item.product;
      const loc =
        item.positions.length > 0
          ? item.positions.join(', ')
          : p.location || '-';
      const statuses: string[] = [];
      if (item.kanbanLabel) statuses.push(`Kanban: ${item.kanbanLabel}`);
      if (item.orderLabel) statuses.push(`Rendelés: ${item.orderLabel}`);

      return [
        String(idx + 1),
        p.productId || '-',
        p.name || '-',
        p.factoryCode || '-',
        p.category || '-',
        p.manufacturer || '-',
        `${item.effectiveStock} db`,
        loc,
        statuses.join(' | ') || '-'
      ];
    }),
    foot: [[
      '',
      'Összesen:',
      `${data.items.length} tétel`,
      '',
      '',
      '',
      `${totalStockSum} db`,
      '',
      ''
    ]],
    theme: 'striped',
    styles: {
      font: FONT_NAME,
      fontSize: 7.8,
      cellPadding: 2.1,
      textColor: [33, 30, 27],
      lineColor: [226, 224, 221]
    },
    headStyles: {
      font: FONT_NAME,
      fontStyle: 'bold',
      fontSize: 8,
      fillColor: [58, 93, 107],
      textColor: [255, 255, 255]
    },
    footStyles: {
      font: FONT_NAME,
      fontStyle: 'bold',
      fontSize: 8,
      fillColor: [241, 245, 249],
      textColor: [33, 30, 27]
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 32, fontStyle: 'bold' },
      2: { cellWidth: 56 },
      3: { cellWidth: 28 },
      4: { cellWidth: 28 },
      5: { cellWidth: 26 },
      6: { cellWidth: 19, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 30 },
      8: { cellWidth: 'auto' }
    }
  });

  applyPdfFooters(doc, `Keresési Eredmények (${data.items.length} találat)`);
  doc.save(`Keresesi_Eredmeny_${formatDateIsoShort()}.pdf`);
}

// ============================================================================
// 3. METERBOX FINDER SEARCH RESULTS PDF EXPORT
// ============================================================================

export interface MeterBoxSearchPdfData {
  selectedProduct?: Product | null;
  requirements: SelectedConnectorReq[];
  singleMatches: MeterBoxMatchResult[];
  combinations: MeterBoxCombinationResult[];
  filterSummary: string;
}

const MATCH_TYPE_HU: Record<'FULL' | 'QUANTITY_MISMATCH' | 'PARTIAL', string> = {
  FULL: 'Teljes egyezés',
  QUANTITY_MISMATCH: 'Eltérő darabszám',
  PARTIAL: 'Részleges egyezés'
};

export async function exportMeterBoxSearchResultsToPdf(data: MeterBoxSearchPdfData): Promise<void> {
  const doc = await createHungarianPdf('portrait');
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(180, 83, 9); // Amber dark header
  doc.rect(0, 0, pageWidth, 21, 'F');

  doc.setFont(FONT_NAME, 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(255, 255, 255);
  doc.text('MÉRŐDOBOZ KERESŐ — TALÁLATI JELENTÉS', 12, 9.5);

  doc.setFont(FONT_NAME, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(254, 243, 199);
  const subtitle = data.selectedProduct
    ? `Keresett termék: ${data.selectedProduct.productId} — ${data.selectedProduct.name}`
    : `Egyedi konnektor összeállítás (${data.requirements.length} típus)`;
  doc.text(subtitle, 12, 16);
  doc.text(formatDateNowHu(), pageWidth - 12, 16, { align: 'right' });

  let cursorY = 26;

  // Searched Connector Requirements Table
  cursorY = drawSectionHeader(
    doc,
    'Keresési feltételek (Kívánt konnektorok és ellenpárok)',
    `${data.requirements.length} db konnektor`,
    cursorY,
    [58, 93, 107]
  );

  autoTable(doc, {
    startY: cursorY,
    margin: { left: 12, right: 12 },
    head: [['#', 'Konnektor ID', 'Megnevezés', 'Elvárt db', 'Ismert ellenpárok']],
    body: data.requirements.map((req, idx) => [
      String(idx + 1),
      req.connectorId,
      req.product?.name || '-',
      `${req.requiredQty} db`,
      req.matingPairIds.length > 0 ? req.matingPairIds.join(', ') : 'Nincs rögzített ellenpár'
    ]),
    theme: 'striped',
    styles: { font: FONT_NAME, fontSize: 7.8, cellPadding: 2, textColor: [33, 30, 27] },
    headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [33, 30, 27] },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 30, fontStyle: 'bold' },
      3: { cellWidth: 18, halign: 'center', fontStyle: 'bold' }
    }
  });
  cursorY = getLastAutoTableY(doc, cursorY) + 4;

  if (data.filterSummary) {
    doc.setFont(FONT_NAME, 'italic');
    doc.setFontSize(8);
    doc.setTextColor(90, 90, 90);
    doc.text(`Szűrő állapot: ${data.filterSummary}`, 12, cursorY + 2);
    cursorY += 6;
  }

  // Single MeterBoxes Section
  if (data.singleMatches.length > 0) {
    cursorY = drawSectionHeader(
      doc,
      'Egyedi Mérődoboz találatok (1 doboz)',
      `${data.singleMatches.length} db találat`,
      cursorY,
      [217, 119, 6]
    );

    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['#', 'Mérődoboz ID', 'Megnevezés / Kód', 'Státusz', 'Fedés', 'Készlet / Lokáció', 'Részletes bontás']],
      body: data.singleMatches.map((m, idx) => {
        const bText = m.breakdown
          .map(
            (b) =>
              `${b.sourceConnectorId} (${b.requiredQty}db): ${
                b.isMatingPairPresent
                  ? `${b.matchedMatingPairId} [${b.availableQtyInBox}db]`
                  : 'Hiányzik'
              }`
          )
          .join('\n');

        return [
          String(idx + 1),
          m.meterBox.productId,
          `${m.meterBox.name}${m.meterBox.factoryCode ? ` (${m.meterBox.factoryCode})` : ''}`,
          MATCH_TYPE_HU[m.matchType] || m.matchType,
          `${m.matchedCount}/${m.totalRequired}`,
          `${m.meterBox.stockQuantity ?? 0} db${m.meterBox.location ? `\n${m.meterBox.location}` : ''}`,
          bText
        ];
      }),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 7.4, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [254, 243, 199], textColor: [120, 53, 15] },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 26, fontStyle: 'bold' },
        3: { cellWidth: 22, fontStyle: 'bold' },
        4: { cellWidth: 12, halign: 'center' },
        5: { cellWidth: 22 }
      }
    });
    cursorY = getLastAutoTableY(doc, cursorY) + 6;
  }

  // Combination Results Section
  if (data.combinations.length > 0) {
    cursorY = drawSectionHeader(
      doc,
      'Több Mérődobozos Kombinációk (X + Y + ...)',
      `${data.combinations.length} db kombináció`,
      cursorY,
      [109, 40, 217]
    );

    autoTable(doc, {
      startY: cursorY,
      margin: { left: 12, right: 12 },
      head: [['#', 'Mérődoboz Kombináció', 'Státusz', 'Fedés', 'Konnektorok és dobozok bontása']],
      body: data.combinations.map((combo, idx) => {
        const bText = combo.breakdown
          .map((b) => {
            const parts = b.contributions
              .map((c) => `${c.meterBoxId}: ${c.providedQty}db (${c.matchedMatingPairId})`)
              .join(' + ');
            return `${b.sourceConnectorId} [${b.totalAvailableQty}/${b.requiredQty}db]: ${parts || 'Nincs fedés'}`;
          })
          .join('\n');

        return [
          String(idx + 1),
          `${combo.titleFormula}\n(${combo.boxes.length} doboz)`,
          MATCH_TYPE_HU[combo.matchType] || combo.matchType,
          `${combo.coveredCount}/${combo.totalRequired}`,
          bText
        ];
      }),
      theme: 'striped',
      styles: { font: FONT_NAME, fontSize: 7.4, cellPadding: 2, textColor: [33, 30, 27] },
      headStyles: { font: FONT_NAME, fontStyle: 'bold', fillColor: [243, 232, 255], textColor: [88, 28, 135] },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 46, fontStyle: 'bold' },
        2: { cellWidth: 23, fontStyle: 'bold' },
        3: { cellWidth: 12, halign: 'center' }
      }
    });
  }

  applyPdfFooters(doc, 'Mérődoboz Kereső Jelentés');
  doc.save(`Merodoboz_Kereses_${formatDateIsoShort()}.pdf`);
}

// ============================================================================
// 4. SINGLE IMAGE ONLY PDF EXPORT
// ============================================================================

function printSingleImageAsPdfFallback(rawUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const normalized = rawUrl.startsWith('data:') ? rawUrl : normalizeImageUrl(rawUrl.trim());
    if (!normalized) {
      resolve(false);
      return;
    }

    const existing = document.getElementById('single-image-print-root');
    if (existing) existing.remove();

    const container = document.createElement('div');
    container.id = 'single-image-print-root';

    const img = document.createElement('img');
    img.src = normalized;
    img.alt = 'Kép PDF nyomtatás';
    container.appendChild(img);
    document.body.appendChild(container);
    document.body.classList.add('printing-single-image');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing-single-image');
      container.remove();
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 60000);

    const triggerPrint = () => {
      try {
        window.print();
        resolve(true);
      } catch {
        cleanup();
        resolve(false);
      }
    };

    if (img.complete) {
      setTimeout(triggerPrint, 80);
    } else {
      img.onload = () => setTimeout(triggerPrint, 80);
      img.onerror = () => {
        cleanup();
        resolve(false);
      };
    }
  });
}

export async function exportSingleImageToPdf(
  imageUrl: string,
  suggestedName = 'termek_kep'
): Promise<{ ok: boolean; errorMessage?: string }> {
  const loaded = await tryLoadImageAsDataUrl(imageUrl, 2200);
  if (loaded) {
    const orientation: 'portrait' | 'landscape' = loaded.width > loaded.height ? 'landscape' : 'portrait';
    const doc = new jsPDF({
      orientation,
      unit: 'mm',
      format: 'a4',
      compress: true
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 8;
    const maxW = pageWidth - margin * 2;
    const maxH = pageHeight - margin * 2;

    const scale = Math.min(maxW / loaded.width, maxH / loaded.height);
    const drawW = loaded.width * scale;
    const drawH = loaded.height * scale;
    const x = (pageWidth - drawW) / 2;
    const y = (pageHeight - drawH) / 2;

    doc.addImage(loaded.dataUrl, loaded.format, x, y, drawW, drawH);

    const safeName = sanitizePdfFilename(suggestedName || 'kep') || 'kep';
    doc.save(`${safeName}.pdf`);
    return { ok: true };
  }

  // Fallback: print-only view containing ONLY the image (saves as PDF via browser dialog even for cookie-protected images)
  const printed = await printSingleImageAsPdfFallback(imageUrl);
  if (printed) {
    return { ok: true };
  }

  return {
    ok: false,
    errorMessage: 'A kép nem exportálható PDF-be erről a forrásról.'
  };
}

