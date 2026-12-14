import { Capacitor } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
  removeEventListener(type: 'release', listener: () => void): void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

export class WakeLockManager {
  private sentinel: WakeLockSentinelLike | null = null;
  private nativeKeepAwakeHeld = false;
  private shouldHold = false;
  private visibilityListenerBound = false;

  private readonly handleVisibilityChange = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      this.shouldHold &&
      !this.isActive()
    ) {
      void this.requestSentinel();
    }
  };

  private readonly handleSentinelRelease = () => {
    this.sentinel = null;
  };

  isSupported(): boolean {
    if (Capacitor.isNativePlatform()) {
      return true;
    }
    if (typeof navigator === 'undefined') {
      return false;
    }
    const nav = navigator as Navigator & NavigatorWithWakeLock;
    return typeof nav.wakeLock?.request === 'function';
  }

  isActive(): boolean {
    if (Capacitor.isNativePlatform()) {
      return this.nativeKeepAwakeHeld;
    }
    return this.sentinel !== null && !this.sentinel.released;
  }

  async acquire(): Promise<boolean> {
    this.shouldHold = true;
    if (Capacitor.isNativePlatform()) {
      try {
        await KeepAwake.keepAwake();
        this.nativeKeepAwakeHeld = true;
        return true;
      } catch {
        this.nativeKeepAwakeHeld = false;
        return false;
      }
    }
    this.bindVisibilityListener();
    return this.requestSentinel();
  }

  async release(): Promise<void> {
    this.shouldHold = false;
    if (Capacitor.isNativePlatform()) {
      if (this.nativeKeepAwakeHeld) {
        this.nativeKeepAwakeHeld = false;
        try {
          await KeepAwake.allowSleep();
        } catch {
          // Ignore native allowSleep failures on teardown.
        }
      }
      return;
    }

    const current = this.sentinel;
    this.sentinel = null;
    if (!current) {
      return;
    }

    try {
      current.removeEventListener('release', this.handleSentinelRelease);
      if (!current.released) {
        await current.release();
      }
    } catch {
      // Ignore release errors when browser already dropped the lock.
    }
  }

  destroy(): void {
    void this.release();
    if (typeof document !== 'undefined' && this.visibilityListenerBound) {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityListenerBound = false;
    }
  }

  private bindVisibilityListener(): void {
    if (typeof document === 'undefined' || this.visibilityListenerBound) {
      return;
    }
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerBound = true;
  }

  private async requestSentinel(): Promise<boolean> {
    if (!this.isSupported() || !this.shouldHold) {
      return false;
    }
    if (this.isActive()) {
      return true;
    }

    const nav = navigator as Navigator & NavigatorWithWakeLock;
    try {
      const sentinel = await nav.wakeLock!.request('screen');
      if (!this.shouldHold) {
        void sentinel.release().catch(() => {});
        return false;
      }
      sentinel.addEventListener('release', this.handleSentinelRelease);
      this.sentinel = sentinel;
      return true;
    } catch {
      this.sentinel = null;
      return false;
    }
  }
}

export const wakeLockManager = new WakeLockManager();
