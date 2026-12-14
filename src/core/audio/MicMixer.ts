const STAGE_REVERB_URL = '/impulse-responses/stage-reverb.wav';
const TRANSITION_TIME_CONSTANT_SEC = 0.025;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function createFallbackImpulseBuffer(context: AudioContext, durationSec = 0.8): AudioBuffer {
  const sampleRate = context.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = context.createBuffer(2, length, sampleRate);

  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let seed = channel === 0 ? 1234567 : 7654321;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 4294967296) * 2 - 1;
      const t = i / sampleRate;
      const fadeIn = Math.min(1, i / (sampleRate * 0.004));
      data[i] = white * fadeIn * Math.exp(-5.5 * t) * 0.6;
    }
  }

  return buffer;
}

export class MicMixer {
  readonly output: GainNode;

  private readonly context: AudioContext;
  private readonly micGainNode: GainNode;
  private readonly dryGain: GainNode;
  private readonly wetGain: GainNode;
  private readonly convolver: ConvolverNode;

  private stream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private impulseLoaded = false;
  private impulsePromise: Promise<void> | null = null;

  private enabled = false;
  private micGain = 1.0;
  private reverbEnabled = false;
  private reverbMix = 0.25;

  constructor(context: AudioContext) {
    this.context = context;
    this.output = context.createGain();
    this.micGainNode = context.createGain();
    this.dryGain = context.createGain();
    this.wetGain = context.createGain();
    this.convolver = context.createConvolver();

    this.micGainNode.gain.value = this.micGain;
    this.dryGain.gain.value = 1;
    this.wetGain.gain.value = 0;

    this.micGainNode.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.micGainNode.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.wetGain.connect(this.output);
  }

  isEnabled(): boolean {
    return this.enabled && this.stream !== null;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    if (!enabled) {
      this.stopStream();
      this.enabled = false;
      return;
    }

    if (this.stream && this.micSource) {
      this.enabled = true;
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone monitoring is not supported in this browser.');
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: true,
          autoGainControl: false,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access in browser settings to enable monitoring.'
          : error instanceof Error
            ? error.message
            : 'Unable to access microphone.';
      throw new Error(message, { cause: error });
    }

    this.stream = stream;
    this.micSource = this.context.createMediaStreamSource(stream);
    this.micSource.connect(this.micGainNode);
    this.enabled = true;

    if (this.reverbEnabled) {
      void this.ensureImpulseLoaded();
    }
  }

  setMicGain(gain: number): void {
    this.micGain = clamp(gain, 0, 2);
    this.setParamSmooth(this.micGainNode.gain, this.micGain);
  }

  setReverb(enabled: boolean, mix = this.reverbMix): void {
    this.reverbEnabled = enabled;
    this.reverbMix = clamp(mix, 0, 1);

    if (enabled) {
      void this.ensureImpulseLoaded();
    }

    const targetDry = enabled ? 1 - this.reverbMix * 0.45 : 1;
    const targetWet = enabled ? this.reverbMix : 0;
    this.setParamSmooth(this.dryGain.gain, targetDry);
    this.setParamSmooth(this.wetGain.gain, targetWet);
  }

  destroy(): void {
    this.stopStream();
    this.enabled = false;
    try {
      this.micGainNode.disconnect();
      this.dryGain.disconnect();
      this.convolver.disconnect();
      this.wetGain.disconnect();
      this.output.disconnect();
    } catch {
      // Ignore disconnect errors during teardown.
    }
  }

  private stopStream(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.micSource = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }

  private async ensureImpulseLoaded(): Promise<void> {
    if (this.impulseLoaded) {
      return;
    }
    if (this.impulsePromise) {
      return this.impulsePromise;
    }

    this.impulsePromise = (async () => {
      try {
        if (typeof fetch === 'function') {
          const response = await fetch(STAGE_REVERB_URL);
          if (response.ok) {
            const arrayBuffer = await response.arrayBuffer();
            const decoded = await this.context.decodeAudioData(arrayBuffer);
            this.convolver.buffer = decoded;
            this.impulseLoaded = true;
            return;
          }
        }
      } catch {
        // Fall back to deterministic programmatic impulse buffer.
      }

      try {
        this.convolver.buffer = createFallbackImpulseBuffer(this.context);
        this.impulseLoaded = true;
      } catch {
        // Ignore in minimal mock AudioContexts without createBuffer.
      }
    })();

    try {
      await this.impulsePromise;
    } finally {
      this.impulsePromise = null;
    }
  }

  private setParamSmooth(param: AudioParam, target: number): void {
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(target, this.context.currentTime, TRANSITION_TIME_CONSTANT_SEC);
    } else {
      param.value = target;
    }
  }
}
