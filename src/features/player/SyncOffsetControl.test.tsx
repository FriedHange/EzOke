import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usePlayerStore } from '@/store/playerStore';
import type { Track } from '@/types/track';
import { SyncOffsetControl } from './SyncOffsetControl';

afterEach(() => {
  cleanup();
});

const SAMPLE_TRACK: Track = {
  id: 'local-1',
  songCode: '10001',
  sourceType: 'local-audio',
  title: 'Test Track',
  artist: 'Test Artist',
  durationMs: 180000,
  syncOffsetMs: 0,
  isFavorite: false,
  createdAt: 1000,
};

describe('SyncOffsetControl', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      activeTrack: SAMPLE_TRACK,
      syncOffsetMs: 0,
    });
  });

  it('increments, decrements, and resets syncOffsetMs in playerStore', async () => {
    const user = userEvent.setup();
    render(<SyncOffsetControl />);

    expect(screen.getByText('0ms')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advance lyrics by 100ms' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(100);
    expect(screen.getByText('+100ms')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advance lyrics by 500ms' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(600);
    expect(screen.getByText('+600ms')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delay lyrics by 500ms' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(100);

    await user.click(screen.getByRole('button', { name: 'Delay lyrics by 100ms' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Advance lyrics by 100ms' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(100);

    await user.click(screen.getByRole('button', { name: 'Reset lyric sync offset to 0ms' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(0);
    expect(screen.getByText('0ms')).toBeInTheDocument();

    // Verify large 10s+ offsets via +/-2s buttons and 60s clamp
    for (let i = 0; i < 6; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Delay lyrics by 2 seconds' }));
    }
    expect(usePlayerStore.getState().syncOffsetMs).toBe(-12000);
    expect(screen.getByText('-12000ms')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advance lyrics by 2 seconds' }));
    expect(usePlayerStore.getState().syncOffsetMs).toBe(-10000);
  });
});
