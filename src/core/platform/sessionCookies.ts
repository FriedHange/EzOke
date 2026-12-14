import type { SyncTransportMode } from '@/core/sync/SessionSyncAdapter';

const COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

export const CLIENT_SESSION_COOKIE = 'kf_client_session';
export const CLIENT_NICKNAME_COOKIE = 'kf_client_nickname';
export const HOST_SESSION_COOKIE = 'kf_host_session';
export const CLIENT_ID_COOKIE = 'kf_client_id';

export interface SavedClientSession {
  roomId: string;
  nickname: string;
  joinSecret?: string;
  joinPin?: string;
  mode: SyncTransportMode;
  lanUrl?: string;
  savedAt: number;
}

export interface SavedHostSession {
  roomId: string;
  joinSecret: string;
  joinPin: string;
  isRoomLocked: boolean;
  transportMode: SyncTransportMode;
  isHostActive: boolean;
  savedAt: number;
}

function getFallbackStorageKey(name: string): string {
  return `karaokeflow:cookie:${name}:v1`;
}

export function setSessionCookie(name: string, value: string, maxAgeSec = COOKIE_MAX_AGE_SEC): void {
  const encoded = encodeURIComponent(value);
  if (typeof document !== 'undefined') {
    try {
      const secureFlag =
        typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${name}=${encoded}; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax${secureFlag}`;
    } catch {
      // Ignore cookie write restrictions in sandboxed/file WebViews
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getFallbackStorageKey(name), value);
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function getSessionCookie(name: string): string | null {
  if (typeof document !== 'undefined' && typeof document.cookie === 'string') {
    try {
      const prefix = `${name}=`;
      const parts = document.cookie.split(';');
      for (const rawPart of parts) {
        const part = rawPart.trim();
        if (part.startsWith(prefix)) {
          const decoded = decodeURIComponent(part.slice(prefix.length));
          if (decoded.length > 0) {
            return decoded;
          }
        }
      }
    } catch {
      // Fall back to localStorage mirror
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const mirrored = window.localStorage.getItem(getFallbackStorageKey(name));
      if (mirrored && mirrored.length > 0) {
        return mirrored;
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

export function clearSessionCookie(name: string): void {
  if (typeof document !== 'undefined') {
    try {
      document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
    } catch {
      // Ignore
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(getFallbackStorageKey(name));
    } catch {
      // Ignore
    }
  }
}

export function saveClientSessionCookie(session: Omit<SavedClientSession, 'savedAt'>): void {
  const payload: SavedClientSession = {
    ...session,
    savedAt: Date.now(),
  };
  setSessionCookie(CLIENT_SESSION_COOKIE, JSON.stringify(payload));
  if (session.nickname.trim()) {
    setSessionCookie(CLIENT_NICKNAME_COOKIE, session.nickname.trim());
  }
}

export function loadClientSessionCookie(): SavedClientSession | null {
  const raw = getSessionCookie(CLIENT_SESSION_COOKIE);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SavedClientSession>;
    if (!parsed || typeof parsed.roomId !== 'string' || !parsed.roomId.trim()) {
      return null;
    }
    return {
      roomId: parsed.roomId.trim().toUpperCase(),
      nickname: typeof parsed.nickname === 'string' && parsed.nickname.trim() ? parsed.nickname.trim() : 'Guest',
      ...(typeof parsed.joinSecret === 'string' && parsed.joinSecret.trim()
        ? { joinSecret: parsed.joinSecret.trim() }
        : {}),
      ...(typeof parsed.joinPin === 'string' && parsed.joinPin.trim()
        ? { joinPin: parsed.joinPin.trim() }
        : {}),
      mode: parsed.mode === 'lan' ? 'lan' : 'online',
      ...(typeof parsed.lanUrl === 'string' && parsed.lanUrl.trim()
        ? { lanUrl: parsed.lanUrl.trim() }
        : {}),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearClientSessionCookie(): void {
  clearSessionCookie(CLIENT_SESSION_COOKIE);
}

export function loadSavedNicknameCookie(): string | null {
  return getSessionCookie(CLIENT_NICKNAME_COOKIE);
}

export function saveHostSessionCookie(session: Omit<SavedHostSession, 'savedAt'>): void {
  const payload: SavedHostSession = {
    ...session,
    savedAt: Date.now(),
  };
  setSessionCookie(HOST_SESSION_COOKIE, JSON.stringify(payload));
}

export function loadHostSessionCookie(): SavedHostSession | null {
  const raw = getSessionCookie(HOST_SESSION_COOKIE);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SavedHostSession>;
    if (
      !parsed ||
      typeof parsed.roomId !== 'string' ||
      !parsed.roomId.trim() ||
      typeof parsed.joinSecret !== 'string' ||
      !parsed.joinSecret.trim() ||
      typeof parsed.joinPin !== 'string' ||
      !parsed.joinPin.trim()
    ) {
      return null;
    }
    return {
      roomId: parsed.roomId.trim().toUpperCase(),
      joinSecret: parsed.joinSecret.trim(),
      joinPin: parsed.joinPin.trim(),
      isRoomLocked: Boolean(parsed.isRoomLocked),
      transportMode: parsed.transportMode === 'lan' ? 'lan' : 'online',
      isHostActive: Boolean(parsed.isHostActive),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearHostSessionCookie(): void {
  clearSessionCookie(HOST_SESSION_COOKIE);
}
