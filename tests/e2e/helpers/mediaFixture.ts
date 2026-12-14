export interface PlayableFixture {
  audioName: string;
  audioBuffer: Buffer;
  lrcName: string;
  lrcContent: string;
}

/**
 * Generate a valid 16-bit mono PCM WAV buffer with a gentle 440Hz tone.
 */
export function createWavBuffer(durationSeconds = 3, sampleRate = 22050): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const numSamples = Math.max(1, Math.floor(durationSeconds * sampleRate));
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);

  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);

  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const frequency = 440;
  const amplitude = 3000;
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate));
    buffer.writeInt16LE(sample, 44 + i * 2);
  }

  return buffer;
}

export function createPlayableTrackFixture(
  artist = 'Test Artist',
  title = 'Offline Song',
): PlayableFixture {
  const stem = `${artist} - ${title}`;
  const lrcContent = [
    `[ti:${title}]`,
    `[ar:${artist}]`,
    '[00:00.10]First stage line',
    '[00:01.00]Second stage line',
    '[00:02.00]Third stage line',
  ].join('\n');

  return {
    audioName: `${stem}.wav`,
    audioBuffer: createWavBuffer(3.2),
    lrcName: `${stem}.lrc`,
    lrcContent,
  };
}
