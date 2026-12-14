export const YOUTUBE_IFRAME_API_URL = 'https://www.youtube.com/iframe_api';

export interface YTPlayerVars {
  autoplay?: 0 | 1;
  controls?: 0 | 1;
  modestbranding?: 0 | 1;
  rel?: 0 | 1;
  playsinline?: 0 | 1;
  enablejsapi?: 0 | 1;
  origin?: string;
}

export interface YTOnReadyEvent {
  target: YTPlayer;
}

export interface YTOnStateChangeEvent {
  target: YTPlayer;
  data: number;
}

export interface YTOnErrorEvent {
  target: YTPlayer;
  data: number;
}

export interface YTPlayerOptions {
  videoId?: string;
  width?: string | number;
  height?: string | number;
  playerVars?: YTPlayerVars;
  events?: {
    onReady?: (event: YTOnReadyEvent) => void;
    onStateChange?: (event: YTOnStateChangeEvent) => void;
    onError?: (event: YTOnErrorEvent) => void;
  };
}

export interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  stopVideo?(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void; // 0 - 100
  setPlaybackRate(suggestedRate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  loadVideoById(videoId: string): void;
  destroy(): void;
}

export interface YTPlayerStateEnum {
  UNSTARTED: -1;
  ENDED: 0;
  PLAYING: 1;
  PAUSED: 2;
  BUFFERING: 3;
  CUED: 5;
}

export interface YTNamespace {
  Player: new (elementOrId: HTMLElement | string, options: YTPlayerOptions) => YTPlayer;
  PlayerState: YTPlayerStateEnum;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let inFlightLoader: Promise<YTNamespace> | null = null;

export function resetYouTubeLoaderForTests(): void {
  inFlightLoader = null;
}

export function loadYouTubeIframeApi(timeoutMs = 10000): Promise<YTNamespace> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment.'));
  }

  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(new Error('YouTube playback requires an active internet connection.'));
  }

  if (inFlightLoader) {
    return inFlightLoader;
  }

  inFlightLoader = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;

    const cleanupTimeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      inFlightLoader = null;
      reject(new Error('Timed out loading the YouTube IFrame Player API.'));
    }, timeoutMs);

    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      if (settled) return;
      if (window.YT?.Player) {
        settled = true;
        window.clearTimeout(cleanupTimeout);
        resolve(window.YT);
      } else {
        settled = true;
        window.clearTimeout(cleanupTimeout);
        inFlightLoader = null;
        reject(new Error('YouTube IFrame API loaded without YT.Player.'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${YOUTUBE_IFRAME_API_URL}"]`,
    );

    if (!existingScript) {
      const script = document.createElement('script');
      script.src = YOUTUBE_IFRAME_API_URL;
      script.async = true;
      script.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(cleanupTimeout);
        inFlightLoader = null;
        reject(new Error('Failed to load the YouTube IFrame Player API script.'));
      };
      document.head.appendChild(script);
    }
  });

  return inFlightLoader;
}
