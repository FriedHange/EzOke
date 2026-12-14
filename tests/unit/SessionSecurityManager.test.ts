import { describe, expect, it } from 'vitest';
import type { QueueItem } from '@/types/queue';
import type { TrackSummary } from '@/types/sync';
import type { Track } from '@/types/track';
import { SessionSecurityManager } from '@/core/sync/SessionSecurityManager';

function makeTrackSummary(id: string, songCode = '10001'): TrackSummary {
  return {
    id,
    songCode,
    title: `Song ${id}`,
    artist: 'Artist',
    durationMs: 180000,
    sourceType: 'local-audio',
  };
}

function makeQueueItem(
  queueId: string,
  trackId: string,
  addedByClientId?: string,
): QueueItem {
  const track: Track = {
    id: trackId,
    songCode: '10001',
    sourceType: 'local-audio',
    title: `Song ${trackId}`,
    artist: 'Artist',
    durationMs: 180000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 1,
  };
  return {
    queueId,
    track,
    addedBy: 'Guest',
    addedByClientId,
    addedAt: 1,
  };
}

describe('SessionSecurityManager', () => {
  it('generates high-entropy Room ID, 128-bit joinSecret, and 4-digit PIN', () => {
    const manager = new SessionSecurityManager();
    expect(manager.getRoomId()).toMatch(/^[A-Z2-9]{8}$/);
    expect(manager.getJoinSecret()).toMatch(/^[a-f0-9]{32}$/);
    expect(manager.getJoinPin()).toMatch(/^\d{4}$/);
  });

  it('rejects locked room, banned clients, and enforces 5-attempt PIN brute-force lockout', () => {
    let nowMs = 1_000_000;
    const manager = new SessionSecurityManager({ now: () => nowMs });
    const roomId = manager.getRoomId();
    const validPin = manager.getJoinPin();
    const wrongPin = validPin === '9999' ? '1111' : '9999';

    // 4 failed PIN attempts
    for (let i = 0; i < 4; i += 1) {
      const attempt = manager.handleJoinRequest({
        roomId,
        clientId: 'guest-1',
        nickname: 'Carlo',
        joinPin: wrongPin,
      });
      expect(attempt.status).toBe('rejected');
    }

    // 5th failed attempt triggers 60s lockout
    const fifth = manager.handleJoinRequest({
      roomId,
      clientId: 'guest-1',
      nickname: 'Carlo',
      joinPin: wrongPin,
    });
    expect(fifth.status).toBe('rejected');
    expect(fifth.reason).toContain('60 seconds');

    // Even valid PIN is blocked during 60s cooldown
    const duringCooldown = manager.handleJoinRequest({
      roomId,
      clientId: 'guest-1',
      nickname: 'Carlo',
      joinPin: validPin,
    });
    expect(duringCooldown.status).toBe('rejected');

    // Advance past 60s lockout -> valid PIN succeeds
    nowMs += 61_000;
    const recovered = manager.handleJoinRequest({
      roomId,
      clientId: 'guest-1',
      nickname: 'Carlo',
      joinPin: validPin,
    });
    expect(recovered.status).toBe('approved');
    expect(recovered.sessionToken).toBeTruthy();

    // Locked room rejects new guests
    manager.setRoomLocked(true);
    const lockedRes = manager.handleJoinRequest({
      roomId,
      clientId: 'guest-2',
      nickname: 'Mika',
      joinSecret: manager.getJoinSecret(),
    });
    expect(lockedRes).toMatchObject({
      status: 'rejected',
      reason: 'Room is locked by Host',
    });

    // Kicked & banned client cannot rejoin even after unlocking
    manager.setRoomLocked(false);
    manager.kickGuest('guest-1', true);
    const bannedRes = manager.handleJoinRequest({
      roomId,
      clientId: 'guest-1',
      nickname: 'Carlo',
      joinSecret: manager.getJoinSecret(),
    });
    expect(bannedRes.status).toBe('rejected');
    expect(bannedRes.reason).toContain('removed');
  });

  it('supports approval lobby and prevents spoofed token impersonation', () => {
    const manager = new SessionSecurityManager({
      config: { requireHostApproval: true },
    });
    const roomId = manager.getRoomId();
    const secret = manager.getJoinSecret();

    const pending = manager.handleJoinRequest({
      roomId,
      clientId: 'guest-a',
      nickname: 'Mika',
      joinSecret: secret,
    });
    expect(pending.status).toBe('pending');
    expect(pending.sessionToken).toBeUndefined();

    // Pending guest cannot reserve songs
    const blockedReserve = manager.validateReserveSong(
      {
        clientId: 'guest-a',
        sessionToken: 'forged',
        track: makeTrackSummary('t1'),
        priority: 'normal',
      },
      [],
    );
    expect(blockedReserve.ok).toBe(false);

    const approved = manager.approveGuest('guest-a');
    expect(approved?.status).toBe('approved');
    expect(approved?.sessionToken).toBeTruthy();

    // Invalid token is rejected even for approved guest
    const badTokenReserve = manager.validateReserveSong(
      {
        clientId: 'guest-a',
        sessionToken: 'wrong-token',
        track: makeTrackSummary('t1'),
        priority: 'normal',
      },
      [],
    );
    expect(badTokenReserve.ok).toBe(false);
  });

  it('enforces per-guest cap, cooldown, duplicate guard, and guest vs cohost permissions', () => {
    let nowMs = 5_000_000;
    const manager = new SessionSecurityManager({
      now: () => nowMs,
      config: { maxSongsPerGuest: 2, reserveCooldownSec: 5, allowGuestRemoteControls: false },
    });

    const joinA = manager.handleJoinRequest({
      roomId: manager.getRoomId(),
      clientId: 'guest-a',
      nickname: 'Ana',
      joinSecret: manager.getJoinSecret(),
    });
    const tokenA = joinA.sessionToken!;

    // First reservation succeeds
    const res1 = manager.validateReserveSong(
      { clientId: 'guest-a', sessionToken: tokenA, track: makeTrackSummary('t1'), priority: 'normal' },
      [],
    );
    expect(res1.ok).toBe(true);

    // Cooldown rejects rapid second reserve within 5s
    nowMs += 2_000;
    const cooldownErr = manager.validateReserveSong(
      { clientId: 'guest-a', sessionToken: tokenA, track: makeTrackSummary('t2'), priority: 'normal' },
      [makeQueueItem('q1', 't1', 'guest-a')],
    );
    expect(cooldownErr.ok).toBe(false);

    // Duplicate track rejected even after cooldown
    nowMs += 5_000;
    const dupErr = manager.validateReserveSong(
      { clientId: 'guest-a', sessionToken: tokenA, track: makeTrackSummary('t1'), priority: 'normal' },
      [makeQueueItem('q1', 't1', 'guest-a')],
    );
    expect(dupErr.ok).toBe(false);

    // Guest cannot reserve 'first' priority
    const firstErr = manager.validateReserveSong(
      { clientId: 'guest-a', sessionToken: tokenA, track: makeTrackSummary('t2'), priority: 'first' },
      [makeQueueItem('q1', 't1', 'guest-a')],
    );
    expect(firstErr.ok).toBe(false);

    // Per-guest cap (2 active songs) blocks 3rd song
    const capErr = manager.validateReserveSong(
      { clientId: 'guest-a', sessionToken: tokenA, track: makeTrackSummary('t3'), priority: 'normal' },
      [makeQueueItem('q1', 't1', 'guest-a'), makeQueueItem('q2', 't2', 'guest-a')],
    );
    expect(capErr.ok).toBe(false);

    // Guest can cancel only their own queue item
    const queue = [
      makeQueueItem('q1', 't1', 'guest-a'),
      makeQueueItem('q-other', 't9', 'guest-b'),
    ];
    expect(
      manager.validateCancelReservation({ clientId: 'guest-a', sessionToken: tokenA, queueId: 'q1' }, queue).ok,
    ).toBe(true);
    expect(
      manager.validateCancelReservation({ clientId: 'guest-a', sessionToken: tokenA, queueId: 'q-other' }, queue).ok,
    ).toBe(false);

    // Guest cannot send remote commands unless promoted or allowed
    expect(
      manager.validateRemoteCommand({ clientId: 'guest-a', sessionToken: tokenA, command: 'pause' }).ok,
    ).toBe(false);

    manager.promoteGuest('guest-a');
    expect(
      manager.validateRemoteCommand({ clientId: 'guest-a', sessionToken: tokenA, command: 'pause' }).ok,
    ).toBe(true);
    expect(
      manager.validateCancelReservation({ clientId: 'guest-a', sessionToken: tokenA, queueId: 'q-other' }, queue).ok,
    ).toBe(true);
  });

  it('rotates PIN/QR cleanly and redacts secrets from StateSnapshotPayload', () => {
    const manager = new SessionSecurityManager();
    const oldSecret = manager.getJoinSecret();
    const oldPin = manager.getJoinPin();

    const approved = manager.handleJoinRequest({
      roomId: manager.getRoomId(),
      clientId: 'guest-1',
      nickname: 'Carlo',
      joinSecret: oldSecret,
    });
    expect(approved.status).toBe('approved');

    const rotated = manager.rotatePinAndSecret();
    expect(rotated.joinSecret).not.toBe(oldSecret);

    // Old QR secret is rejected for new joins, while already-approved guest keeps working
    const staleJoin = manager.handleJoinRequest({
      roomId: manager.getRoomId(),
      clientId: 'guest-2',
      nickname: 'NewGuest',
      joinSecret: oldSecret,
    });
    expect(staleJoin.status).toBe('rejected');

    const snapshot = manager.buildSafeStateSnapshot({
      hostOnline: true,
      nowPlaying: null,
      playbackStatus: 'idle',
      currentTimeMs: 0,
      durationMs: 0,
      volume: 1,
      syncOffsetMs: 0,
      keyShift: 0,
      tempoRate: 1,
      guideMelodyEnabled: true,
      guideVocalLevel: 0,
      theme: {
        backgroundPreset: 'tropical-beach',
        dimPercent: 30,
        blurPx: 0,
        lyricFont: 'classic-bold',
        lyricFontScale: 1,
        sweepColor: 'gold',
        upcomingColor: 'chalk',
        strokeWidthPx: 3,
        outlineStyle: 'dark-outline',
        lyricLayout: 'bottom-third',
        lyricTransition: 'slide-up',
        introDelaySec: 3,
        introCardStyle: 'modern',
        showScoreOverlay: true,
      },
      queue: [],
    });

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain(rotated.joinSecret);
    expect(serialized).not.toContain(rotated.joinPin);
    expect(serialized).not.toContain(oldPin);
    expect(serialized).not.toContain(approved.sessionToken!);
    expect(snapshot.guests[0]).not.toHaveProperty('sessionToken');
  });
});
