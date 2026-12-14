import jsQR from 'jsqr';

export interface DetectedBarcodeLike {
  rawValue?: string;
}

export interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcodeLike[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

const MAX_VIDEO_DECODE_DIM = 640;
const MAX_IMAGE_DECODE_DIM = 1024;

export function getNativeBarcodeDetector(): BarcodeDetectorLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (typeof ctor !== 'function') {
    return null;
  }
  try {
    return new ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function decodeCanvasWithJsQr(
  canvas: HTMLCanvasElement,
  inversionAttempts: 'dontInvert' | 'attemptBoth',
): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
    return null;
  }
  try {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts,
    });
    return decoded?.data?.trim() || null;
  } catch {
    return null;
  }
}

function computeScaledSize(
  width: number,
  height: number,
  maxDim: number,
): { width: number; height: number } {
  const maxSide = Math.max(width, height);
  if (maxSide <= maxDim || maxSide <= 0) {
    return { width, height };
  }
  const scale = maxDim / maxSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function decodeQrFromVideo(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  nativeDetector: BarcodeDetectorLike | null,
): Promise<string | null> {
  if (nativeDetector) {
    try {
      const codes = await nativeDetector.detect(video);
      for (const code of codes) {
        if (code.rawValue?.trim()) {
          return code.rawValue.trim();
        }
      }
    } catch {
      // Fall through to pure-JS decoder
    }
  }

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) {
    return null;
  }

  const scaled = computeScaledSize(vw, vh, MAX_VIDEO_DECODE_DIM);
  if (canvas.width !== scaled.width) {
    canvas.width = scaled.width;
  }
  if (canvas.height !== scaled.height) {
    canvas.height = scaled.height;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }
  ctx.drawImage(video, 0, 0, scaled.width, scaled.height);
  return decodeCanvasWithJsQr(canvas, 'dontInvert');
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode selected image.'));
    };
    img.src = url;
  });
}

export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const nativeDetector = getNativeBarcodeDetector();
  if (nativeDetector && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const codes = await nativeDetector.detect(bitmap);
        for (const code of codes) {
          if (code.rawValue?.trim()) {
            return code.rawValue.trim();
          }
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to canvas + jsQR
    }
  }

  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }

  const img = await loadImageFromFile(file);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w <= 0 || h <= 0) {
    return null;
  }

  const scaled = computeScaledSize(w, h, MAX_IMAGE_DECODE_DIM);
  const canvas = document.createElement('canvas');
  canvas.width = scaled.width;
  canvas.height = scaled.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }
  ctx.drawImage(img, 0, 0, scaled.width, scaled.height);
  return decodeCanvasWithJsQr(canvas, 'attemptBoth');
}
