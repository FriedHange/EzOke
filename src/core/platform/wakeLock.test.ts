import { afterEach, describe, expect, it, vi } from 'vitest';
import { WakeLockManager } from './wakeLock';

describe('WakeLockManager', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('safely no-ops when navigator.wakeLock is unavailable', async () => {
    const manager = new WakeLockManager();
    expect(manager.isSupported()).toBe(false);
    expect(await manager.acquire()).toBe(false);
    expect(manager.isActive()).toBe(false);
    await manager.release();
    manager.destroy();
  });

  it('acquires, releases, and re-acquires on visibilitychange when supported', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const releaseSpy = vi.fn(async () => {
      sentinel.released = true;
      for (const cb of listeners.get('release') ?? []) {
        cb();
      }
    });
    const sentinel = {
      released: false,
      release: releaseSpy,
      addEventListener: (type: 'release', cb: () => void) => {
        if (!listeners.has(type)) {
          listeners.set(type, new Set());
        }
        listeners.get(type)!.add(cb);
      },
      removeEventListener: (type: 'release', cb: () => void) => {
        listeners.get(type)?.delete(cb);
      },
    };
    const requestSpy = vi.fn(async () => {
      sentinel.released = false;
      return sentinel;
    });

    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: requestSpy },
      configurable: true,
    });

    const manager = new WakeLockManager();
    expect(manager.isSupported()).toBe(true);
    expect(await manager.acquire()).toBe(true);
    expect(manager.isActive()).toBe(true);
    expect(requestSpy).toHaveBeenCalledWith('screen');

    // Simulate OS dropping the wake lock while tab was hidden, then returning visible
    sentinel.released = true;
    for (const cb of listeners.get('release') ?? []) {
      cb();
    }
    expect(manager.isActive()).toBe(false);

    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(requestSpy).toHaveBeenCalledTimes(2));

    await manager.release();
    expect(releaseSpy).toHaveBeenCalled();
    expect(manager.isActive()).toBe(false);
    manager.destroy();
  });
});
