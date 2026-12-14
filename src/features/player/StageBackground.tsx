import { useEffect, useRef, useState } from 'react';
import { useToastStore } from '@/components';
import {
  computeBackgroundTransforms,
  computeSongColorPalette,
  StageReactivityTracker,
  type ReactiveColorPalette,
  type SongColorInput,
} from '@/core/audio/stageReactivity';
import { computeEffectiveTimeMs, findActiveLineIndex } from '@/core/lyrics/syncEngine';
import { isOnline as checkIsOnline, subscribeNetworkStatus } from '@/core/platform/networkStatus';
import { useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';

export interface StageBackgroundProps {
  hidden?: boolean;
  suspendYouTubeBg?: boolean;
}

function nearestDimStep(dimPercent: number): string {
  const clamped = Math.min(80, Math.max(0, Math.round(dimPercent / 5) * 5));
  return String(clamped);
}

function nearestBlurStep(blurPx: number): string {
  const clamped = Math.min(16, Math.max(0, Math.round(blurPx / 2) * 2));
  return String(clamped);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function safePlayBackgroundVideo(video: HTMLVideoElement): void {
  video.muted = true;
  video.defaultMuted = true;
  try {
    const maybePromise = video.play() as Promise<void> | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      void maybePromise.catch(() => {});
    }
  } catch {
    // Ignore autoplay-blocked or unimplemented play() errors.
  }
}

function applyPaletteCssVars(
  wrap: HTMLDivElement | null,
  palette: ReactiveColorPalette | null,
  cache?: { aura1: string; aura2: string; tint: string },
): void {
  if (!wrap) {
    return;
  }
  if (!palette) {
    wrap.style.removeProperty('--kf-aura-1');
    wrap.style.removeProperty('--kf-aura-2');
    wrap.style.removeProperty('--kf-song-tint');
    if (cache) {
      cache.aura1 = '';
      cache.aura2 = '';
      cache.tint = '';
    }
    return;
  }
  if (!cache || palette.primaryAura !== cache.aura1) {
    wrap.style.setProperty('--kf-aura-1', palette.primaryAura);
    if (cache) cache.aura1 = palette.primaryAura;
  }
  if (!cache || palette.secondaryAura !== cache.aura2) {
    wrap.style.setProperty('--kf-aura-2', palette.secondaryAura);
    if (cache) cache.aura2 = palette.secondaryAura;
  }
  if (!cache || palette.ambientTint !== cache.tint) {
    wrap.style.setProperty('--kf-song-tint', palette.ambientTint);
    if (cache) cache.tint = palette.ambientTint;
  }
}

export function StageBackground({
  hidden = false,
  suspendYouTubeBg = false,
}: StageBackgroundProps) {
  const backgroundPreset = useThemeStore((state) => state.backgroundPreset);
  const customBackgroundId = useThemeStore((state) => state.customBackgroundId);
  const customBackgroundUrl = useThemeStore((state) => state.customBackgroundUrl);
  const customBackgroundKind = useThemeStore((state) => state.customBackgroundKind);
  const youtubeBackgroundVideoId = useThemeStore((state) => state.youtubeBackgroundVideoId);
  const remoteBackgroundUrl = useThemeStore((state) => state.remoteBackgroundUrl);
  const remoteBackgroundKind = useThemeStore((state) => state.remoteBackgroundKind);
  const dimPercent = useThemeStore((state) => state.dimPercent);
  const blurPx = useThemeStore((state) => state.blurPx);
  const resolveCustomBackgroundUrl = useThemeStore((state) => state.resolveCustomBackgroundUrl);
  const updateTheme = useThemeStore((state) => state.updateTheme);
  const showToast = useToastStore((state) => state.showToast);

  const status = usePlayerStore((state) => state.status);
  const activeTrackId = usePlayerStore((state) => state.activeTrack?.id ?? null);
  const activeTrackTitle = usePlayerStore((state) => state.activeTrack?.title ?? '');
  const activeTrackArtist = usePlayerStore((state) => state.activeTrack?.artist ?? '');
  const tempoRate = usePlayerStore((state) => state.tempoRate);
  const lyricsDoc = usePlayerStore((state) => state.lyricsDoc);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);
  const getAudioFrequencyData = usePlayerStore((state) => state.getAudioFrequencyData);

  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const motionRef = useRef<HTMLDivElement | null>(null);
  const reactiveWrapRef = useRef<HTMLDivElement | null>(null);
  const auraPrimaryRef = useRef<HTMLDivElement | null>(null);
  const auraSecondaryRef = useRef<HTMLDivElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const trackerRef = useRef(new StageReactivityTracker());
  const tempoRateRef = useRef(tempoRate);
  const lyricsDocRef = useRef(lyricsDoc);
  const activeTrackRef = useRef<SongColorInput | null>(null);

  useEffect(() => {
    tempoRateRef.current = tempoRate;
  }, [tempoRate]);

  useEffect(() => {
    lyricsDocRef.current = lyricsDoc;
  }, [lyricsDoc]);

  useEffect(() => {
    activeTrackRef.current = activeTrackId
      ? { id: activeTrackId, title: activeTrackTitle, artist: activeTrackArtist }
      : null;
  }, [activeTrackId, activeTrackTitle, activeTrackArtist]);

  const [isOnline, setIsOnline] = useState<boolean>(checkIsOnline);
  const [failedRemoteUrl, setFailedRemoteUrl] = useState<string | null>(null);
  const [remoteVideoFallbackUrl, setRemoteVideoFallbackUrl] = useState<string | null>(null);
  const [prevRemoteUrl, setPrevRemoteUrl] = useState(remoteBackgroundUrl);

  if (remoteBackgroundUrl !== prevRemoteUrl) {
    setPrevRemoteUrl(remoteBackgroundUrl);
    setFailedRemoteUrl(null);
    setRemoteVideoFallbackUrl(null);
  }

  useEffect(() => {
    return subscribeNetworkStatus(setIsOnline);
  }, []);

  useEffect(() => {
    if (backgroundPreset === 'custom-media' && customBackgroundId) {
      void resolveCustomBackgroundUrl(customBackgroundId);
    }
  }, [backgroundPreset, customBackgroundId, resolveCustomBackgroundUrl]);

  useEffect(() => {
    if (bgLayerRef.current) {
      bgLayerRef.current.style.setProperty(
        '--kf-bg-blur',
        `${Math.max(0, Math.min(16, blurPx))}px`,
      );
    }
    if (scrimRef.current) {
      const alpha = Math.max(0, Math.min(0.8, dimPercent / 100));
      scrimRef.current.style.setProperty('--kf-bg-dim-alpha', String(alpha));
    }
  }, [
    blurPx,
    dimPercent,
    hidden,
    backgroundPreset,
    customBackgroundUrl,
    youtubeBackgroundVideoId,
    remoteBackgroundUrl,
  ]);

  const showCustomMedia =
    backgroundPreset === 'custom-media' &&
    Boolean(customBackgroundUrl) &&
    Boolean(customBackgroundKind);

  const showYouTubeBg =
    backgroundPreset === 'youtube-bg' &&
    Boolean(youtubeBackgroundVideoId) &&
    isOnline &&
    !suspendYouTubeBg;

  const showRemoteUrl =
    backgroundPreset === 'remote-url' &&
    Boolean(remoteBackgroundUrl) &&
    failedRemoteUrl !== remoteBackgroundUrl;

  const isScenicPreset =
    backgroundPreset !== 'custom-media' &&
    backgroundPreset !== 'youtube-bg' &&
    backgroundPreset !== 'remote-url';

  const activeScenicPreset = isScenicPreset ? backgroundPreset : 'minimal-dark';
  const blurStep = nearestBlurStep(blurPx);
  const showScenic = !showCustomMedia && !showYouTubeBg && !showRemoteUrl;
  const effectiveRemoteKind =
    remoteVideoFallbackUrl === remoteBackgroundUrl ? 'video' : remoteBackgroundKind;
  const isVideoOrIframe =
    showYouTubeBg ||
    (showCustomMedia && customBackgroundKind === 'video') ||
    (showRemoteUrl && effectiveRemoteKind === 'video');
  const suppressMotionTransform = isVideoOrIframe || blurPx > 0;
  const activeAuraPreset = showScenic ? activeScenicPreset : backgroundPreset;

  // Apply deterministic song-adaptive palette whenever the active track or surface mode changes
  useEffect(() => {
    if (hidden) {
      return;
    }
    const song: SongColorInput | null = activeTrackId
      ? { id: activeTrackId, title: activeTrackTitle, artist: activeTrackArtist }
      : null;
    const palette = computeSongColorPalette(song, undefined, {
      isMediaBackground: !showScenic,
      reducedMotion: prefersReducedMotion(),
    });
    applyPaletteCssVars(reactiveWrapRef.current, palette);
  }, [hidden, activeTrackId, activeTrackTitle, activeTrackArtist, showScenic]);

  // Reset reactivity tracker on track swap
  useEffect(() => {
    trackerRef.current.reset();
  }, [activeTrackId]);

  useEffect(() => {
    const resetRestFrame = () => {
      if (motionRef.current) {
        motionRef.current.style.transform = '';
      }
      if (auraPrimaryRef.current) {
        auraPrimaryRef.current.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
        auraPrimaryRef.current.style.opacity = '0.14';
      }
      if (auraSecondaryRef.current) {
        auraSecondaryRef.current.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
        auraSecondaryRef.current.style.opacity = '0.08';
      }
    };

    if (hidden || status !== 'playing' || prefersReducedMotion()) {
      trackerRef.current.step(0.05, {
        isPlaying: false,
        nowMs: 0,
        cadence: {
          timeMs: 0,
          tempoRate: tempoRateRef.current,
          lyricsDoc: lyricsDocRef.current,
          activeLineIndex: -1,
        },
      });
      resetRestFrame();
      return;
    }

    if (suppressMotionTransform && motionRef.current) {
      motionRef.current.style.transform = '';
    }

    const freqBins = new Uint8Array(128);
    const MIN_STEP_MS = 33; // ~30fps cap prevents excessive compositor churn
    const LINE_CACHE_MS = 180;
    const COLOR_UPDATE_MS = 280;
    let rafId = 0;
    let lastNowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let lastRenderMs = lastNowMs - MIN_STEP_MS;
    let lastLineLookupMs = lastNowMs - LINE_CACHE_MS;
    let lastColorUpdateMs = lastNowMs - COLOR_UPDATE_MS;
    let cachedActiveIdx = -1;
    let elapsedSec = 0;
    let prevMotion = '';
    let prevAura1Tf = '';
    let prevAura1Op = '';
    let prevAura2Tf = '';
    let prevAura2Op = '';
    const paletteCache = { aura1: '', aura2: '', tint: '' };

    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - lastRenderMs < MIN_STEP_MS) {
        return;
      }

      const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastNowMs) / 1000));
      lastNowMs = nowMs;
      lastRenderMs = nowMs;
      elapsedSec += dtSec;

      const hasFreq = getAudioFrequencyData(freqBins);
      const liveSyncOffsetMs = usePlayerStore.getState().syncOffsetMs;
      const effectiveMs = computeEffectiveTimeMs(getCurrentTimeMs(), liveSyncOffsetMs);

      if (nowMs - lastLineLookupMs >= LINE_CACHE_MS) {
        const doc = lyricsDocRef.current;
        cachedActiveIdx =
          doc?.isSynced && doc.lines.length > 0 ? findActiveLineIndex(doc.lines, effectiveMs) : -1;
        lastLineLookupMs = nowMs;
      }

      const metrics = trackerRef.current.step(dtSec, {
        isPlaying: true,
        nowMs,
        frequencyBins: hasFreq ? freqBins : null,
        cadence: {
          timeMs: effectiveMs,
          tempoRate: tempoRateRef.current,
          lyricsDoc: lyricsDocRef.current,
          activeLineIndex: cachedActiveIdx,
        },
      });

      const frame = computeBackgroundTransforms(metrics, elapsedSec, suppressMotionTransform);
      if (!suppressMotionTransform && motionRef.current && frame.motionTransform !== prevMotion) {
        motionRef.current.style.transform = frame.motionTransform;
        prevMotion = frame.motionTransform;
      }
      if (auraPrimaryRef.current) {
        if (frame.primaryAuraTransform !== prevAura1Tf) {
          auraPrimaryRef.current.style.transform = frame.primaryAuraTransform;
          prevAura1Tf = frame.primaryAuraTransform;
        }
        const op1 = String(frame.primaryAuraOpacity);
        if (op1 !== prevAura1Op) {
          auraPrimaryRef.current.style.opacity = op1;
          prevAura1Op = op1;
        }
      }
      if (auraSecondaryRef.current) {
        if (frame.secondaryAuraTransform !== prevAura2Tf) {
          auraSecondaryRef.current.style.transform = frame.secondaryAuraTransform;
          prevAura2Tf = frame.secondaryAuraTransform;
        }
        const op2 = String(frame.secondaryAuraOpacity);
        if (op2 !== prevAura2Op) {
          auraSecondaryRef.current.style.opacity = op2;
          prevAura2Op = op2;
        }
      }

      if (activeTrackRef.current && nowMs - lastColorUpdateMs >= COLOR_UPDATE_MS) {
        lastColorUpdateMs = nowMs;
        const dynamicPalette = computeSongColorPalette(activeTrackRef.current, metrics, {
          isMediaBackground: !showScenic,
        });
        applyPaletteCssVars(reactiveWrapRef.current, dynamicPalette, paletteCache);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [hidden, status, showScenic, suppressMotionTransform, getAudioFrequencyData, getCurrentTimeMs]);

  useEffect(() => {
    const vid = videoRef.current;
    if (hidden || !vid) {
      return;
    }
    safePlayBackgroundVideo(vid);
  }, [
    hidden,
    backgroundPreset,
    customBackgroundUrl,
    customBackgroundKind,
    remoteBackgroundUrl,
    effectiveRemoteKind,
  ]);

  if (hidden) {
    return null;
  }

  const handleBackgroundVideoPause = () => {
    const vid = videoRef.current;
    if (hidden || !vid || vid.ended) {
      return;
    }
    safePlayBackgroundVideo(vid);
  };

  const handleRemoteError = () => {
    if (!remoteBackgroundUrl) {
      return;
    }
    if (
      remoteBackgroundKind !== 'video' &&
      remoteVideoFallbackUrl !== remoteBackgroundUrl
    ) {
      setRemoteVideoFallbackUrl(remoteBackgroundUrl);
      return;
    }
    setFailedRemoteUrl(remoteBackgroundUrl);
    updateTheme({ backgroundPreset: 'tropical-beach' });
    showToast({
      title: 'Background URL could not load',
      description: 'Switched back to Tropical Beach scenic preset.',
      variant: 'warning',
      durationMs: 4000,
    });
  };

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden bg-canvas pointer-events-none"
    >
      <div
        ref={bgLayerRef}
        data-bg-blur={blurStep}
        className="kf-stage-bg-layer"
      >
        <div
          ref={motionRef}
          data-motion-active={!suppressMotionTransform && status === 'playing' ? 'true' : 'false'}
          {...(showScenic ? { 'data-bg-preset': activeScenicPreset } : {})}
          className="kf-stage-bg-motion"
        >
          {showCustomMedia && customBackgroundUrl ? (
            customBackgroundKind === 'video' ? (
              <video
                ref={videoRef}
                key={customBackgroundUrl}
                src={customBackgroundUrl}
                autoPlay
                loop
                muted
                playsInline
                onLoadedData={(event) => safePlayBackgroundVideo(event.currentTarget)}
                onCanPlay={(event) => safePlayBackgroundVideo(event.currentTarget)}
                onPause={handleBackgroundVideoPause}
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                key={customBackgroundUrl}
                src={customBackgroundUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            )
          ) : showYouTubeBg && youtubeBackgroundVideoId ? (
            <iframe
              key={youtubeBackgroundVideoId}
              title="YouTube stage background"
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeBackgroundVideoId)}?autoplay=1&mute=1&loop=1&playlist=${encodeURIComponent(youtubeBackgroundVideoId)}&controls=0&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&disablekb=1&fs=0`}
              allow="autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              className="kf-bg-youtube-frame"
            />
          ) : showRemoteUrl && remoteBackgroundUrl ? (
            effectiveRemoteKind === 'video' ? (
              <video
                ref={videoRef}
                key={`video-${remoteBackgroundUrl}`}
                src={remoteBackgroundUrl}
                autoPlay
                loop
                muted
                playsInline
                onLoadedData={(event) => safePlayBackgroundVideo(event.currentTarget)}
                onCanPlay={(event) => safePlayBackgroundVideo(event.currentTarget)}
                onPause={handleBackgroundVideoPause}
                onError={handleRemoteError}
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                key={`img-${remoteBackgroundUrl}`}
                src={remoteBackgroundUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={handleRemoteError}
                className="h-full w-full object-cover"
              />
            )
          ) : null}
        </div>
      </div>

      {/* Rendered outside the blurred layer so animated auras never re-trigger full-viewport blur */}
      <div
        ref={reactiveWrapRef}
        data-reactive-active={status === 'playing' ? 'true' : 'false'}
        data-bg-preset={activeAuraPreset}
        className="kf-stage-reactive-wrap"
      >
        <div className="kf-stage-reactive-tint" />
        <div ref={auraPrimaryRef} className="kf-stage-reactive-aura" />
        <div ref={auraSecondaryRef} className="kf-stage-reactive-accent" />
      </div>

      <div ref={scrimRef} data-bg-dim={nearestDimStep(dimPercent)} className="kf-stage-dim-scrim" />
    </div>
  );
}
