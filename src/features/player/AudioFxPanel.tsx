import {
  AlertTriangle,
  Headphones,
  Mic,
  MicOff,
  Minus,
  Music2,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Tv,
  Volume2,
  X,
} from 'lucide-react';
import { Badge, Button, Slider } from '@/components';
import { usePlayerStore } from '@/store/playerStore';
import { useSettingsStore } from '@/store/settingsStore';

export interface AudioFxPanelProps {
  onClose?: () => void;
}

interface SwitchRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
}

function SwitchRow({ id, label, description, checked, disabled, onToggle }: SwitchRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <label
          htmlFor={id}
          className={[
            'text-sm font-medium block',
            disabled ? 'text-muted opacity-60' : 'text-ink',
          ].join(' ')}
        >
          {label}
        </label>
        <p className="text-xs text-muted">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onToggle(!checked)}
        className={[
          'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control kf-pressable',
          'disabled:opacity-45 disabled:cursor-not-allowed',
          checked ? 'bg-accent border-accent justify-end' : 'bg-canvas border-seam justify-start',
        ].join(' ')}
      >
        <span
          aria-hidden="true"
          className={[
            'h-5 w-5 rounded-full transition-transform duration-150',
            checked ? 'bg-accent-ink' : 'bg-muted',
          ].join(' ')}
        />
      </button>
    </div>
  );
}

export function AudioFxPanel({ onClose }: AudioFxPanelProps) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const supportsAudioDsp = usePlayerStore((state) => state.supportsAudioDsp);
  const keyShift = usePlayerStore((state) => state.keyShift);
  const tempoRate = usePlayerStore((state) => state.tempoRate);
  const guideMelodyEnabled = usePlayerStore((state) => state.guideMelodyEnabled);
  const guideVocalLevel = usePlayerStore((state) => state.guideVocalLevel);
  const nudgeKeyShift = usePlayerStore((state) => state.nudgeKeyShift);
  const setKeyShift = usePlayerStore((state) => state.setKeyShift);
  const setTempoRate = usePlayerStore((state) => state.setTempoRate);
  const setGuideMelodyEnabled = usePlayerStore((state) => state.setGuideMelodyEnabled);
  const setGuideVocalLevel = usePlayerStore((state) => state.setGuideVocalLevel);

  const audioFx = useSettingsStore((state) => state.audioFx);
  const audioFxError = useSettingsStore((state) => state.audioFxError);
  const updateAudioFx = useSettingsStore((state) => state.updateAudioFx);
  const clearAudioFxError = useSettingsStore((state) => state.clearAudioFxError);

  const isYouTubeBlocked = activeTrack !== null && !supportsAudioDsp;
  const isMidiTrack = activeTrack?.sourceType === 'local-midi-kar';
  const hasGuideVocalStem = Boolean(activeTrack?.guideVocalBlobKey);

  const musicGainPercent = Math.round(audioFx.musicGain * 100);
  const micGainPercent = Math.round(audioFx.micGain * 100);
  const reverbMixPercent = Math.round(audioFx.reverbMix * 100);
  const guideVocalPercent = Math.round(guideVocalLevel * 100);
  const tempoPercent = Math.round(tempoRate * 100);

  return (
    <section
      aria-label="Audio effects and microphone mixer"
      className="rounded-xl border border-seam bg-deck p-4 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink truncate">Audio FX &amp; Mic Mixer</h2>
          {activeTrack && (
            <Badge variant={supportsAudioDsp ? 'emerald' : 'neutral'}>
              {supportsAudioDsp ? 'Local DSP active' : 'YouTube isolated'}
            </Badge>
          )}
        </div>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close Audio FX panel"
            className="-mr-1.5 min-h-9 min-w-9 lg:min-h-8 lg:min-w-8"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      {isYouTubeBlocked && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-seam bg-chrome px-3.5 py-2.5 text-xs text-muted"
        >
          <Tv className="h-4 w-4 text-sky shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Audio FX and mic monitoring apply to local audio and video files only. Browser
            cross-origin isolation disables Web Audio processing on YouTube streams.
          </span>
        </div>
      )}

      {audioFxError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2.5 rounded-lg border border-crimson/40 bg-crimson-tint px-3.5 py-2.5 text-xs text-crimson"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{audioFxError}</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={clearAudioFxError}
            aria-label="Dismiss microphone error"
          >
            Dismiss
          </Button>
        </div>
      )}

      {/* MIDI / Dual-Stem Dedicated Controls */}
      {(isMidiTrack || hasGuideVocalStem) && (
        <div className="rounded-lg border border-accent/30 bg-chrome/70 p-3.5 flex flex-col gap-3">
          {hasGuideVocalStem && (
            <div className="flex items-center gap-2">
              <Volume2 className="h-4 w-4 text-emerald shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <Slider
                  label="Guide vocal level"
                  value={guideVocalPercent}
                  min={0}
                  max={100}
                  step={5}
                  valueText={`${guideVocalPercent}%`}
                  onChange={(pct) => setGuideVocalLevel(pct / 100)}
                />
              </div>
            </div>
          )}

          {isMidiTrack && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <Music2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    Key shift
                  </span>
                  <Badge variant={keyShift === 0 ? 'neutral' : 'accent'} mono>
                    {keyShift > 0 ? `+${keyShift}` : keyShift} st
                  </Badge>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={keyShift <= -6}
                    onClick={() => nudgeKeyShift(-1)}
                    aria-label="Lower key by 1 semitone"
                    leftIcon={<Minus className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    -1
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={keyShift >= 6}
                    onClick={() => nudgeKeyShift(1)}
                    aria-label="Raise key by 1 semitone"
                    leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    +1
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={keyShift === 0}
                    onClick={() => setKeyShift(0)}
                    aria-label="Reset key shift"
                    leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    0
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <Slider
                  label="MIDI tempo"
                  value={tempoPercent}
                  min={75}
                  max={125}
                  step={5}
                  valueText={`${tempoRate.toFixed(2)}x`}
                  onChange={(pct) => setTempoRate(pct / 100)}
                />
                <SwitchRow
                  id="fx-guide-melody"
                  label="Guide melody"
                  description="Play lead vocal synth cue on MIDI track"
                  checked={guideMelodyEnabled}
                  disabled={false}
                  onToggle={setGuideMelodyEnabled}
                />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Track Mix Level */}
        <div className="rounded-lg border border-seam bg-chrome/60 p-3.5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <Volume2 className="h-3.5 w-3.5 text-emerald" aria-hidden="true" />
            <span>Track mix</span>
          </div>

          <Slider
            label="Music gain"
            value={musicGainPercent}
            min={0}
            max={150}
            step={5}
            disabled={isYouTubeBlocked}
            valueText={`${musicGainPercent}%`}
            onChange={(pct) => void updateAudioFx({ musicGain: pct / 100 })}
          />
        </div>

        {/* Live Microphone & Reverb */}
        <div className="rounded-lg border border-seam bg-chrome/60 p-3.5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            {audioFx.micEnabled ? (
              <Mic className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            ) : (
              <MicOff className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            )}
            <span>Microphone mixer</span>
          </div>

          <SwitchRow
            id="fx-mic-enabled"
            label="Live mic monitoring"
            description="Route microphone input through the stage output"
            checked={audioFx.micEnabled}
            disabled={isYouTubeBlocked}
            onToggle={(micEnabled) => void updateAudioFx({ micEnabled })}
          />

          <div className="flex items-start gap-2 rounded-lg border border-accent/30 bg-amber-tint/50 px-3 py-2 text-xs text-ink">
            <Headphones className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <span>Wear headphones or keep the mic away from speakers to prevent feedback.</span>
          </div>

          <Slider
            label="Mic gain"
            value={micGainPercent}
            min={0}
            max={200}
            step={5}
            disabled={isYouTubeBlocked || !audioFx.micEnabled}
            valueText={`${micGainPercent}%`}
            onChange={(pct) => void updateAudioFx({ micGain: pct / 100 })}
          />

          <SwitchRow
            id="fx-reverb-enabled"
            label="Stage reverb"
            description="Blend subtle room ambience onto mic vocals"
            checked={audioFx.reverbEnabled}
            disabled={isYouTubeBlocked || !audioFx.micEnabled}
            onToggle={(reverbEnabled) => void updateAudioFx({ reverbEnabled })}
          />

          {audioFx.reverbEnabled && (
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <Slider
                  label="Reverb mix"
                  value={reverbMixPercent}
                  min={0}
                  max={100}
                  step={5}
                  disabled={isYouTubeBlocked || !audioFx.micEnabled}
                  valueText={`${reverbMixPercent}%`}
                  onChange={(pct) => void updateAudioFx({ reverbMix: pct / 100 })}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
