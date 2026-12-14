import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertCircle, Camera, ImageUp, Link2, QrCode } from 'lucide-react';
import { Button, MobileBottomSheet } from '@/components';
import {
  parseRoomJoinCredentials,
  type ParsedRoomCredentials,
} from '@/core/sync/qrJoinParser';

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

function getBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onCredentialsDetected: (credentials: ParsedRoomCredentials) => void;
}

function getInitialCameraError(): string | null {
  if (!getBarcodeDetectorCtor()) {
    return 'Live QR camera scanning is not supported in this browser. Paste the Host join link below to strip the URL and join.';
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'Camera access is unavailable on this device. Paste the Host join link below instead.';
  }
  return null;
}

export function QrScannerModal({ open, onClose, onCredentialsDetected }: QrScannerModalProps) {
  if (!open) {
    return null;
  }

  return <QrScannerModalContent onClose={onClose} onCredentialsDetected={onCredentialsDetected} />;
}

function QrScannerModalContent({
  onClose,
  onCredentialsDetected,
}: Omit<QrScannerModalProps, 'open'>) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningRef = useRef(false);

  const [cameraError, setCameraError] = useState<string | null>(() => getInitialCameraError());
  const [cameraActive, setCameraActive] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);

  const cleanupHardware = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    scanningRef.current = false;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    cleanupHardware();
    setCameraActive(false);
  }, [cleanupHardware]);

  const handleDecodedValue = useCallback(
    (rawValue: string): boolean => {
      const parsed = parseRoomJoinCredentials(rawValue);
      if (!parsed) {
        return false;
      }
      stopCamera();
      onCredentialsDetected(parsed);
      onClose();
      return true;
    },
    [onClose, onCredentialsDetected, stopCamera],
  );

  useEffect(() => {
    const DetectorCtor = getBarcodeDetectorCtor();
    if (
      !DetectorCtor ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return;
    }

    let cancelled = false;
    const detector = new DetectorCtor({ formats: ['qr_code'] });

    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        setCameraError(null);
        scanningRef.current = true;

        const scanFrame = async () => {
          if (cancelled || !scanningRef.current || !videoRef.current) {
            return;
          }
          try {
            if (videoRef.current.readyState >= 2) {
              const codes = await detector.detect(videoRef.current);
              for (const code of codes) {
                if (code.rawValue && handleDecodedValue(code.rawValue)) {
                  return;
                }
              }
            }
          } catch {
            // Ignore transient frame decode errors
          }
          if (!cancelled && scanningRef.current) {
            rafRef.current = window.requestAnimationFrame(() => {
              void scanFrame();
            });
          }
        };

        rafRef.current = window.requestAnimationFrame(() => {
          void scanFrame();
        });
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error
              ? err.message
              : 'Camera permission denied. Allow camera access or paste the join link below.';
          setCameraError(message);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      cleanupHardware();
    };
  }, [cleanupHardware, handleDecodedValue]);

  const handleScanImageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const DetectorCtor = getBarcodeDetectorCtor();
    if (!DetectorCtor || typeof createImageBitmap !== 'function') {
      setPasteError('QR image scanning is not supported in this browser. Paste the join link below.');
      return;
    }

    try {
      const bitmap = await createImageBitmap(file);
      const detector = new DetectorCtor({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      bitmap.close();

      for (const code of codes) {
        if (code.rawValue && handleDecodedValue(code.rawValue)) {
          return;
        }
      }
      setPasteError('No valid KaraokeFlow Room QR code was found in that image.');
    } catch {
      setPasteError('Could not read QR code from the selected image.');
    }
  };

  const handlePasteSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasteError(null);
    if (!handleDecodedValue(pasteInput)) {
      setPasteError('Could not find a valid Room ID in that QR link or code.');
    }
  };

  return (
    <MobileBottomSheet
      open
      onClose={() => {
        stopCamera();
        onClose();
      }}
      title="Scan Room QR"
      description="Point your camera at the Host TV QR code. The link is stripped automatically so only your room credentials are used."
      size="md"
    >
      <div className="flex flex-col gap-4">
        {/* Live Camera Viewfinder */}
        <div className="relative overflow-hidden rounded-xl border border-seam bg-canvas aspect-square max-h-72 w-full flex items-center justify-center">
          <video
            ref={videoRef}
            muted
            playsInline
            className={cameraActive ? 'h-full w-full object-cover' : 'hidden'}
          />
          {cameraActive && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-accent/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
            />
          )}
          {!cameraActive && (
            <div className="p-5 text-center flex flex-col items-center gap-2.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-deck border border-seam text-accent">
                {cameraError ? (
                  <AlertCircle className="h-6 w-6 text-crimson" aria-hidden="true" />
                ) : (
                  <Camera className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <p className="text-sm font-medium text-ink">
                {cameraError ? 'Camera scanner unavailable' : 'Starting camera...'}
              </p>
              {cameraError && <p className="text-xs text-muted max-w-xs">{cameraError}</p>}
            </div>
          )}
        </div>

        {/* Scan from Screenshot / Photo */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(event) => void handleScanImageFile(event)}
          className="sr-only"
          aria-label="Scan QR code from photo"
        />
        <Button
          type="button"
          variant="secondary"
          fullWidth
          onClick={() => fileInputRef.current?.click()}
          leftIcon={<ImageUp className="h-4 w-4" aria-hidden="true" />}
          className="min-h-11"
        >
          Scan QR from photo
        </Button>

        {/* Paste QR Link Fallback */}
        <form
          onSubmit={handlePasteSubmit}
          className="rounded-xl border border-seam bg-chrome/60 p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <label htmlFor="kf-qr-paste-input" className="text-xs font-medium text-ink">
              Or paste a scanned QR link
            </label>
          </div>
          <div className="flex gap-2">
            <input
              id="kf-qr-paste-input"
              type="text"
              value={pasteInput}
              onChange={(event) => {
                setPasteInput(event.target.value);
                if (pasteError) setPasteError(null);
              }}
              placeholder="https://.../join?room=K7M9P2X4&t=..."
              className="flex-1 min-w-0 min-h-11 rounded-lg border border-seam bg-deck px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={!pasteInput.trim()}
              leftIcon={<QrCode className="h-4 w-4" aria-hidden="true" />}
              className="min-h-11 shrink-0"
            >
              Extract
            </Button>
          </div>
          {pasteError && (
            <p role="alert" className="text-xs text-crimson">
              {pasteError}
            </p>
          )}
        </form>
      </div>
    </MobileBottomSheet>
  );
}
