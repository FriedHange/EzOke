import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertCircle, Camera, ImageUp, Link2, QrCode, RefreshCw } from 'lucide-react';
import { Button, MobileBottomSheet } from '@/components';
import {
  decodeQrFromImageFile,
  decodeQrFromVideo,
  getNativeBarcodeDetector,
} from '@/core/sync/qrDecoder';
import {
  parseRoomJoinCredentials,
  type ParsedRoomCredentials,
} from '@/core/sync/qrJoinParser';

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onCredentialsDetected: (credentials: ParsedRoomCredentials) => void;
}

const FRAME_SCAN_INTERVAL_MS = 120;

function getInitialCameraError(): string | null {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Camera access requires HTTPS. Open the deployed HTTPS link or paste the Host join link below.';
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'Camera access is unavailable on this device. Use "Scan QR from photo" or paste the join link below.';
  }
  return null;
}

function formatCameraError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: string }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Camera permission was blocked. Allow camera access in browser site settings and tap Retry camera.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No camera hardware was detected on this device. Scan a screenshot or paste the join link below.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Camera is currently in use by another app or tab. Close it and tap Retry camera.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not start camera. Allow camera access or paste the join link below.';
}

async function openCameraStream(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
  } catch (err) {
    const name =
      err && typeof err === 'object' && 'name' in err ? String((err as { name?: string }).name) : '';
    if (name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'ConstraintNotSatisfiedError') {
      return navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
    throw err;
  }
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
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningRef = useRef(false);
  const lastScanAtRef = useRef(0);

  const [cameraAttempt, setCameraAttempt] = useState(0);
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
    const initialErr = getInitialCameraError();
    if (initialErr) {
      return;
    }

    let cancelled = false;
    const nativeDetector = getNativeBarcodeDetector();
    if (!scanCanvasRef.current && typeof document !== 'undefined') {
      scanCanvasRef.current = document.createElement('canvas');
    }

    const startCamera = async () => {
      try {
        const stream = await openCameraStream();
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
          if (cancelled || !scanningRef.current || !videoRef.current || !scanCanvasRef.current) {
            return;
          }
          const now = Date.now();
          if (
            now - lastScanAtRef.current >= FRAME_SCAN_INTERVAL_MS &&
            videoRef.current.readyState >= 2
          ) {
            lastScanAtRef.current = now;
            try {
              const rawValue = await decodeQrFromVideo(
                videoRef.current,
                scanCanvasRef.current,
                nativeDetector,
              );
              if (rawValue && handleDecodedValue(rawValue)) {
                return;
              }
            } catch {
              // Ignore transient frame decode errors
            }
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
          setCameraActive(false);
          setCameraError(formatCameraError(err));
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      cleanupHardware();
    };
  }, [cameraAttempt, cleanupHardware, handleDecodedValue]);

  const handleRetryCamera = () => {
    cleanupHardware();
    setCameraError(getInitialCameraError());
    setCameraAttempt((prev) => prev + 1);
  };

  const handleScanImageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    try {
      const decoded = await decodeQrFromImageFile(file);
      if (decoded && handleDecodedValue(decoded)) {
        return;
      }
      setPasteError('No valid EzOke Room QR code was found in that image.');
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
            className={
              cameraActive
                ? 'h-full w-full object-cover'
                : 'absolute inset-0 h-full w-full opacity-0 pointer-events-none'
            }
          />
          {cameraActive && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-accent/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
            />
          )}
          {!cameraActive && (
            <div className="relative z-10 p-5 text-center flex flex-col items-center gap-2.5">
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
              {cameraError && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleRetryCamera}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  className="min-h-11 mt-1"
                >
                  Retry camera
                </Button>
              )}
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
