import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type { PrintPaperPreset } from './printFormatting';

export interface PdfPlacementResult {
  orientation: 'portrait' | 'landscape';
  pageWidthMm: number;
  pageHeightMm: number;
  marginMm: number;
  drawWidthMm: number;
  drawHeightMm: number;
  pageOffsetsMm: number[];
}

export function sanitizePdfFilename(raw: string, fallback = 'document'): string {
  const cleaned = raw
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '');
  return `${cleaned || fallback}.pdf`;
}

export function computePdfPagePlacement(params: {
  preset: PrintPaperPreset;
  imageWidthPx: number;
  imageHeightPx: number;
}): PdfPlacementResult {
  const safeW = Math.max(1, params.imageWidthPx);
  const safeH = Math.max(1, params.imageHeightPx);
  const aspectRatio = safeH / safeW;

  if (params.preset === 'thermal-80mm') {
    const pageWidthMm = 80;
    const marginMm = 3;
    const drawWidthMm = pageWidthMm - marginMm * 2;
    const drawHeightMm = drawWidthMm * aspectRatio;
    const pageHeightMm = Math.max(115, Math.ceil(drawHeightMm + marginMm * 2));
    return {
      orientation: 'portrait',
      pageWidthMm,
      pageHeightMm,
      marginMm,
      drawWidthMm,
      drawHeightMm,
      pageOffsetsMm: [marginMm],
    };
  }

  if (params.preset === 'cr80-portrait') {
    const pageWidthMm = 54;
    const pageHeightMm = 86;
    const marginMm = 1.5;
    const maxW = pageWidthMm - marginMm * 2;
    const maxH = pageHeightMm - marginMm * 2;
    let drawWidthMm = maxW;
    let drawHeightMm = drawWidthMm * aspectRatio;
    if (drawHeightMm > maxH) {
      drawHeightMm = maxH;
      drawWidthMm = drawHeightMm / aspectRatio;
    }
    return {
      orientation: 'portrait',
      pageWidthMm,
      pageHeightMm,
      marginMm,
      drawWidthMm,
      drawHeightMm,
      pageOffsetsMm: [marginMm],
    };
  }

  const isLandscape = params.preset === 'a4-landscape';
  const pageWidthMm = isLandscape ? 297 : 210;
  const pageHeightMm = isLandscape ? 210 : 297;
  const marginMm = 8;
  const printableW = pageWidthMm - marginMm * 2;
  const printableH = pageHeightMm - marginMm * 2;

  let drawWidthMm = printableW;
  let drawHeightMm = drawWidthMm * aspectRatio;

  // If the sheet is within 18% of fitting on a single A4 page, scale slightly down to avoid an orphaned 2nd page
  if (drawHeightMm > printableH && drawHeightMm <= printableH * 1.18) {
    const scale = printableH / drawHeightMm;
    drawHeightMm = printableH;
    drawWidthMm = drawWidthMm * scale;
  }

  const pageCount = Math.max(1, Math.ceil((drawHeightMm - 0.5) / printableH));
  const pageOffsetsMm = Array.from({ length: pageCount }, (_, i) => marginMm - i * printableH);

  return {
    orientation: isLandscape ? 'landscape' : 'portrait',
    pageWidthMm,
    pageHeightMm,
    marginMm,
    drawWidthMm,
    drawHeightMm,
    pageOffsetsMm,
  };
}

function getTargetCaptureWidthPx(preset: PrintPaperPreset): number {
  switch (preset) {
    case 'thermal-80mm':
      return 320;
    case 'cr80-portrait':
      return 340;
    case 'a4-landscape':
      return 1080;
    case 'a4-id-sheet':
    case 'a4-portrait':
    default:
      return 794;
  }
}

async function waitForImagesAndFonts(root: HTMLElement): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        window.setTimeout(done, 2500);
      });
    })
  );
}

function measureImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 794, height: img.naturalHeight || 1123 });
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

export async function downloadElementAsPdf(
  element: HTMLElement,
  options: {
    filename: string;
    preset: PrintPaperPreset;
  }
): Promise<string> {
  const targetWidthPx = getTargetCaptureWidthPx(options.preset);
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${targetWidthPx}px`;
  host.style.background = '#ffffff';
  host.style.color = '#0f172a';
  host.style.zIndex = '-1';
  host.style.pointerEvents = 'none';
  host.className = 'light';

  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.no-print').forEach((n) => n.remove());
  clone.style.width = `${targetWidthPx}px`;
  clone.style.maxWidth = `${targetWidthPx}px`;
  clone.style.margin = '0';
  clone.style.boxShadow = 'none';
  clone.style.borderRadius = '0';
  clone.style.border = 'none';
  clone.style.backgroundColor = '#ffffff';
  if (options.preset === 'thermal-80mm') {
    clone.style.padding = '8px';
  } else if (options.preset === 'cr80-portrait') {
    clone.style.padding = '2px';
  } else {
    clone.style.padding = '16px 20px';
  }

  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    await waitForImagesAndFonts(clone);
    await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

    const captureRatio =
      options.preset === 'thermal-80mm' || options.preset === 'cr80-portrait' ? 3 : 2;

    const captureTarget = async (target: HTMLElement): Promise<string> => {
      return await toJpeg(target, {
        pixelRatio: captureRatio,
        quality: 0.96,
        backgroundColor: '#ffffff',
        width: targetWidthPx,
        skipFonts: true,
        style: {
          margin: '0',
          background: '#ffffff',
        },
      });
    };

    const cr80Faces =
      options.preset === 'cr80-portrait'
        ? (Array.from(clone.querySelectorAll('.cr80-card-face')) as HTMLElement[])
        : [];

    if (options.preset === 'cr80-portrait' && cr80Faces.length >= 2) {
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [54, 86],
        compress: true,
      });

      for (let i = 0; i < cr80Faces.length; i += 1) {
        const faceClone = cr80Faces[i].cloneNode(true) as HTMLElement;
        faceClone.style.width = `${targetWidthPx}px`;
        faceClone.style.maxWidth = `${targetWidthPx}px`;
        faceClone.style.margin = '0';

        const faceHost = document.createElement('div');
        faceHost.style.width = `${targetWidthPx}px`;
        faceHost.style.background = '#ffffff';
        faceHost.style.padding = '2px';
        faceHost.appendChild(faceClone);
        host.innerHTML = '';
        host.appendChild(faceHost);

        await waitForImagesAndFonts(faceHost);
        await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

        const faceDataUrl = await captureTarget(faceHost);
        const { width: fW, height: fH } = await measureImageDimensions(faceDataUrl);
        const placement = computePdfPagePlacement({
          preset: 'cr80-portrait',
          imageWidthPx: fW,
          imageHeightPx: fH,
        });

        if (i > 0) {
          pdf.addPage([placement.pageWidthMm, placement.pageHeightMm], placement.orientation);
        }
        const xOffset = (placement.pageWidthMm - placement.drawWidthMm) / 2;
        const yOffset = (placement.pageHeightMm - placement.drawHeightMm) / 2;
        pdf.addImage(
          faceDataUrl,
          'JPEG',
          xOffset,
          yOffset,
          placement.drawWidthMm,
          placement.drawHeightMm,
          undefined,
          'FAST'
        );
      }

      const outName = sanitizePdfFilename(options.filename);
      pdf.save(outName);
      return outName;
    }

    const dataUrl = await captureTarget(clone);
    const { width: imgW, height: imgH } = await measureImageDimensions(dataUrl);
    const placement = computePdfPagePlacement({
      preset: options.preset,
      imageWidthPx: imgW,
      imageHeightPx: imgH,
    });

    const pdf = new jsPDF({
      orientation: placement.orientation,
      unit: 'mm',
      format: [placement.pageWidthMm, placement.pageHeightMm],
      compress: true,
    });

    const xOffset = (placement.pageWidthMm - placement.drawWidthMm) / 2;

    placement.pageOffsetsMm.forEach((yOffset, idx) => {
      if (idx > 0) {
        pdf.addPage([placement.pageWidthMm, placement.pageHeightMm], placement.orientation);
      }
      pdf.addImage(
        dataUrl,
        'JPEG',
        xOffset,
        yOffset,
        placement.drawWidthMm,
        placement.drawHeightMm,
        undefined,
        'FAST'
      );
    });

    const outName = sanitizePdfFilename(options.filename);
    pdf.save(outName);
    return outName;
  } finally {
    host.remove();
  }
}

export function printElementSafely(
  element: HTMLElement | null,
  options: {
    preset: PrintPaperPreset;
    title: string;
    dir?: 'ltr' | 'rtl';
    onBlockedPrintFallback?: (savedFilename: string) => void;
    onError?: () => void;
  }
): void {
  if (!element) {
    window.print();
    return;
  }

  let beforePrintFired = false;
  const onBeforePrint = () => {
    beforePrintFired = true;
  };
  window.addEventListener('beforeprint', onBeforePrint, { once: true });

  try {
    window.print();
  } catch {
    beforePrintFired = false;
  }

  window.setTimeout(() => {
    window.removeEventListener('beforeprint', onBeforePrint);
    if (!beforePrintFired) {
      // Sandboxed preview iframes block window.print() without firing beforeprint:
      // export a print-ready PDF immediately so the Print action never fails silently.
      void downloadElementAsPdf(element, {
        filename: options.title,
        preset: options.preset,
      })
        .then((saved) => {
          options.onBlockedPrintFallback?.(saved);
        })
        .catch(() => {
          options.onError?.();
        });
    }
  }, 400);
}
