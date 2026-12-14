import type { SyncTransportMode } from './SessionSyncAdapter';

export interface ParsedRoomCredentials {
  roomId: string;
  joinSecret?: string;
  joinPin?: string;
  mode?: SyncTransportMode;
  lanUrl?: string;
}

const ROOM_ID_REGEX = /^[A-Z0-9]{4,12}$/;
const PIN_REGEX = /^\d{4}$/;

/**
 * Strip any URL/domain from a scanned QR code or pasted invite link and extract only
 * the credentials required to join a KaraokeFlow room.
 *
 * Supported formats:
 * - Full URL: `https://example.com/join?room=K7M9P2X4&t=abc123...`
 * - Remote URL: `https://example.com/remote/K7M9P2X4?t=abc123...`
 * - Relative path: `/join?room=K7M9P2X4&pin=1234`
 * - Query string: `room=K7M9P2X4&t=abc123`
 * - Compact credential format: `K7M9P2X4:1234` or `K7M9P2X4 1234`
 */
export function parseRoomJoinCredentials(rawInput: string): ParsedRoomCredentials | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return null;
  }

  // 1. Try URL / path / query-string parsing
  const looksLikeUrlOrQuery =
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.includes('room=') ||
    trimmed.includes('/join') ||
    trimmed.includes('/remote/');

  if (looksLikeUrlOrQuery) {
    let parsedUrl: URL | null;
    try {
      if (/^https?:\/\//i.test(trimmed)) {
        parsedUrl = new URL(trimmed);
      } else if (trimmed.startsWith('/')) {
        parsedUrl = new URL(`https://karaokeflow.local${trimmed}`);
      } else if (trimmed.includes('room=')) {
        const query = trimmed.startsWith('?') ? trimmed : `?${trimmed}`;
        parsedUrl = new URL(`https://karaokeflow.local/join${query}`);
      } else {
        parsedUrl = new URL(`https://${trimmed}`);
      }
    } catch {
      parsedUrl = null;
    }

    if (parsedUrl) {
      const params = parsedUrl.searchParams;
      let roomId = (params.get('room') ?? params.get('roomId') ?? '').trim().toUpperCase();

      if (!roomId) {
        const remoteMatch = /\/remote\/([^/?#]+)/i.exec(parsedUrl.pathname);
        if (remoteMatch?.[1]) {
          roomId = decodeURIComponent(remoteMatch[1]).trim().toUpperCase();
        }
      }

      if (ROOM_ID_REGEX.test(roomId)) {
        const joinSecret = (params.get('t') ?? params.get('token') ?? params.get('secret') ?? '').trim();
        const rawPin = (params.get('pin') ?? '').replace(/\D/g, '').slice(0, 4);
        const modeParam = params.get('mode')?.trim().toLowerCase();
        const mode: SyncTransportMode | undefined =
          modeParam === 'lan' ? 'lan' : modeParam === 'online' ? 'online' : undefined;
        const lanUrl = params.get('lan')?.trim() || params.get('lanUrl')?.trim() || undefined;

        return {
          roomId,
          ...(joinSecret ? { joinSecret } : {}),
          ...(PIN_REGEX.test(rawPin) ? { joinPin: rawPin } : {}),
          ...(mode ? { mode } : {}),
          ...(lanUrl ? { lanUrl } : {}),
        };
      }
    }
  }

  // 2. Compact credential text: "K7M9P2X4:1234" or "K7M9P2X4 1234"
  const compactMatch = /^([A-Za-z0-9]{4,12})[:\s-]+(\d{4})$/.exec(trimmed);
  if (compactMatch) {
    return {
      roomId: compactMatch[1]!.toUpperCase(),
      joinPin: compactMatch[2]!,
    };
  }

  // 3. Bare room ID only (8 chars)
  const bareUpper = trimmed.toUpperCase();
  if (/^[A-Z0-9]{8}$/.test(bareUpper)) {
    return { roomId: bareUpper };
  }

  return null;
}
