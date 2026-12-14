import { useState } from 'react';
import { Smartphone, Tv } from 'lucide-react';
import { MobileBottomSheet } from '@/components';
import { navigateTo } from '@/core/platform/appRoute';
import { useSettingsStore } from '@/store/settingsStore';

export interface RoleChoiceModalProps {
  open: boolean;
  onDismiss: () => void;
}

export function RoleChoiceModal({ open, onDismiss }: RoleChoiceModalProps) {
  const setStartupRolePreference = useSettingsStore((state) => state.setStartupRolePreference);
  const [rememberChoice, setRememberChoice] = useState(false);

  const handleChoose = (role: 'host' | 'join') => {
    if (rememberChoice) {
      setStartupRolePreference(role);
    }
    onDismiss();
    navigateTo(role === 'host' ? '/host' : '/join');
  };

  return (
    <MobileBottomSheet
      open={open}
      onClose={onDismiss}
      title="Choose how to start"
      description="Run the karaoke stage on this screen, or connect your phone to another TV host."
      size="md"
    >
      <div className="flex flex-col gap-3">
        <img
          src="/logos/ezoke-logo-wide.png"
          alt="EzOke"
          width={118}
          height={35}
          className="h-7 w-auto object-contain mx-auto shrink-0"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleChoose('host')}
            className="flex flex-col items-start gap-2 rounded-xl border border-accent/60 bg-amber-tint/40 p-4 text-left min-h-28 kf-control kf-pressable kf-hover-deck"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-ink">
              <Tv className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-semibold text-ink">Host TV Stage</p>
              <p className="mt-1 text-xs text-muted">
                Play backing tracks, display synced lyrics, and share a party QR code.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleChoose('join')}
            className="flex flex-col items-start gap-2 rounded-xl border border-seam bg-chrome/70 p-4 text-left min-h-28 kf-control kf-pressable kf-hover-deck"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-tint text-sky border border-sky/30">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-semibold text-ink">Join a TV Host</p>
              <p className="mt-1 text-xs text-muted">
                Browse the songbook and reserve songs onto a host TV without audio echo.
              </p>
            </div>
          </button>
        </div>

        <label className="flex items-center gap-3 min-h-11 px-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={rememberChoice}
            onChange={(event) => setRememberChoice(event.target.checked)}
            className="h-4 w-4 rounded border-seam accent-accent"
          />
          <span className="text-sm text-ink">Remember my choice (changeable in Settings)</span>
        </label>
      </div>
    </MobileBottomSheet>
  );
}
