import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionSyncAdapter } from '@/core/sync/SessionSyncAdapter';
import { setSessionSyncAdapterFactory, useSessionStore } from '@/store/sessionStore';
import { HostRoomModal } from './HostRoomModal';

function createNoopAdapter(): SessionSyncAdapter {
  return {
    mode: 'online',
    getStatus: () => 'connected',
    connect: async () => {},
    disconnect: async () => {},
    send: async () => {},
    onMessage: () => () => {},
    onStatusChange: () => () => {},
  };
}

describe('HostRoomModal', () => {
  afterEach(async () => {
    cleanup();
    await useSessionStore.getState().stopHostRoom();
    setSessionSyncAdapterFactory(null);
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await useSessionStore.getState().stopHostRoom();
    setSessionSyncAdapterFactory(() => createNoopAdapter());
  });

  it('keeps Room ID/PIN hidden and greyed-out/disabled until Start room is clicked', async () => {
    const user = userEvent.setup();
    render(<HostRoomModal open onClose={() => {}} />);

    // Inactive: Room Code & Join PIN are blank placeholders and Start room stands out
    expect(screen.getByTestId('host-room-id')).toHaveTextContent('—');
    expect(screen.getByTestId('host-join-pin')).toHaveTextContent('—');

    const startBtn = screen.getByRole('button', { name: /start room/i });
    expect(startBtn).toBeEnabled();

    expect(screen.getByRole('button', { name: /online cloud/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /offline lan/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /copy join link/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /open client view/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /lock room/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /rotate pin/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /new party session/i })).toBeDisabled();
    expect(screen.getByRole('switch', { name: /require host approval/i })).toBeDisabled();
    expect(screen.getByRole('switch', { name: /allow guests remote controls/i })).toBeDisabled();

    // Start room generates live credentials and unlocks workspace
    await user.click(startBtn);

    const liveRoomId = useSessionStore.getState().roomId;
    const livePin = useSessionStore.getState().joinPin;
    expect(liveRoomId).toMatch(/^[A-Z0-9]{8}$/);
    expect(livePin).toMatch(/^\d{4}$/);
    expect(screen.getByTestId('host-room-id')).toHaveTextContent(liveRoomId);
    expect(screen.getByTestId('host-join-pin')).toHaveTextContent(livePin);

    expect(screen.getByRole('button', { name: /copy join link/i })).toBeEnabled();
    expect(screen.getByRole('link', { name: /open client view/i })).toHaveAttribute(
      'href',
      expect.stringContaining(`/join?room=${liveRoomId}`),
    );
    expect(screen.getByRole('switch', { name: /require host approval/i })).toBeEnabled();

    // Stop room clears generated credentials and returns to greyed-out Start room state
    await user.click(screen.getByRole('button', { name: /stop room/i }));
    expect(screen.getByTestId('host-room-id')).toHaveTextContent('—');
    expect(screen.getByTestId('host-join-pin')).toHaveTextContent('—');
    expect(screen.getByRole('button', { name: /start room/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /copy join link/i })).toBeDisabled();
  });
});
