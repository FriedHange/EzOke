import type { LyricsDocument } from '@/types/lyrics';

export interface StageAudioMetrics {
  bass: number; // 0..1 low-frequency kick/bass energy
  mid: number; // 0..1 vocal/melody midrange energy
  high: number; // 0..1 treble/air energy
  energy: number; // 0..1 composite energy
  beatPulse: number; // 0..1 transient beat impulse decaying after each beat
  bpm: number; // Active estimated or cadence BPM
  source: 'analyser' | 'cadence' | 'idle';
}

export interface CadenceInput {
  timeMs: number;
  tempoRate: number;
  lyricsDoc: LyricsDocument | null;
  activeLineIndex: number;
}

export interface BackgroundTransformFrame {
  motionTransform: string;
  primaryAuraTransform: string;
  primaryAuraOpacity: number;
  secondaryAuraTransform: string;
  secondaryAuraOpacity: number;
}

export interface SongColorInput {
  id: string;
  title: string;
  artist: string;
}

export interface ReactiveColorPalette {
  primaryAura: string;
  secondaryAura: string;
  ambientTint: string;
  primaryHue: number;
  secondaryHue: number;
}

export interface ComputeSongColorOptions {
  isMediaBackground?: boolean;
  reducedMotion?: boolean;
}

const SECONDARY_HUE_INTERVALS = [55, 115, 145] as const;

function hashSongSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function wrapHue(hue: number): number {
  const modded = Math.round(hue) % 360;
  return modded < 0 ? modded + 360 : modded;
}

function quantize(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/**
 * Derive a deterministic per-song palette that shifts dynamically with BPM, energy,
 * and spectral balance. Returns null when idle so preset default colors apply.
 */
export function computeSongColorPalette(
  track: SongColorInput | null,
  metrics?: StageAudioMetrics,
  options?: ComputeSongColorOptions,
): ReactiveColorPalette | null {
  if (!track) {
    return null;
  }

  const normalizedSeed = `${track.id}|${track.title.trim().toLowerCase()}|${track.artist.trim().toLowerCase()}`;
  const hash = hashSongSeed(normalizedSeed);
  const basePrimaryHue = hash % 360;
  const interval = SECONDARY_HUE_INTERVALS[(hash >>> 9) % SECONDARY_HUE_INTERVALS.length] ?? 55;
  const isMedia = Boolean(options?.isMediaBackground);
  const liveReactive = Boolean(metrics && metrics.source !== 'idle' && !options?.reducedMotion);

  const tempoRatio = liveReactive && metrics ? clamp((metrics.bpm - 72) / 80, 0, 1) : 0.35;
  const spectralShift =
    liveReactive && metrics
      ? clamp((metrics.high - metrics.bass) * 14 + (metrics.mid - 0.3) * 6, -16, 16)
      : 0;
  const energy = liveReactive && metrics ? clamp(metrics.energy, 0, 1) : 0;
  const pulse = liveReactive && metrics ? clamp(metrics.beatPulse, 0, 1) : 0;

  const primaryHue = wrapHue(quantize(basePrimaryHue + spectralShift, 3));
  const secondaryHue = wrapHue(quantize(basePrimaryHue + interval - spectralShift * 0.6, 3));

  const primarySat = quantize(clamp(68 + tempoRatio * 14 + energy * 14, 62, 96), 2);
  const primaryLight = quantize(clamp(54 + tempoRatio * 6 + pulse * 6, 48, 68), 2);
  const secondarySat = quantize(clamp(66 + tempoRatio * 16 + energy * 12, 60, 96), 2);
  const secondaryLight = quantize(clamp(56 + energy * 8, 50, 68), 2);

  const primaryAlpha = Number(
    clamp((isMedia ? 0.26 : 0.32) + energy * 0.08 + pulse * 0.04, 0.22, 0.46).toFixed(2),
  );
  const secondaryAlpha = Number(
    clamp((isMedia ? 0.2 : 0.26) + energy * 0.08 + tempoRatio * 0.04, 0.18, 0.4).toFixed(2),
  );
  const tintAlpha = Number(
    clamp((isMedia ? 0.06 : 0.12) + energy * 0.07 + pulse * 0.03, 0.05, 0.22).toFixed(2),
  );

  return {
    primaryAura: `hsla(${primaryHue}, ${primarySat}%, ${primaryLight}%, ${primaryAlpha})`,
    secondaryAura: `hsla(${secondaryHue}, ${secondarySat}%, ${secondaryLight}%, ${secondaryAlpha})`,
    ambientTint: `hsla(${primaryHue}, ${quantize(clamp(primarySat - 10, 50, 88), 2)}%, ${quantize(clamp(primaryLight - 14, 34, 54), 2)}%, ${tintAlpha})`,
    primaryHue,
    secondaryHue,
  };
}

const DEFAULT_BPM = 96;
const MIN_BPM = 64;
const MAX_BPM = 168;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(from: number, to: number, factor: number): number {
  return from + (to - from) * clamp(factor, 0, 1);
}

/**
 * Estimate singing tempo (BPM) around the active lyric line from syllable/word density
 * across the line duration, scaled by playback tempoRate.
 */
export function estimateLyricCadenceBpm(
  lyricsDoc: LyricsDocument | null,
  activeLineIndex: number,
  tempoRate = 1,
): number {
  const safeTempo = Number.isFinite(tempoRate) && tempoRate > 0 ? clamp(tempoRate, 0.5, 2) : 1;
  if (!lyricsDoc?.isSynced || lyricsDoc.lines.length === 0) {
    return Math.round(DEFAULT_BPM * safeTempo);
  }

  const startIdx = Math.max(0, activeLineIndex - 1);
  const endIdx = Math.min(lyricsDoc.lines.length - 1, Math.max(0, activeLineIndex) + 2);

  let weightedUnits = 0;
  let totalSpanSec = 0;

  for (let i = startIdx; i <= endIdx; i += 1) {
    const line = lyricsDoc.lines[i]!;
    const nextLine = lyricsDoc.lines[i + 1];
    const endMs =
      line.endTimeMs !== undefined && line.endTimeMs > line.timeMs
        ? line.endTimeMs
        : nextLine && nextLine.timeMs > line.timeMs
          ? Math.min(nextLine.timeMs, line.timeMs + 8000)
          : line.timeMs + 3200;

    const spanSec = clamp((endMs - line.timeMs) / 1000, 0.7, 9);
    const wordCount =
      line.words && line.words.length > 0
        ? line.words.length
        : line.text.trim().split(/\s+/).filter(Boolean).length;

    if (wordCount > 0) {
      weightedUnits += wordCount;
      totalSpanSec += spanSec;
    }
  }

  if (totalSpanSec <= 0 || weightedUnits <= 0) {
    return Math.round(DEFAULT_BPM * safeTempo);
  }

  const tokensPerSec = weightedUnits / totalSpanSec;
  // Map ~1.0 tokens/sec (ballad) -> ~72 BPM, ~3.4 tokens/sec (upbeat OPM/pop) -> ~142 BPM
  const baseBpm = clamp(52 + tokensPerSec * 26, 68, 152);
  return Math.round(clamp(baseBpm * safeTempo, MIN_BPM, MAX_BPM));
}

function bandAverage(bins: Uint8Array, startBin: number, endBin: number): number {
  const safeStart = Math.max(0, startBin);
  const safeEnd = Math.min(bins.length - 1, endBin);
  if (safeEnd < safeStart) {
    return 0;
  }
  let sum = 0;
  let count = 0;
  for (let i = safeStart; i <= safeEnd; i += 1) {
    sum += bins[i] ?? 0;
    count += 1;
  }
  return count > 0 ? sum / (count * 255) : 0;
}

/**
 * Tracks smoothed audio spectrum & beat transients (from Web Audio AnalyserNode when available)
 * and synthesizes rhythmic lyric-cadence motion when audio streams are cross-origin isolated (YouTube).
 */
export class StageReactivityTracker {
  private bass = 0;
  private mid = 0;
  private high = 0;
  private energy = 0;
  private beatPulse = 0;
  private bpm = DEFAULT_BPM;
  private avgBass = 0.14;
  private lastBeatAtMs = -1000;
  private beatIntervals: number[] = [];
  private phaseRad = 0;
  private prevCadenceLine = -2;
  private prevCadenceWord = -2;

  reset(): void {
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;
    this.beatPulse = 0;
    this.bpm = DEFAULT_BPM;
    this.avgBass = 0.14;
    this.lastBeatAtMs = -1000;
    this.beatIntervals = [];
    this.phaseRad = 0;
    this.prevCadenceLine = -2;
    this.prevCadenceWord = -2;
  }

  step(
    dtSec: number,
    input: {
      isPlaying: boolean;
      nowMs: number;
      frequencyBins?: Uint8Array | null;
      cadence: CadenceInput;
    },
  ): StageAudioMetrics {
    const safeDt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0.001, 0.1);

    if (!input.isPlaying) {
      const decay = Math.exp(-safeDt * 6);
      this.bass *= decay;
      this.mid *= decay;
      this.high *= decay;
      this.energy *= decay;
      this.beatPulse *= decay;
      return this.snapshot('idle');
    }

    const bins = input.frequencyBins;
    let hasSignal = false;
    if (bins && bins.length >= 16) {
      for (let i = 0; i < Math.min(48, bins.length); i += 1) {
        if ((bins[i] ?? 0) > 1) {
          hasSignal = true;
          break;
        }
      }
    }

    if (hasSignal && bins) {
      const rawBass = bandAverage(bins, 0, 5);
      const rawMid = bandAverage(bins, 6, 24);
      const rawHigh = bandAverage(bins, 25, 64);

      this.bass = lerp(this.bass, rawBass, rawBass > this.bass ? 0.45 : 0.16);
      this.mid = lerp(this.mid, rawMid, rawMid > this.mid ? 0.38 : 0.14);
      this.high = lerp(this.high, rawHigh, rawHigh > this.high ? 0.35 : 0.14);
      this.avgBass = lerp(this.avgBass, rawBass, 0.06);

      const dtSinceBeat = input.nowMs - this.lastBeatAtMs;
      if (rawBass > Math.max(0.18, this.avgBass * 1.24) && dtSinceBeat > 280) {
        this.beatPulse = 1;
        if (this.lastBeatAtMs > 0 && dtSinceBeat >= 330 && dtSinceBeat <= 1150) {
          this.beatIntervals.push(dtSinceBeat);
          if (this.beatIntervals.length > 6) {
            this.beatIntervals.shift();
          }
          const avgInterval =
            this.beatIntervals.reduce((acc, v) => acc + v, 0) / this.beatIntervals.length;
          const instantBpm = clamp(60000 / avgInterval, MIN_BPM, MAX_BPM);
          this.bpm = Math.round(lerp(this.bpm, instantBpm, 0.35));
        }
        this.lastBeatAtMs = input.nowMs;
      } else {
        this.beatPulse *= Math.exp(-safeDt * 6.5);
      }

      this.energy = clamp(this.bass * 0.5 + this.mid * 0.35 + this.high * 0.15, 0, 1);
      return this.snapshot('analyser');
    }

    // Cadence fallback for YouTube streams and MIDI playback
    const targetBpm = estimateLyricCadenceBpm(
      input.cadence.lyricsDoc,
      input.cadence.activeLineIndex,
      input.cadence.tempoRate,
    );
    this.bpm = Math.round(lerp(this.bpm, targetBpm, 0.12));

    const prevPhase = this.phaseRad;
    this.phaseRad += safeDt * (this.bpm / 60) * Math.PI * 2;
    const wrappedBeat = Math.floor(this.phaseRad / (Math.PI * 2)) > Math.floor(prevPhase / (Math.PI * 2));

    const activeLine =
      input.cadence.lyricsDoc?.isSynced && input.cadence.activeLineIndex >= 0
        ? input.cadence.lyricsDoc.lines[input.cadence.activeLineIndex]
        : null;
    const hasVocalActivity = Boolean(activeLine);

    let activeWordHit = false;
    if (activeLine?.words && activeLine.words.length > 0) {
      let wordIdx = -1;
      for (let i = 0; i < activeLine.words.length; i += 1) {
        if (input.cadence.timeMs >= activeLine.words[i]!.timeMs) {
          wordIdx = i;
        } else {
          break;
        }
      }
      if (wordIdx !== this.prevCadenceWord && wordIdx >= 0) {
        activeWordHit = true;
      }
      this.prevCadenceWord = wordIdx;
    } else if (input.cadence.activeLineIndex !== this.prevCadenceLine) {
      activeWordHit = input.cadence.activeLineIndex >= 0;
      this.prevCadenceWord = -1;
    }
    this.prevCadenceLine = input.cadence.activeLineIndex;

    const beatWave = Math.pow(Math.max(0, Math.cos(this.phaseRad)), 4);
    const vocalLift = hasVocalActivity ? 0.56 : 0.28;
    const targetBass = clamp(0.18 + beatWave * (hasVocalActivity ? 0.58 : 0.4), 0, 1);
    const targetMid = clamp(vocalLift + 0.24 * Math.sin(this.phaseRad * 0.5), 0, 1);
    const targetHigh = clamp(0.18 + 0.28 * Math.abs(Math.sin(this.phaseRad + 0.8)), 0, 1);

    this.bass = lerp(this.bass, targetBass, 0.22);
    this.mid = lerp(this.mid, targetMid, 0.16);
    this.high = lerp(this.high, targetHigh, 0.16);

    if (wrappedBeat || activeWordHit) {
      this.beatPulse = Math.max(this.beatPulse, activeWordHit ? 0.92 : 0.72);
    } else {
      this.beatPulse *= Math.exp(-safeDt * 5.2);
    }

    this.energy = clamp(this.bass * 0.45 + this.mid * 0.4 + this.high * 0.15, 0, 1);
    return this.snapshot('cadence');
  }

  private snapshot(source: StageAudioMetrics['source']): StageAudioMetrics {
    return {
      bass: this.bass,
      mid: this.mid,
      high: this.high,
      energy: this.energy,
      beatPulse: this.beatPulse,
      bpm: this.bpm,
      source,
    };
  }
}

/**
 * Compute hardware-composited GPU transform and opacity targets for background layers.
 * Avoids 2D rotation and skips motion transforms when suppressed (video/iframe or blurred layers).
 */
export function computeBackgroundTransforms(
  metrics: StageAudioMetrics,
  elapsedSec: number,
  suppressMotionTransform: boolean,
): BackgroundTransformFrame {
  if (metrics.source === 'idle') {
    return {
      motionTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      primaryAuraTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      primaryAuraOpacity: 0.14,
      secondaryAuraTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      secondaryAuraOpacity: 0.08,
    };
  }

  const tempoFactor = clamp(metrics.bpm / 120, 0.65, 1.45);
  const t = elapsedSec * tempoFactor;

  const driftX = suppressMotionTransform ? 0 : Math.sin(t * 0.65) * (9 + metrics.mid * 8);
  const driftY = suppressMotionTransform ? 0 : Math.cos(t * 0.48) * (6 + metrics.bass * 7);
  const scale = suppressMotionTransform
    ? 1
    : 1.015 + metrics.bass * 0.025 + metrics.beatPulse * 0.018;

  const aura1X = Math.cos(t * 0.55) * 20;
  const aura1Y = Math.sin(t * 0.72) * 14;
  const aura1Scale = 0.96 + metrics.bass * 0.14 + metrics.beatPulse * 0.08;
  const aura1Opacity = clamp(0.16 + metrics.bass * 0.3 + metrics.beatPulse * 0.18, 0.14, 0.68);

  const aura2X = Math.sin(t * 0.78 + 1.2) * 24;
  const aura2Y = Math.cos(t * 0.61 + 0.6) * 18;
  const aura2Scale = 0.95 + metrics.mid * 0.12 + metrics.high * 0.1;
  const aura2Opacity = clamp(0.1 + metrics.mid * 0.24 + metrics.high * 0.18, 0.08, 0.56);

  return {
    motionTransform: suppressMotionTransform
      ? 'translate3d(0px, 0px, 0px) scale(1)'
      : `translate3d(${driftX.toFixed(1)}px, ${driftY.toFixed(1)}px, 0px) scale(${scale.toFixed(3)})`,
    primaryAuraTransform: `translate3d(${aura1X.toFixed(1)}px, ${aura1Y.toFixed(1)}px, 0px) scale(${aura1Scale.toFixed(3)})`,
    primaryAuraOpacity: Number(aura1Opacity.toFixed(2)),
    secondaryAuraTransform: `translate3d(${aura2X.toFixed(1)}px, ${aura2Y.toFixed(1)}px, 0px) scale(${aura2Scale.toFixed(3)})`,
    secondaryAuraOpacity: Number(aura2Opacity.toFixed(2)),
  };
}
