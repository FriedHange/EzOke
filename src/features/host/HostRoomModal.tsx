import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Lock,
  Power,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Unlock,
  UserCheck,
  UserX,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Badge, Button, MobileBottomSheet, Slider, useToastStore } from '@/components';
import { useSessionStore } from '@/store/sessionStore';

export interface HostRoomModalProps {
  open: boolean;
  onClose: () => void;
}

export function HostRoomModal({ open, onClose }: HostRoomModalProps) {
  const transportMode = useSessionStore((state) => state.transportMode);
  const connectionStatus = useSessionStore((state) => state.connectionStatus);
  const connectionError = useSessionStore((state) => state.connectionError);
  const isHostActive = useSessionStore((state) => state.isHostActive);
  const roomId = useSessionStore((state) => state.roomId);
  const joinSecret = useSessionStore((state) => state.joinSecret);
  const joinPin = useSessionStore((state) => state.joinPin);
  const isRoomLocked = useSessionStore((state) => state.isRoomLocked);
  const guests = useSessionStore((state) => state.guests);
  const securityConfig = useSessionStore((state) => state.securityConfig);

  const startHostRoom = useSessionStore((state) => state.startHostRoom);
  const stopHostRoom = useSessionStore((state) => state.stopHostRoom);
  const toggleRoomLock = useSessionStore((state) => state.toggleRoomLock);
  const rotatePinAndSecret = useSessionStore((state) => state.rotatePinAndSecret);
  const newPartySession = useSessionStore((state) => state.newPartySession);
  const setTransportMode = useSessionStore((state) => state.setTransportMode);
  const approvePendingGuest = useSessionStore((state) => state.approvePendingGuest);
  const denyPendingGuest = useSessionStore((state) => state.denyPendingGuest);
  const setGuestRole = useSessionStore((state) => state.setGuestRole);
  const kickGuest = useSessionStore((state) => state.kickGuest);
  const updateSecuritySettings = useSessionStore((state) => state.updateSecuritySettings);
  const getJoinUrl = useSessionStore((state) => state.getJoinUrl);

  const showToast = useToastStore((state) => state.showToast);

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const joinUrl = getJoinUrl();

  useEffect(() => {
    if (!open || !isHostActive || !joinUrl) {
      return;
    }

    let cancelled = false;
    void QRCode.toDataURL(joinUrl, { width: 220, margin: 2 })
      .then((dataUrl) => {
        if (!cancelled) {
          setQrDataUrl(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, isHostActive, joinUrl, roomId, joinSecret]);

  const pendingGuests = guests.filter((g) => g.status === 'pending');
  const approvedGuests = guests.filter((g) => g.status === 'approved');
  const bannedCount = guests.filter((g) => g.status === 'banned').length;

  const handleToggleHost = async () => {
    setIsBusy(true);
    if (isHostActive) {
      await stopHostRoom();
      setQrDataUrl(null);
      showToast({ title: 'Party room closed', variant: 'info' });
    } else {
      await startHostRoom(transportMode);
      const startedRoomId = useSessionStore.getState().roomId;
      showToast({
        title: startedRoomId ? `Party room ${startedRoomId} started` : 'Party room started',
        variant: 'success',
      });
    }
    setIsBusy(false);
  };

  const handleCopyJoinLink = async () => {
    if (!isHostActive || !joinUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(joinUrl);
      showToast({ title: 'Join link copied', variant: 'success', durationMs: 2500 });
    } catch {
      showToast({ title: 'Copy failed', description: joinUrl, variant: 'warning' });
    }
  };

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title="Room QR & Guest Security"
      description="Guests can scan this QR from /join (no PIN needed), or type the Room ID and PIN manually."
      size="xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
          {isHostActive ? (
            <Button
              variant="danger"
              loading={isBusy}
              onClick={() => void handleToggleHost()}
              leftIcon={<Power className="h-4 w-4" aria-hidden="true" />}
            >
              Stop room
            </Button>
          ) : (
            <span className="text-xs text-muted">
              Room controls stay locked until a party room is started.
            </span>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {!isHostActive && (
          <div className="rounded-xl border border-accent/60 bg-amber-tint/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">Party room is offline</p>
              <p className="mt-0.5 text-xs text-muted">
                Start the room to generate a Room Code, PIN, and scannable QR for guests.
              </p>
            </div>
            <Button
              variant="primary"
              size="lg"
              loading={isBusy}
              onClick={() => void handleToggleHost()}
              leftIcon={<Power className="h-4 w-4" aria-hidden="true" />}
              className="shrink-0 font-bold ring-2 ring-accent/50 shadow-lg"
            >
              Start room
            </Button>
          </div>
        )}

        {connectionError && (
          <div
            role="alert"
            className="rounded-lg border border-crimson/40 bg-crimson-tint px-4 py-2.5 text-xs text-crimson"
          >
            {connectionError}
          </div>
        )}

        <div
          aria-disabled={!isHostActive || undefined}
          className={[
            'flex flex-col gap-5',
            !isHostActive ? 'opacity-40 grayscale pointer-events-none select-none' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {/* Transport & Connection Status */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-seam bg-chrome/60 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  connectionStatus === 'connected'
                    ? 'emerald'
                    : connectionStatus === 'error'
                      ? 'crimson'
                      : 'neutral'
                }
              >
                {isHostActive ? `Room ${connectionStatus}` : 'Solo mode (room offline)'}
              </Badge>
              <Badge variant={transportMode === 'online' ? 'sky' : 'accent'}>
                {transportMode === 'online' ? 'Online Cloud Sync' : 'Offline LAN Relay'}
              </Badge>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant={isHostActive && transportMode === 'online' ? 'primary' : 'secondary'}
                size="sm"
                disabled={!isHostActive}
                onClick={() => void setTransportMode('online')}
                leftIcon={<Wifi className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Online Cloud
              </Button>
              <Button
                variant={isHostActive && transportMode === 'lan' ? 'primary' : 'secondary'}
                size="sm"
                disabled={!isHostActive}
                onClick={() => void setTransportMode('lan')}
                leftIcon={<WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Offline LAN
              </Button>
            </div>
          </div>

          {/* QR Code + Credentials */}
          <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-5 items-start">
            <div className="rounded-xl border border-seam bg-chrome p-4 flex flex-col items-center gap-3">
              {isHostActive && qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`Join room ${roomId} QR code`}
                  className="h-48 w-48 rounded-lg border border-seam"
                />
              ) : (
                <div className="h-48 w-48 rounded-lg border border-dashed border-seam bg-canvas flex items-center justify-center p-4 text-center text-xs text-muted">
                  {isHostActive
                    ? 'Generating QR code...'
                    : 'Start the room to generate a scannable QR code.'}
                </div>
              )}

              <div className="w-full flex flex-col gap-1.5 text-center">
                <p className="text-[11px] font-medium text-muted">
                  Manual entry (if not scanning QR)
                </p>
                <div className="flex items-center justify-between px-2 py-1 rounded-md bg-deck border border-seam text-xs">
                  <span className="text-muted">Room ID</span>
                  <span data-testid="host-room-id" className="font-bold text-ink kf-tabular">
                    {isHostActive && roomId ? roomId : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between px-2 py-1 rounded-md bg-deck border border-seam text-xs">
                  <span className="text-muted">Join PIN</span>
                  <span data-testid="host-join-pin" className="font-bold text-accent kf-tabular">
                    {isHostActive && joinPin ? joinPin : '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-4 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!isHostActive}
                  onClick={() => void handleCopyJoinLink()}
                  leftIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Copy join link
                </Button>
                {isHostActive && joinUrl ? (
                  <a
                    href={joinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 min-h-10 px-3 py-1.5 text-sm font-medium rounded-lg border border-seam bg-deck text-ink kf-control kf-pressable kf-hover-deck"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Client View</span>
                  </a>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled
                    leftIcon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Open Client View
                  </Button>
                )}
                <Button
                  variant={isRoomLocked ? 'danger' : 'secondary'}
                  size="sm"
                  disabled={!isHostActive}
                  onClick={toggleRoomLock}
                  leftIcon={
                    isRoomLocked ? (
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    )
                  }
                >
                  {isRoomLocked ? 'Unlock room' : 'Lock room'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!isHostActive}
                  onClick={() => {
                    rotatePinAndSecret();
                    showToast({ title: 'PIN and QR token rotated', variant: 'info' });
                  }}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Rotate PIN / QR
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!isHostActive}
                  onClick={() => {
                    void newPartySession();
                    showToast({ title: 'Started fresh party session', variant: 'info' });
                  }}
                >
                  New party session
                </Button>
              </div>

              {/* Security Guardrails */}
              <div className="rounded-xl border border-seam bg-chrome/60 p-4 flex flex-col gap-3.5">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-accent" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-ink">Party security &amp; limits</h3>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">Require Host approval</p>
                    <p className="text-xs text-muted">
                      New guests wait in a lobby until you approve them.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!isHostActive}
                    aria-checked={securityConfig.requireHostApproval}
                    aria-label="Require host approval"
                    onClick={() =>
                      updateSecuritySettings({
                        requireHostApproval: !securityConfig.requireHostApproval,
                      })
                    }
                    className={[
                      'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control',
                      isHostActive && securityConfig.requireHostApproval
                        ? 'bg-accent border-accent justify-end'
                        : 'bg-canvas border-seam justify-start',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className={[
                        'h-5 w-5 rounded-full',
                        isHostActive && securityConfig.requireHostApproval
                          ? 'bg-accent-ink'
                          : 'bg-muted',
                      ].join(' ')}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      Allow guests to use playback remote
                    </p>
                    <p className="text-xs text-muted">
                      When off, only Host and promoted Co-Hosts can pause, skip, or change themes.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!isHostActive}
                    aria-checked={securityConfig.allowGuestRemoteControls}
                    aria-label="Allow guests remote controls"
                    onClick={() =>
                      updateSecuritySettings({
                        allowGuestRemoteControls: !securityConfig.allowGuestRemoteControls,
                      })
                    }
                    className={[
                      'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control',
                      isHostActive && securityConfig.allowGuestRemoteControls
                        ? 'bg-accent border-accent justify-end'
                        : 'bg-canvas border-seam justify-start',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className={[
                        'h-5 w-5 rounded-full',
                        isHostActive && securityConfig.allowGuestRemoteControls
                          ? 'bg-accent-ink'
                          : 'bg-muted',
                      ].join(' ')}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <Slider
                    label="Max songs per guest"
                    disabled={!isHostActive}
                    value={securityConfig.maxSongsPerGuest}
                    min={1}
                    max={10}
                    step={1}
                    valueText={String(securityConfig.maxSongsPerGuest)}
                    onChange={(val) => updateSecuritySettings({ maxSongsPerGuest: val })}
                  />
                  <Slider
                    label="Reserve cooldown"
                    disabled={!isHostActive}
                    value={securityConfig.reserveCooldownSec}
                    min={0}
                    max={30}
                    step={1}
                    valueText={`${securityConfig.reserveCooldownSec}s`}
                    onChange={(val) => updateSecuritySettings({ reserveCooldownSec: val })}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Pending Approval Lobby */}
          {pendingGuests.length > 0 && (
            <div className="rounded-xl border border-accent/40 bg-amber-tint/40 p-4 flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  Waiting for approval ({pendingGuests.length})
                </h3>
              </div>
              <div className="flex flex-col gap-2">
                {pendingGuests.map((guest) => (
                  <div
                    key={guest.clientId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-seam bg-deck px-3 py-2"
                  >
                    <span className="text-sm font-medium text-ink truncate">{guest.nickname}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!isHostActive}
                        onClick={() => approvePendingGuest(guest.clientId)}
                        leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={!isHostActive}
                        onClick={() => denyPendingGuest(guest.clientId)}
                        leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Deny
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Connected Guests */}
          <div className="rounded-xl border border-seam bg-chrome/60 p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-emerald" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  Connected guests ({approvedGuests.length})
                </h3>
              </div>
              {bannedCount > 0 && <Badge variant="crimson">{bannedCount} banned</Badge>}
            </div>

            {approvedGuests.length === 0 ? (
              <p className="text-xs text-muted">
                No phones connected yet. Guests who scan the QR code appear here.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {approvedGuests.map((guest) => {
                  const isCohost = guest.role === 'cohost';
                  return (
                    <div
                      key={guest.clientId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-seam bg-deck px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-ink truncate">
                          {guest.nickname}
                        </span>
                        <Badge variant={isCohost ? 'accent' : 'neutral'}>
                          {isCohost ? 'Co-Host' : 'Guest'}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!isHostActive}
                          onClick={() => setGuestRole(guest.clientId, isCohost ? 'guest' : 'cohost')}
                          leftIcon={
                            isCohost ? (
                              <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            )
                          }
                        >
                          {isCohost ? 'Demote' : 'Make Co-Host'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!isHostActive}
                          onClick={() => kickGuest(guest.clientId, false)}
                        >
                          Kick
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={!isHostActive}
                          onClick={() => kickGuest(guest.clientId, true)}
                          leftIcon={<UserX className="h-3.5 w-3.5" aria-hidden="true" />}
                        >
                          Ban
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </MobileBottomSheet>
  );
}
