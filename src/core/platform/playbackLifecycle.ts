import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';

export interface PlaybackLifecycleCallbacks {
  onHardStop: () => void;
  onBackgroundPause: () => void;
}

/**
 * Stop or pause active karaoke playback when the tab/page unloads, enters bfcache,
 * moves to the background, or the native Capacitor app leaves the foreground.
 */
export function registerPlaybackLifecycleGuards(
  callbacks: PlaybackLifecycleCallbacks,
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const handlePageHide = () => {
    callbacks.onHardStop();
  };

  const handleBeforeUnload = () => {
    callbacks.onHardStop();
  };

  const handlePageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      callbacks.onHardStop();
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      callbacks.onBackgroundPause();
    }
  };

  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('beforeunload', handleBeforeUnload);
  window.addEventListener('pageshow', handlePageShow);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  let disposed = false;
  let appStateHandle: PluginListenerHandle | null = null;

  if (Capacitor.isNativePlatform()) {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        callbacks.onBackgroundPause();
      }
    }).then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        appStateHandle = handle;
      }
    });
  }

  return () => {
    disposed = true;
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('beforeunload', handleBeforeUnload);
    window.removeEventListener('pageshow', handlePageShow);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (appStateHandle) {
      void appStateHandle.remove();
      appStateHandle = null;
    }
  };
}
