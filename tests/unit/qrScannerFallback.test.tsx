import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QrScannerModal } from '@/features/remote/QrScannerModal';

function makeMockStream(): MediaStream {
  const stop = vi.fn();
  return {
    getTracks: () => [{ stop }],
  } as unknown as MediaStream;
}

describe('QrScannerModal cross-browser camera fallback', () => {
  const originalBarcodeDetector = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;

  beforeEach(() => {
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (originalBarcodeDetector !== undefined) {
      (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = originalBarcodeDetector;
    } else {
      delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    }
  });

  it('starts live camera via getUserMedia even when BarcodeDetector is unavailable and falls back on OverconstrainedError', async () => {
    const mockStream = makeMockStream();
    const getUserMediaMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Constraint not satisfied'), { name: 'OverconstrainedError' }))
      .mockResolvedValueOnce(mockStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    const onCredentialsDetected = vi.fn();
    render(
      <QrScannerModal
        open
        onClose={vi.fn()}
        onCredentialsDetected={onCredentialsDetected}
      />,
    );

    await waitFor(() => {
      expect(getUserMediaMock).toHaveBeenCalledTimes(2);
    });
    expect(getUserMediaMock).toHaveBeenNthCalledWith(1, {
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    expect(getUserMediaMock).toHaveBeenNthCalledWith(2, {
      video: true,
      audio: false,
    });

    await waitFor(() => {
      expect(screen.queryByText(/camera scanner unavailable/i)).not.toBeInTheDocument();
    });
  });

  it('shows Retry camera button when permission is denied and still extracts pasted join links', async () => {
    const user = userEvent.setup();
    const getUserMediaMock = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    const onCredentialsDetected = vi.fn();
    const onClose = vi.fn();
    render(
      <QrScannerModal
        open
        onClose={onClose}
        onCredentialsDetected={onCredentialsDetected}
      />,
    );

    expect(await screen.findByText(/camera permission was blocked/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry camera/i })).toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/or paste a scanned qr link/i),
      'https://ezoke.example.com/join?room=K7M9P2X4&t=secretToken',
    );
    await user.click(screen.getByRole('button', { name: /extract/i }));

    expect(onCredentialsDetected).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: 'K7M9P2X4', joinSecret: 'secretToken' }),
    );
    expect(onClose).toHaveBeenCalled();
  });
});
