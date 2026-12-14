import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components';
import { ClientRemoteView } from '@/features/remote';
import { clearClientSessionCookie, clearHostSessionCookie } from '@/core/platform/sessionCookies';
import * as bundledCatalogModule from '@/core/storage/bundledCatalog';
import { useSessionStore } from '@/store/sessionStore';
import type { StateSnapshotPayload, TrackSummary } from '@/types/sync';

const ORIGINAL_JOIN_ROOM = useSessionStore.getState().joinRoom;
const ORIGINAL_LEAVE_ROOM = useSessionStore.getState().leaveRoom;
const ORIGINAL_SEND_RESERVE = useSessionStore.getState().sendReserveSong;
const ORIGINAL_SEND_CANCEL = useSessionStore.getState().sendCancelReservation;
const ORIGINAL_SEND_COMMAND = useSessionStore.getState().sendRemoteCommand;

const CATALOG_TRACKS: TrackSummary[] = [
  {
    id: 't-1',
    songCode: '10001',
    title: 'Buwan',
    artist: 'Juan Karlos',
    durationMs: 245000,
    sourceType: 'local-audio',
  },
  {
    id: 't-2',
    songCode: '10002',
    title: 'Huling El Bimbo',
    artist: 'Eraserheads',
    durationMs: 320000,
    sourceType: 'local-midi-kar',
  },
];

function makeSnapshot(overrides: Partial<StateSnapshotPayload> = {}): StateSnapshotPayload {
  return {
    roomId: 'K7M9P2X4',
    isRoomLocked: false,
    hostOnline: true,
    nowPlaying: CATALOG_TRACKS[0]!,
    playbackStatus: 'playing',
    currentTimeMs: 12000,
    durationMs: 245000,
    volume: 0.9,
    syncOffsetMs: 0,
    keyShift: 0,
    tempoRate: 1,
    guideMelodyEnabled: true,
    guideVocalLevel: 0,
    theme: {
      backgroundPreset: 'tropical-beach',
      dimPercent: 35,
      blurPx: 4,
      lyricFont: 'classic-bold',
      lyricFontScale: 1,
      sweepColor: 'gold',
      upcomingColor: 'chalk',
      strokeWidthPx: 3,
      lyricLayout: 'bottom-third',
      showScoreOverlay: true,
      introDelaySec: 3,
      lyricTransition: 'slide-up',
      outlineStyle: 'dark-outline',
      introCardStyle: 'modern',
    },
    queue: [
      {
        queueId: 'q-mine',
        track: {
          ...CATALOG_TRACKS[0]!,
          syncOffsetMs: 0,
          isFavorite: false,
          createdAt: 1000,
        },
        addedBy: 'Carlo',
        addedByClientId: 'client-me',
        addedAt: 1000,
      },
      {
        queueId: 'q-other',
        track: {
          ...CATALOG_TRACKS[1]!,
          syncOffsetMs: 0,
          isFavorite: false,
          createdAt: 2000,
        },
        addedBy: 'Mika',
        addedByClientId: 'client-other',
        addedAt: 2000,
      },
    ],
    guests: [],
    security: {
      requireHostApproval: false,
      maxSongsPerGuest: 3,
      reserveCooldownSec: 5,
      allowGuestRemoteControls: false,
    },
    ...overrides,
  };
}

function resetSessionStore() {
  clearClientSessionCookie();
  clearHostSessionCookie();
  useToastStore.getState().clearToasts();
  useSessionStore.setState({
    transportMode: 'online',
    clientId: 'client-me',
    clientStatus: 'idle',
    clientError: null,
    clientRole: 'guest',
    clientRoomId: null,
    remoteSnapshot: null,
    remoteCatalog: [],
    lastToast: null,
    joinRoom: ORIGINAL_JOIN_ROOM,
    leaveRoom: ORIGINAL_LEAVE_ROOM,
    sendReserveSong: ORIGINAL_SEND_RESERVE,
    sendCancelReservation: ORIGINAL_SEND_CANCEL,
    sendRemoteCommand: ORIGINAL_SEND_COMMAND,
  });
}

describe('ClientRemoteView', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('auto-joins when QR ?room and ?t secret are supplied and shows pending/rejected states', async () => {
    const user = userEvent.setup();
    const joinMock = vi.fn().mockResolvedValue(undefined);
    useSessionStore.setState({ joinRoom: joinMock });

    render(<ClientRemoteView initialRoomId="K7M9P2X4" initialJoinSecret="secret123" />);
    expect(joinMock).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: 'K7M9P2X4',
        joinSecret: 'secret123',
      }),
    );

    cleanup();
    resetSessionStore();
    const manualJoinMock = vi.fn().mockResolvedValue(undefined);
    useSessionStore.setState({
      joinRoom: manualJoinMock,
      clientStatus: 'rejected',
      clientError: 'Room is locked by Host',
    });

    render(<ClientRemoteView />);
    expect(screen.getByRole('alert')).toHaveTextContent('Room is locked by Host');

    fireEvent.change(screen.getByLabelText(/room id/i), { target: { value: 'ABCD1234' } });
    fireEvent.change(screen.getByLabelText(/4-digit pin/i), { target: { value: '4567' } });
    await user.click(screen.getByRole('button', { name: /join party room/i }));

    expect(manualJoinMock).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: 'ABCD1234',
        joinPin: '4567',
      }),
    );
  });

  it('renders 4-tab connected songbook, guest queue cancellation guard, and role-aware remote', async () => {
    const user = userEvent.setup();
    const reserveMock = vi.fn().mockResolvedValue(true);
    const cancelMock = vi.fn().mockResolvedValue(true);
    const commandMock = vi.fn().mockResolvedValue(true);

    useSessionStore.setState({
      clientStatus: 'approved',
      clientRole: 'guest',
      clientRoomId: 'K7M9P2X4',
      remoteCatalog: CATALOG_TRACKS,
      remoteSnapshot: makeSnapshot(),
      sendReserveSong: reserveMock,
      sendCancelReservation: cancelMock,
      sendRemoteCommand: commandMock,
    });

    render(<ClientRemoteView />);

    expect(screen.getByText('On TV Now')).toBeInTheDocument();
    expect(screen.getByText(/buwan — juan karlos/i)).toBeInTheDocument();

    // Tab 1: Songbook lookup by 5-digit code + Reserve
    fireEvent.change(screen.getByLabelText(/search host songbook/i), {
      target: { value: '10002' },
    });
    expect(screen.queryByText('Buwan')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reserve huling el bimbo/i }));
    expect(reserveMock).toHaveBeenCalledWith(CATALOG_TRACKS[1], 'normal');

    // Tab 3: Queue allows canceling own item only
    await user.click(screen.getByRole('button', { name: /queue \(2\)/i }));
    const queueList = screen.getByRole('list', { name: /queued tracks/i });
    expect(
      within(queueList).getByRole('button', { name: /remove buwan from queue/i }),
    ).toBeInTheDocument();
    expect(
      within(queueList).queryByRole('button', { name: /remove huling el bimbo from queue/i }),
    ).not.toBeInTheDocument();

    await user.click(within(queueList).getByRole('button', { name: /remove buwan from queue/i }));
    expect(cancelMock).toHaveBeenCalledWith('q-mine');

    // Tab 4: Remote keypad works for Guest while Play is disabled
    await user.click(screen.getByRole('button', { name: /remote/i }));
    expect(screen.getByRole('button', { name: /^pause$/i })).toBeDisabled();
    for (const digit of ['1', '0', '0', '0', '1']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${digit}$`) }));
    }
    await user.click(screen.getByRole('button', { name: /^reserve$/i }));
    expect(reserveMock).toHaveBeenLastCalledWith(CATALOG_TRACKS[0], 'normal');

    // Reserve should never emit multiple client toasts when lastToast / TOAST_EVENT fires once
    expect(useToastStore.getState().toasts).toHaveLength(0);
    useToastStore.getState().showToast({
      title: 'Reserved: Buwan',
      variant: 'success',
    });
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('resolves bundled songbook codes on /join Remote tab even when omitted from host delta remoteCatalog', async () => {
    const user = userEvent.setup();
    const reserveMock = vi.fn().mockResolvedValue(true);
    vi.spyOn(bundledCatalogModule, 'loadBundledYouTubeCatalog').mockResolvedValue({
      version: 'test',
      tracks: [
        {
          id: 'yt:aqz-KE-bpKQ',
          songCode: '10011',
          sourceType: 'youtube-pip',
          youtubeVideoId: 'aqz-KE-bpKQ',
          title: 'Open Arms Karaoke',
          artist: 'Journey',
          durationMs: 195000,
          syncOffsetMs: 0,
          isFavorite: false,
          catalogOrigin: 'bundled',
          createdAt: 1000,
        },
      ],
    });

    useSessionStore.setState({
      clientStatus: 'approved',
      clientRole: 'guest',
      clientRoomId: 'K7M9P2X4',
      remoteCatalog: [
        {
          id: 'delta-only',
          songCode: '99991',
          title: 'Custom Host Song',
          artist: 'Host',
          durationMs: 180000,
          sourceType: 'local-audio',
        },
      ],
      remoteSnapshot: makeSnapshot(),
      sendReserveSong: reserveMock,
    });

    render(<ClientRemoteView />);

    await user.click(screen.getByRole('button', { name: /remote/i }));
    // Enter bundled code 10011 which is in mergedCatalog, not in remoteCatalog
    for (const digit of ['1', '0', '0', '1', '1']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${digit}$`) }));
    }

    expect(screen.queryByText(/No song registered for code 10011/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Open Arms Karaoke — Journey/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^reserve$/i }));
    expect(reserveMock).toHaveBeenCalledWith(
      expect.objectContaining({ songCode: '10011' }),
      'normal',
    );
  });
});
