import { describe, expect, it, vi } from 'vitest';
import { AudioPipeline } from '@/core/audio/AudioPipeline';
import {
  computeBackgroundTransforms,
  computeSongColorPalette,
  estimateLyricCadenceBpm,
  StageReactivityTracker,
} from '@/core/audio/stageReactivity';
import type { LyricsDocument } from '@/types/lyrics';

function makeLyricsDoc(lines: Array<{ timeMs: number; endTimeMs?: number; text: string }>): LyricsDocument {
  return {
    id: 'doc-tempo',
    title: 'Tempo Song',
    artist: 'Artist',
    isSynced: true,
    source: 'lrclib',
    updatedAt: 1000,
    lines,
  };
}

describe('stageReactivity & AudioPipeline AnalyserNode tap', () => {
  it('estimates faster cadence BPM for dense fast lyrics than sparse slow ballads and scales with tempoRate', () => {
    const slowDoc = makeLyricsDoc([
      { timeMs: 0, endTimeMs: 4000, text: 'Slow love song' },
      { timeMs: 4500, endTimeMs: 8500, text: 'Hold me close' },
    ]);
    const fastDoc = makeLyricsDoc([
      { timeMs: 0, endTimeMs: 2500, text: 'Run jump dance sing every word right now tonight' },
      { timeMs: 2600, endTimeMs: 5000, text: 'Keep moving with the rhythm never slow it down' },
    ]);

    const slowBpm = estimateLyricCadenceBpm(slowDoc, 0, 1);
    const fastBpm = estimateLyricCadenceBpm(fastDoc, 0, 1);
    expect(fastBpm).toBeGreaterThan(slowBpm);
    expect(estimateLyricCadenceBpm(fastDoc, 0, 1.25)).toBeGreaterThan(fastBpm);
  });

  it('tracks bass beat transients from AnalyserNode bins and decays smoothly when paused', () => {
    const tracker = new StageReactivityTracker();
    const quietBins = new Uint8Array(64).fill(10);
    const kickBins = new Uint8Array(64).fill(18);
    for (let i = 0; i <= 5; i += 1) {
      kickBins[i] = 220;
    }

    tracker.step(0.02, {
      isPlaying: true,
      nowMs: 100,
      frequencyBins: quietBins,
      cadence: { timeMs: 100, tempoRate: 1, lyricsDoc: null, activeLineIndex: -1 },
    });

    const hit = tracker.step(0.02, {
      isPlaying: true,
      nowMs: 520,
      frequencyBins: kickBins,
      cadence: { timeMs: 520, tempoRate: 1, lyricsDoc: null, activeLineIndex: -1 },
    });

    expect(hit.source).toBe('analyser');
    expect(hit.beatPulse).toBe(1);
    expect(hit.bass).toBeGreaterThan(0.35);

    const idle = tracker.step(0.05, {
      isPlaying: false,
      nowMs: 600,
      frequencyBins: null,
      cadence: { timeMs: 520, tempoRate: 1, lyricsDoc: null, activeLineIndex: -1 },
    });
    expect(idle.source).toBe('idle');
    expect(idle.beatPulse).toBeLessThan(1);

    const transformActive = computeBackgroundTransforms(hit, 2.5, false);
    expect(transformActive.motionTransform).toContain('translate3d(');
    expect(transformActive.motionTransform).not.toContain('rotate(');
    expect(transformActive.primaryAuraOpacity).toBeGreaterThan(0.2);

    const transformSuppressed = computeBackgroundTransforms(hit, 2.5, true);
    expect(transformSuppressed.motionTransform).toBe('translate3d(0px, 0px, 0px) scale(1)');
    expect(transformSuppressed.primaryAuraOpacity).toBeGreaterThan(0.2);

    const transformIdle = computeBackgroundTransforms(idle, 2.5, false);
    expect(transformIdle.motionTransform).toBe('translate3d(0px, 0px, 0px) scale(1)');
  });

  it('falls back to lyric-cadence tempo pulsing when AnalyserNode bins are unavailable (YouTube/MIDI)', () => {
    const tracker = new StageReactivityTracker();
    const doc = makeLyricsDoc([
      { timeMs: 1000, endTimeMs: 3000, text: 'Singing on stage right now' },
    ]);

    const frame1 = tracker.step(0.05, {
      isPlaying: true,
      nowMs: 1100,
      frequencyBins: null,
      cadence: { timeMs: 1100, tempoRate: 1, lyricsDoc: doc, activeLineIndex: 0 },
    });
    expect(frame1.source).toBe('cadence');
    expect(frame1.beatPulse).toBeGreaterThan(0.5);
    expect(frame1.mid).toBeGreaterThan(0.05);
  });

  it('taps passive AnalyserNode in AudioPipeline and reads frequency bins while running', async () => {
    const makeParam = (v = 1) => ({ value: v, setTargetAtTime: vi.fn() });
    const mockAnalyser = {
      fftSize: 2048,
      smoothingTimeConstant: 0.8,
      connect: vi.fn(),
      disconnect: vi.fn(),
      getByteFrequencyData: vi.fn((arr: Uint8Array) => {
        arr[0] = 190;
        arr[1] = 150;
      }),
    };
    const mockCtx = {
      state: 'running' as AudioContextState,
      currentTime: 0,
      sampleRate: 44100,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      createGain: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), gain: makeParam(1) })),
      createConvolver: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), buffer: null })),
      createBuffer: vi.fn((channels: number, length: number) => ({
        numberOfChannels: channels,
        length,
        getChannelData: vi.fn(() => new Float32Array(length)),
      })),
      createAnalyser: vi.fn(() => mockAnalyser),
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    } as unknown as AudioContext;

    const AudioCtxCtor = vi.fn(function MockCtx() {
      return mockCtx;
    }) as unknown as typeof AudioContext;

    const pipeline = new AudioPipeline({ audioContextCtor: AudioCtxCtor });
    const buf = new Uint8Array(128);
    expect(pipeline.getFrequencyData(buf)).toBe(false);

    const el = document.createElement('audio');
    await pipeline.attachLocalElement(el);

    expect(pipeline.getFrequencyData(buf)).toBe(true);
    expect(buf[0]).toBe(190);
    expect(mockAnalyser.connect).not.toHaveBeenCalled();

    pipeline.detach();
    expect(pipeline.getFrequencyData(buf)).toBe(false);
    pipeline.destroy();
  });

  it('derives deterministic per-song palettes and adapts colors smoothly to audio energy', () => {
    expect(computeSongColorPalette(null)).toBeNull();

    const trackA = { id: 'yt:open-arms', title: 'Open Arms', artist: 'Journey' };
    const trackB = { id: 'yt:buwan', title: 'Buwan', artist: 'Juan Karlos' };

    const baseA = computeSongColorPalette(trackA);
    const baseARepeat = computeSongColorPalette(trackA);
    const baseB = computeSongColorPalette(trackB);

    expect(baseA).not.toBeNull();
    expect(baseA).toEqual(baseARepeat);
    expect(baseB).not.toBeNull();
    expect(baseA!.primaryHue).not.toBe(baseB!.primaryHue);
    expect(baseA!.primaryAura).toMatch(/^hsla\(/);

    const energeticA = computeSongColorPalette(trackA, {
      bass: 0.85,
      mid: 0.72,
      high: 0.25,
      energy: 0.82,
      beatPulse: 0.95,
      bpm: 144,
      source: 'analyser',
    });
    expect(energeticA).not.toBeNull();
    expect(energeticA!.primaryAura).not.toBe(baseA!.primaryAura);

    const reducedA = computeSongColorPalette(
      trackA,
      {
        bass: 0.85,
        mid: 0.72,
        high: 0.25,
        energy: 0.82,
        beatPulse: 0.95,
        bpm: 144,
        source: 'analyser',
      },
      { reducedMotion: true },
    );
    expect(reducedA).toEqual(baseA);
  });
});
