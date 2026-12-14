import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import { SettingsView } from './SettingsView';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SettingsView', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      theme: 'dark',
      lyricFontScale: 1.0,
      preferKaraokeSearchSuffix: true,
      startupRolePreference: 'ask',
      selfHostedCatalogUrl: undefined,
      lanRelayUrl: undefined,
      securityConfig: {
        requireHostApproval: false,
        maxSongsPerGuest: 3,
        reserveCooldownSec: 5,
        allowGuestRemoteControls: false,
      },
      storageStats: {
        trackCount: 3,
        lyricsCount: 2,
        cachedLyricsCount: 1,
        mediaBlobCount: 3,
        mediaBytesEstimate: 4096,
      },
    });
  });

  it('switches theme, updates security & endpoints, and renders storage stats', async () => {
    const user = userEvent.setup();
    const getStatsSpy = vi.fn().mockResolvedValue({
      trackCount: 3,
      lyricsCount: 2,
      cachedLyricsCount: 1,
      mediaBlobCount: 3,
      mediaBytesEstimate: 4096,
    });
    const setThemeSpy = vi.fn();
    const setSuffixSpy = vi.fn();
    const setStartupSpy = vi.fn();
    const updateSecuritySpy = vi.fn();
    const setCatalogSpy = vi.fn();
    const setRelaySpy = vi.fn();
    const restoreStarterSpy = vi.fn().mockResolvedValue(4);

    useSettingsStore.setState({
      getStorageStats: getStatsSpy,
      setTheme: setThemeSpy,
      setPreferKaraokeSearchSuffix: setSuffixSpy,
      setStartupRolePreference: setStartupSpy,
      updateSecurityConfig: updateSecuritySpy,
      setSelfHostedCatalogUrl: setCatalogSpy,
      setLanRelayUrl: setRelaySpy,
    });
    useLibraryStore.setState({
      restoreStarterSongbook: restoreStarterSpy,
    });

    render(<SettingsView />);

    expect(getStatsSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('4.0 KB')).toBeInTheDocument();
    expect(screen.getByText('Keyboard Shortcuts')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Light paper' }));
    expect(setThemeSpy).toHaveBeenCalledWith('light');

    await user.click(screen.getByRole('button', { name: 'Host TV Stage' }));
    expect(setStartupSpy).toHaveBeenCalledWith('host');

    await user.click(screen.getByRole('button', { name: 'Restore Starter Songbook' }));
    expect(restoreStarterSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('switch', { name: /Append .*karaoke.* suffix by default/i }));
    expect(setSuffixSpy).toHaveBeenCalledWith(false);

    await user.click(screen.getByRole('switch', { name: /Require Host approval for new guests/i }));
    expect(updateSecuritySpy).toHaveBeenCalledWith({ requireHostApproval: true });

    fireEvent.change(screen.getByLabelText('Self-Hosted -1 Catalog URL (JSON index)'), {
      target: { value: 'https://nas.local/catalog.json' },
    });
    fireEvent.change(screen.getByLabelText('Offline LAN WebSocket Relay URL'), {
      target: { value: 'ws://192.168.1.20:8787' },
    });
    await user.click(screen.getByRole('button', { name: 'Save endpoints' }));
    expect(setCatalogSpy).toHaveBeenCalledWith('https://nas.local/catalog.json');
    expect(setRelaySpy).toHaveBeenCalledWith('ws://192.168.1.20:8787');
  });

  it('confirms before clearing cached lyrics or all local data', async () => {
    const user = userEvent.setup();
    const getStatsSpy = vi.fn().mockResolvedValue({
      trackCount: 1,
      lyricsCount: 1,
      cachedLyricsCount: 1,
      mediaBlobCount: 1,
      mediaBytesEstimate: 1024,
    });
    const clearLyricsSpy = vi.fn().mockResolvedValue(1);
    const clearAllSpy = vi.fn().mockResolvedValue(undefined);

    useSettingsStore.setState({
      getStorageStats: getStatsSpy,
      clearCachedLyrics: clearLyricsSpy,
      clearAllData: clearAllSpy,
    });

    render(<SettingsView />);

    await user.click(screen.getByRole('button', { name: 'Clear cached lyrics' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Clear cached online lyrics?');
    await user.click(screen.getAllByRole('button', { name: 'Clear cached lyrics' })[1]);
    expect(clearLyricsSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Clear all local data' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Delete all local library data?');
    await user.click(screen.getByRole('button', { name: 'Delete everything' }));
    expect(clearAllSpy).toHaveBeenCalledTimes(1);
  });
});
