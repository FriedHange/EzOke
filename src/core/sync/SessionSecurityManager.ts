import type { QueueItem } from '@/types/queue';
import type { SessionSecurityConfig } from '@/types/settings';
import type {
  CancelReservationPayload,
  ClientRole,
  GuestSessionInfo,
  JoinRequestPayload,
  JoinResultPayload,
  RemoteCommandPayload,
  ReserveSongPayload,
  StateSnapshotPayload,
} from '@/types/sync';

const ROOM_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_ID_LENGTH = 8;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 60_000;

interface InternalGuestRecord extends GuestSessionInfo {
  sessionToken: string;
}

interface PinAttemptState {
  count: number;
  lockedUntilMs: number;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; reason: string };

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function generateRoomId(): string {
  const bytes = getRandomBytes(ROOM_ID_LENGTH * 2);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < ROOM_ID_LENGTH; i += 1) {
    const val = bytes[i]!;
    if (val < 256 - (256 % ROOM_ID_ALPHABET.length)) {
      out += ROOM_ID_ALPHABET[val % ROOM_ID_ALPHABET.length];
    }
  }
  while (out.length < ROOM_ID_LENGTH) {
    const extra = getRandomBytes(1)[0]!;
    out += ROOM_ID_ALPHABET[extra % ROOM_ID_ALPHABET.length];
  }
  return out;
}

export function generateSecretToken(byteLength = 16): string {
  const bytes = getRandomBytes(byteLength);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateJoinPin(): string {
  const bytes = getRandomBytes(4);
  const num = (((bytes[0]! << 8) | bytes[1]!) % 9000) + 1000;
  return String(num);
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.round(Math.min(max, Math.max(min, value)));
}

export class SessionSecurityManager {
  private roomId: string;
  private joinSecret: string;
  private joinPin: string;
  private isRoomLocked = false;
  private config: SessionSecurityConfig;
  private readonly now: () => number;

  private readonly guests = new Map<string, InternalGuestRecord>();
  private readonly bannedClientIds = new Set<string>();
  private readonly failedPinAttempts = new Map<string, PinAttemptState>();
  private readonly lastReserveAtByClient = new Map<string, number>();

  constructor(options?: {
    config?: Partial<SessionSecurityConfig>;
    now?: () => number;
  }) {
    this.now = options?.now ?? (() => Date.now());
    this.roomId = generateRoomId();
    this.joinSecret = generateSecretToken(16);
    this.joinPin = generateJoinPin();
    this.config = {
      requireHostApproval: options?.config?.requireHostApproval ?? false,
      maxSongsPerGuest: clampInt(options?.config?.maxSongsPerGuest ?? 3, 1, 10),
      reserveCooldownSec: clampInt(options?.config?.reserveCooldownSec ?? 5, 0, 120),
      allowGuestRemoteControls: options?.config?.allowGuestRemoteControls ?? false,
    };
  }

  getRoomId(): string {
    return this.roomId;
  }

  getJoinSecret(): string {
    return this.joinSecret;
  }

  getJoinPin(): string {
    return this.joinPin;
  }

  isLocked(): boolean {
    return this.isRoomLocked;
  }

  getConfig(): SessionSecurityConfig {
    return { ...this.config };
  }

  setRoomLocked(locked: boolean): void {
    this.isRoomLocked = locked;
  }

  updateConfig(patch: Partial<SessionSecurityConfig>): SessionSecurityConfig {
    this.config = {
      requireHostApproval: patch.requireHostApproval ?? this.config.requireHostApproval,
      maxSongsPerGuest:
        patch.maxSongsPerGuest !== undefined
          ? clampInt(patch.maxSongsPerGuest, 1, 10)
          : this.config.maxSongsPerGuest,
      reserveCooldownSec:
        patch.reserveCooldownSec !== undefined
          ? clampInt(patch.reserveCooldownSec, 0, 120)
          : this.config.reserveCooldownSec,
      allowGuestRemoteControls:
        patch.allowGuestRemoteControls ?? this.config.allowGuestRemoteControls,
    };
    return this.getConfig();
  }

  restoreSession(saved: {
    roomId: string;
    joinSecret: string;
    joinPin: string;
    isRoomLocked?: boolean;
  }): void {
    const cleanRoom = saved.roomId.trim().toUpperCase();
    const cleanSecret = saved.joinSecret.trim();
    const cleanPin = saved.joinPin.trim();
    if (!cleanRoom || !cleanSecret || !cleanPin) {
      return;
    }
    this.roomId = cleanRoom;
    this.joinSecret = cleanSecret;
    this.joinPin = cleanPin;
    this.isRoomLocked = Boolean(saved.isRoomLocked);
  }

  rotatePinAndSecret(): { joinSecret: string; joinPin: string } {
    this.joinSecret = generateSecretToken(16);
    this.joinPin = generateJoinPin();
    this.failedPinAttempts.clear();
    return { joinSecret: this.joinSecret, joinPin: this.joinPin };
  }

  newPartySession(): { roomId: string; joinSecret: string; joinPin: string } {
    this.roomId = generateRoomId();
    this.joinSecret = generateSecretToken(16);
    this.joinPin = generateJoinPin();
    this.isRoomLocked = false;
    this.guests.clear();
    this.bannedClientIds.clear();
    this.failedPinAttempts.clear();
    this.lastReserveAtByClient.clear();
    return {
      roomId: this.roomId,
      joinSecret: this.joinSecret,
      joinPin: this.joinPin,
    };
  }

  handleJoinRequest(req: JoinRequestPayload): JoinResultPayload {
    const clientId = req.clientId.trim();
    const nickname = req.nickname.trim().slice(0, 24) || 'Guest';
    const currentNow = this.now();

    if (!clientId) {
      return { clientId: '', status: 'rejected', reason: 'Missing client identifier.' };
    }

    if (req.roomId.trim().toUpperCase() !== this.roomId) {
      return { clientId, status: 'rejected', reason: 'Room ID does not match active session.' };
    }

    if (this.bannedClientIds.has(clientId)) {
      return {
        clientId,
        status: 'rejected',
        reason: 'You have been removed from this party session.',
      };
    }

    if (this.isRoomLocked) {
      return { clientId, status: 'rejected', reason: 'Room is locked by Host' };
    }

    const secretProvided = Boolean(req.joinSecret?.trim());
    const pinProvided = req.joinPin !== undefined && req.joinPin.trim().length > 0;

    if (secretProvided) {
      if (req.joinSecret!.trim() !== this.joinSecret) {
        return { clientId, status: 'rejected', reason: 'QR join token is invalid or expired.' };
      }
      this.failedPinAttempts.delete(clientId);
    } else if (pinProvided) {
      const attempt = this.failedPinAttempts.get(clientId);
      if (attempt && attempt.lockedUntilMs > currentNow) {
        return {
          clientId,
          status: 'rejected',
          reason: 'Too many failed PIN attempts. Wait 60 seconds and try again.',
        };
      }

      if (req.joinPin!.trim() !== this.joinPin) {
        const previousExpired =
          attempt !== undefined && attempt.lockedUntilMs > 0 && attempt.lockedUntilMs <= currentNow;
        const nextCount = (previousExpired ? 0 : (attempt?.count ?? 0)) + 1;
        const lockedUntilMs = nextCount >= MAX_PIN_ATTEMPTS ? currentNow + PIN_LOCKOUT_MS : 0;
        this.failedPinAttempts.set(clientId, { count: nextCount, lockedUntilMs });
        return {
          clientId,
          status: 'rejected',
          reason:
            nextCount >= MAX_PIN_ATTEMPTS
              ? 'Too many failed PIN attempts. Locked for 60 seconds.'
              : 'Incorrect Room PIN.',
        };
      }

      this.failedPinAttempts.delete(clientId);
    } else {
      return {
        clientId,
        status: 'rejected',
        reason: 'Scan the Host QR code or enter the 4-digit Room PIN.',
      };
    }

    const existing = this.guests.get(clientId);
    if (existing && existing.status === 'approved') {
      existing.nickname = nickname;
      existing.lastActiveAt = currentNow;
      return {
        clientId,
        status: 'approved',
        sessionToken: existing.sessionToken,
        role: existing.role,
      };
    }

    if (this.config.requireHostApproval) {
      const pendingRecord: InternalGuestRecord = {
        clientId,
        nickname,
        role: 'guest',
        status: 'pending',
        joinedAt: existing?.joinedAt ?? currentNow,
        lastActiveAt: currentNow,
        sessionToken: '',
      };
      this.guests.set(clientId, pendingRecord);
      return {
        clientId,
        status: 'pending',
        reason: 'Waiting for Host approval...',
      };
    }

    const sessionToken = generateSecretToken(16);
    const approvedRecord: InternalGuestRecord = {
      clientId,
      nickname,
      role: 'guest',
      status: 'approved',
      joinedAt: currentNow,
      lastActiveAt: currentNow,
      sessionToken,
    };
    this.guests.set(clientId, approvedRecord);

    return {
      clientId,
      status: 'approved',
      sessionToken,
      role: 'guest',
    };
  }

  approveGuest(clientId: string): JoinResultPayload | null {
    const record = this.guests.get(clientId);
    if (!record || this.bannedClientIds.has(clientId)) {
      return null;
    }

    const sessionToken = record.sessionToken || generateSecretToken(16);
    record.status = 'approved';
    record.sessionToken = sessionToken;
    record.lastActiveAt = this.now();

    return {
      clientId,
      status: 'approved',
      sessionToken,
      role: record.role,
    };
  }

  denyGuest(clientId: string): JoinResultPayload | null {
    const record = this.guests.get(clientId);
    if (!record) {
      return null;
    }
    this.guests.delete(clientId);
    return {
      clientId,
      status: 'rejected',
      reason: 'Host declined join request.',
    };
  }

  setGuestRole(clientId: string, role: ClientRole): GuestSessionInfo | null {
    const record = this.guests.get(clientId);
    if (!record || record.status !== 'approved') {
      return null;
    }
    record.role = role;
    return this.toPublicGuest(record);
  }

  promoteGuest(clientId: string): GuestSessionInfo | null {
    return this.setGuestRole(clientId, 'cohost');
  }

  demoteGuest(clientId: string): GuestSessionInfo | null {
    return this.setGuestRole(clientId, 'guest');
  }

  kickGuest(clientId: string, ban = true): void {
    this.guests.delete(clientId);
    this.lastReserveAtByClient.delete(clientId);
    if (ban) {
      this.bannedClientIds.add(clientId);
    }
  }

  validateReserveSong(
    payload: ReserveSongPayload,
    activeQueue: QueueItem[],
  ): ValidationResult<GuestSessionInfo> {
    const auth = this.authenticateClient(payload.clientId, payload.sessionToken);
    if (!auth.ok) {
      return auth;
    }

    const guest = auth.value;
    if (payload.priority === 'first' && guest.role !== 'cohost') {
      return { ok: false, reason: 'Only Host or Co-Host can reserve first in queue.' };
    }

    if (activeQueue.some((item) => item.track.id === payload.track.id)) {
      return { ok: false, reason: 'This song is already reserved in the queue.' };
    }

    if (guest.role === 'guest') {
      const activeCount = activeQueue.filter(
        (item) => item.addedByClientId === guest.clientId,
      ).length;
      if (activeCount >= this.config.maxSongsPerGuest) {
        return {
          ok: false,
          reason: `Guest queue limit reached (${this.config.maxSongsPerGuest} active songs max).`,
        };
      }

      const currentNow = this.now();
      const lastReserveAt = this.lastReserveAtByClient.get(guest.clientId) ?? 0;
      const cooldownMs = this.config.reserveCooldownSec * 1000;
      if (cooldownMs > 0 && lastReserveAt > 0 && currentNow - lastReserveAt < cooldownMs) {
        const waitSec = Math.ceil((cooldownMs - (currentNow - lastReserveAt)) / 1000);
        return {
          ok: false,
          reason: `Please wait ${waitSec}s before reserving another song.`,
        };
      }
      this.lastReserveAtByClient.set(guest.clientId, currentNow);
    }

    return { ok: true, value: this.toPublicGuest(guest) };
  }

  validateCancelReservation(
    payload: CancelReservationPayload,
    activeQueue: QueueItem[],
  ): ValidationResult<QueueItem> {
    const auth = this.authenticateClient(payload.clientId, payload.sessionToken);
    if (!auth.ok) {
      return auth;
    }

    const targetItem = activeQueue.find((item) => item.queueId === payload.queueId);
    if (!targetItem) {
      return { ok: false, reason: 'Queued song no longer exists.' };
    }

    const guest = auth.value;
    if (guest.role !== 'cohost' && targetItem.addedByClientId !== guest.clientId) {
      return { ok: false, reason: 'Guests can cancel only their own reservations.' };
    }

    return { ok: true, value: targetItem };
  }

  validateRemoteCommand(payload: RemoteCommandPayload): ValidationResult<GuestSessionInfo> {
    const auth = this.authenticateClient(payload.clientId, payload.sessionToken);
    if (!auth.ok) {
      return auth;
    }

    const guest = auth.value;
    if (guest.role !== 'cohost' && !this.config.allowGuestRemoteControls) {
      return { ok: false, reason: 'Remote controls are restricted to Host and Co-Hosts.' };
    }

    return { ok: true, value: this.toPublicGuest(guest) };
  }

  getPublicGuests(): GuestSessionInfo[] {
    const list: GuestSessionInfo[] = [];
    for (const record of this.guests.values()) {
      list.push(this.toPublicGuest(record));
    }
    return list;
  }

  buildSafeStateSnapshot(
    input: Omit<StateSnapshotPayload, 'roomId' | 'isRoomLocked' | 'guests' | 'security'>,
  ): StateSnapshotPayload {
    return {
      ...input,
      roomId: this.roomId,
      isRoomLocked: this.isRoomLocked,
      guests: this.getPublicGuests(),
      security: this.getConfig(),
    };
  }

  private authenticateClient(
    clientId: string,
    sessionToken: string,
  ): ValidationResult<InternalGuestRecord> {
    const cleanId = clientId.trim();
    const cleanToken = sessionToken.trim();
    if (!cleanId || !cleanToken) {
      return { ok: false, reason: 'Missing session credentials.' };
    }

    if (this.bannedClientIds.has(cleanId)) {
      return { ok: false, reason: 'Client is banned from this session.' };
    }

    const record = this.guests.get(cleanId);
    if (!record || record.status !== 'approved') {
      return { ok: false, reason: 'Client is not approved for this session.' };
    }

    if (record.sessionToken !== cleanToken) {
      return { ok: false, reason: 'Invalid or expired session token.' };
    }

    record.lastActiveAt = this.now();
    return { ok: true, value: record };
  }

  private toPublicGuest(record: InternalGuestRecord): GuestSessionInfo {
    return {
      clientId: record.clientId,
      nickname: record.nickname,
      role: record.role,
      status: record.status,
      joinedAt: record.joinedAt,
      lastActiveAt: record.lastActiveAt,
    };
  }
}
