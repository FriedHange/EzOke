import type { AudioFxSettings } from '@/types/settings';
import { MicMixer } from './MicMixer';

const TRANSITION_TIME_CONSTANT_SEC = 0.025;

type AudioContextCtor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface AudioPipelineState {
  isSupported: boolean;
  isAttached: boolean;
  isContextRunning: boolean;
  micActive: boolean;
  reverbActive: boolean;
}

export class AudioPipeline {
  private readonly elementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private readonly contextCtor: AudioContextCtor | null;

  private context: AudioContext | null = null;
  private analyserNode: AnalyserNode | null = null;
  private micMixer: MicMixer | null = null;
  private musicGainNode: GainNode | null = null;
  private masterGainNode: GainNode | null = null;

  private activeElement: HTMLMediaElement | null = null;
  private activeSourceNode: MediaElementAudioSourceNode | null = null;
  private currentSettings: AudioFxSettings = {
    musicGain: 1.0,
    micEnabled: false,
    micGain: 1.0,
    reverbEnabled: false,
    reverbMix: 0.25,
  };

  constructor(options?: { audioContextCtor?: AudioContextCtor | null }) {
    this.contextCtor =
      options?.audioContextCtor !== undefined
        ? options.audioContextCtor
        : getAudioContextConstructor();
  }

  isSupported(): boolean {
    return this.contextCtor !== null;
  }

  async attachLocalElement(
    element: HTMLMediaElement | null,
    settings?: AudioFxSettings,
  ): Promise<void> {
    if (settings) {
      this.currentSettings = { ...settings };
    }

    if (!element) {
      this.detach();
      return;
    }

    if (!this.contextCtor) {
      this.activeElement = element;
      return;
    }

    this.ensureGraph();
    if (!this.context || !this.musicGainNode) {
      return;
    }

    if (this.activeElement !== element && this.activeSourceNode) {
      try {
        this.activeSourceNode.disconnect();
      } catch {
        // Ignore disconnect errors on stale source nodes.
      }
      this.activeSourceNode = null;
    }

    let sourceNode = this.elementSources.get(element);
    if (!sourceNode) {
      sourceNode = this.context.createMediaElementSource(element);
      this.elementSources.set(element, sourceNode);
    }

    this.activeElement = element;
    this.activeSourceNode = sourceNode;
    sourceNode.connect(this.musicGainNode);

    await this.applySettings(this.currentSettings);
  }

  async applySettings(settings: AudioFxSettings): Promise<void> {
    this.currentSettings = { ...settings };

    if (!this.context || !this.musicGainNode || !this.micMixer) {
      return;
    }

    const targetMusicGain = clamp(settings.musicGain, 0, 1.5);
    if (typeof this.musicGainNode.gain.setTargetAtTime === 'function') {
      this.musicGainNode.gain.setTargetAtTime(
        targetMusicGain,
        this.context.currentTime,
        TRANSITION_TIME_CONSTANT_SEC,
      );
    } else {
      this.musicGainNode.gain.value = targetMusicGain;
    }

    this.micMixer.setMicGain(settings.micGain);
    this.micMixer.setReverb(settings.reverbEnabled, settings.reverbMix);
    await this.micMixer.setEnabled(settings.micEnabled);

    if (
      (settings.micEnabled || settings.musicGain !== 1) &&
      this.context.state === 'suspended'
    ) {
      await this.resume();
    }
  }

  async resume(): Promise<void> {
    if (this.context && this.context.state === 'suspended') {
      try {
        await this.context.resume();
      } catch {
        // Browser autoplay policies may defer resume until a user gesture.
      }
    }
  }

  suspend(): void {
    if (
      this.context &&
      this.context.state === 'running' &&
      typeof this.context.suspend === 'function'
    ) {
      void this.context.suspend().catch(() => {});
    }
  }

  detach(): void {
    if (this.activeSourceNode) {
      try {
        this.activeSourceNode.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.activeSourceNode = null;
    }
    this.activeElement = null;

    if (this.micMixer?.isEnabled()) {
      void this.micMixer.setEnabled(false);
    }

    this.suspend();
  }

  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyserNode || !this.activeSourceNode || this.context?.state !== 'running') {
      return false;
    }
    if (typeof this.analyserNode.getByteFrequencyData !== 'function') {
      return false;
    }
    this.analyserNode.getByteFrequencyData(target);
    return true;
  }

  getState(): AudioPipelineState {
    const isAttached = this.activeSourceNode !== null && this.activeElement !== null;
    return {
      isSupported: this.isSupported(),
      isAttached,
      isContextRunning: this.context?.state === 'running',
      micActive: isAttached && Boolean(this.micMixer?.isEnabled()),
      reverbActive: isAttached && this.currentSettings.reverbEnabled && Boolean(this.micMixer?.isEnabled()),
    };
  }

  destroy(): void {
    this.detach();
    this.micMixer?.destroy();
    try {
      this.musicGainNode?.disconnect();
      this.analyserNode?.disconnect();
      this.masterGainNode?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    if (this.context && typeof this.context.close === 'function') {
      void this.context.close().catch(() => {});
    }
    this.analyserNode = null;
    this.micMixer = null;
    this.musicGainNode = null;
    this.masterGainNode = null;
    this.context = null;
  }

  private ensureGraph(): void {
    if (this.context || !this.contextCtor) {
      return;
    }

    const context = new this.contextCtor();
    const micMixer = new MicMixer(context);
    const musicGainNode = context.createGain();
    const masterGainNode = context.createGain();
    let analyserNode: AnalyserNode | null = null;

    if (typeof context.createAnalyser === 'function') {
      analyserNode = context.createAnalyser();
      analyserNode.fftSize = 256;
      analyserNode.smoothingTimeConstant = 0.78;
      musicGainNode.connect(analyserNode);
    }

    musicGainNode.connect(masterGainNode);
    micMixer.output.connect(masterGainNode);
    masterGainNode.connect(context.destination);

    this.context = context;
    this.analyserNode = analyserNode;
    this.micMixer = micMixer;
    this.musicGainNode = musicGainNode;
    this.masterGainNode = masterGainNode;
  }
}
