import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayerStore } from '@/store/playerStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { Track } from '@/types/track';
import { AudioFxPanel } from './AudioFxPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LOCAL_TRACK: Track = {
  id: 'local-dsp-1',
  songCode: '10001',
  sourceType: 'local-audio',
  title: 'Local Instrumental',
  artist: 'Studio Band',
  durationMs: 180000,
  syncOffsetMs: 0,
  isFavorite: false,
  createdAt: 1000,
};

const YOUTUBE_TRACK: Track = {
  id: 'yt:abc123',
  songCode: '10002',
  sourceType: 'youtube-video',
  title: 'YouTube Karaoke',
  artist: 'Channel',
  youtubeVideoId: 'abc123',
  durationMs: 180000,
  syncOffsetMs: 0,
  isFavorite: false,
  createdAt: 1000,
};

describe('AudioFxPanel', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      audioFx: {
        musicGain: 1,
        micEnabled: false,
        micGain: 1,
        reverbEnabled: false,
        reverbMix: 0.2,
      },
      audioFxError: null,
    });
  });

  it('toggles live mic monitoring, exposes music gain, and shows headphone feedback notice for local tracks', async () => {
    const user = userEvent.setup();
    const updateSpy = vi.fn().mockResolvedValue(undefined);
    usePlayerStore.setState({ activeTrack: LOCAL_TRACK, supportsAudioDsp: true });
    useSettingsStore.setState({ updateAudioFx: updateSpy });

    render(<AudioFxPanel />);

    expect(screen.getByText('Local DSP active')).toBeInTheDocument();
    expect(screen.getByText(/Wear headphones/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Music gain')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Vocal reduction/i })).toBeNull();
    expect(screen.queryByLabelText('Lead singer level')).toBeNull();

    const micSwitch = screen.getByRole('switch', { name: /Live mic monitoring/i });
    expect(micSwitch).toBeEnabled();

    await user.click(micSwitch);
    expect(updateSpy).toHaveBeenCalledWith({ micEnabled: true });
  });

  it('disables local DSP controls and explains YouTube isolation when supportsAudioDsp is false', () => {
    usePlayerStore.setState({ activeTrack: YOUTUBE_TRACK, supportsAudioDsp: false });

    render(<AudioFxPanel />);

    expect(screen.getByText('YouTube isolated')).toBeInTheDocument();
    expect(
      screen.getByText(/Audio FX and mic monitoring apply to local audio and video files only/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Music gain')).toBeDisabled();
    expect(screen.getByRole('switch', { name: /Live mic monitoring/i })).toBeDisabled();
  });

  it('renders MIDI key/tempo/guide-melody and dual-stem guide vocal controls when applicable', async () => {
    const user = userEvent.setup();
    const nudgeKeySpy = vi.fn();
    usePlayerStore.setState({
      activeTrack: {
        ...LOCAL_TRACK,
        id: 'midi-1',
        sourceType: 'local-midi-kar',
        guideVocalBlobKey: 'vocal-1',
      },
      supportsAudioDsp: true,
      keyShift: 0,
      tempoRate: 1,
      guideMelodyEnabled: true,
      guideVocalLevel: 0.5,
      nudgeKeyShift: nudgeKeySpy,
    });

    render(<AudioFxPanel />);

    expect(screen.getByLabelText('Guide vocal level')).toBeInTheDocument();
    expect(screen.getByLabelText('MIDI tempo')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Guide melody/i })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Raise key by 1 semitone' }));
    expect(nudgeKeySpy).toHaveBeenCalledWith(1);
  });
});
