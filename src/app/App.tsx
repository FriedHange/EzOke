import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Skeleton, ToastContainer } from '../components';
import { registerAndroidBackHandler } from '../core/platform/androidBackButton';
import { registerPlaybackLifecycleGuards } from '../core/platform/playbackLifecycle';
import {
  getCurrentAppRoute,
  navigateTo,
  subscribeAppRoute,
  type AppRoute,
} from '../core/platform/appRoute';
import { StageView } from '../features/player/StageView';
import { useLibraryStore } from '../store/libraryStore';
import { usePlayerStore } from '../store/playerStore';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';

const LandingPage = lazy(() =>
  import('../features/landing/LandingPage').then((m) => ({
    default: m.LandingPage,
  })),
);

const ClientRemoteView = lazy(() =>
  import('../features/remote/ClientRemoteView').then((m) => ({
    default: m.ClientRemoteView,
  })),
);

export function App() {
  const [route, setRoute] = useState<AppRoute>(getCurrentAppRoute);

  const isSettingsHydrated = useSettingsStore((state) => state.isHydrated);
  const startupRolePreference = useSettingsStore((state) => state.startupRolePreference);

  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const nudgeSyncOffset = usePlayerStore((state) => state.nudgeSyncOffset);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);

  const previousVolumeRef = useRef<number>(0.85);
  const routeRef = useRef<AppRoute>(route);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  useEffect(() => {
    return subscribeAppRoute(setRoute);
  }, []);

  useEffect(() => {
    return registerPlaybackLifecycleGuards({
      onHardStop: () => {
        usePlayerStore.getState().reset();
      },
      onBackgroundPause: () => {
        const state = usePlayerStore.getState();
        if (state.status === 'playing' || state.introCountdown !== null) {
          state.pause();
        }
      },
    });
  }, []);

  useEffect(() => {
    void useSettingsStore.getState().hydrate();
    if (route.mode === 'host') {
      void useLibraryStore.getState().hydrate();
      void useSessionStore.getState().restoreHostSessionIfSaved();
      return;
    }
    const playerState = usePlayerStore.getState();
    if (playerState.activeTrack !== null || playerState.status !== 'idle') {
      playerState.reset();
    }
  }, [route.mode]);

  const hasRoomQuery =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('room');

  useEffect(() => {
    if (!isSettingsHydrated || route.mode !== 'landing' || hasRoomQuery) {
      return;
    }
    if (startupRolePreference === 'host') {
      navigateTo('/host');
    } else if (startupRolePreference === 'join') {
      navigateTo('/join');
    }
  }, [isSettingsHydrated, route.mode, hasRoomQuery, startupRolePreference]);

  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        window.dispatchEvent(new CustomEvent('kf:close-modal'));
        return true;
      }

      if (
        document.fullscreenElement !== null ||
        document.querySelector('[data-stage-fullscreen="true"]') !== null
      ) {
        window.dispatchEvent(new CustomEvent('kf:exit-stage-fullscreen'));
        return true;
      }

      if (document.querySelector('[data-stage-overlay="true"]') !== null) {
        window.dispatchEvent(new CustomEvent('kf:close-stage-overlay'));
        return true;
      }

      if (routeRef.current.mode === 'join') {
        navigateTo('/host');
        return true;
      }

      return false;
    });
  }, []);

  useEffect(() => {
    if (route.mode !== 'host') {
      return;
    }

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (event.code === 'Space') {
        if (tag === 'BUTTON' || tag === 'A' || target?.getAttribute('role') === 'button') {
          return;
        }
        if (usePlayerStore.getState().activeTrack) {
          event.preventDefault();
          void togglePlayPause();
        }
        return;
      }

      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (usePlayerStore.getState().activeTrack) {
          event.preventDefault();
          const delta = event.key === 'ArrowRight' ? 5000 : -5000;
          seekTo(Math.max(0, getCurrentTimeMs() + delta));
        }
        return;
      }

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('kf:toggle-stage-fullscreen'));
        return;
      }

      if (event.key === '[' || event.key === ']') {
        if (usePlayerStore.getState().activeTrack) {
          event.preventDefault();
          nudgeSyncOffset(event.key === ']' ? 100 : -100);
        }
        return;
      }

      if (event.key === 'm' || event.key === 'M') {
        event.preventDefault();
        const currentVol = usePlayerStore.getState().volume;
        if (currentVol > 0) {
          previousVolumeRef.current = currentVol;
          setVolume(0);
        } else {
          setVolume(previousVolumeRef.current > 0 ? previousVolumeRef.current : 0.85);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [route.mode, togglePlayPause, seekTo, getCurrentTimeMs, nudgeSyncOffset, setVolume]);

  return (
    <div
      className={
        route.mode === 'landing'
          ? 'min-h-dvh w-full bg-canvas text-ink'
          : 'h-dvh w-full overflow-hidden bg-canvas text-ink'
      }
    >
      {route.mode === 'join' ? (
        <Suspense
          fallback={
            <div className="h-dvh w-full bg-canvas p-6 flex flex-col justify-center max-w-md mx-auto">
              <Skeleton variant="card" count={3} />
            </div>
          }
        >
          <ClientRemoteView initialRoomId={route.roomId} initialJoinSecret={route.joinSecret} />
        </Suspense>
      ) : route.mode === 'landing' ? (
        <Suspense fallback={<div className="min-h-dvh w-full bg-canvas" />}>
          <LandingPage />
        </Suspense>
      ) : (
        <StageView />
      )}

      <ToastContainer />
    </div>
  );
}
