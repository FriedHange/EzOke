export interface DemoSong {
  code: string;
  title: string;
  chipLabel: string;
  lines: ReadonlyArray<readonly [string, string]>;
}

export const LANDING_DEMO_SONGS: readonly DemoSong[] = [
  {
    code: '10001',
    title: 'Open Arms · Journey (Saved -1)',
    chipLabel: 'Open Arms · Journey',
    lines: [
      ['Lying beside you, here in the dark', 'Feeling your heartbeat with mine'],
      ["Softly you whisper, you're so sincere", 'How could our love be so blind'],
    ],
  },
  {
    code: '10002',
    title: 'Tadhana · Up Dharma Down',
    chipLabel: 'Tadhana · Up Dharma Down',
    lines: [
      ['Sa hindi inaaasahang', 'Pagtatagpo ng mga mundo'],
      ['May minsan lang na nagdugtong', 'Damang-dama na ang ugong nito'],
    ],
  },
  {
    code: '10003',
    title: 'My Way · Frank Sinatra',
    chipLabel: 'My Way · Frank Sinatra',
    lines: [
      ['And now, the end is near', 'And so I face the final curtain'],
      ["I've lived a life that's full", 'I traveled each and every highway'],
    ],
  },
  {
    code: '10004',
    title: 'Ang Huling El Bimbo · Eraserheads',
    chipLabel: 'Huling El Bimbo · Eraserheads',
    lines: [
      ['Kamukha mo si Paraluman', 'Nung tayo ay bata pa'],
      ['At ang galing-galing mong sumayaw', 'Mapa-boogie man o cha-cha'],
    ],
  },
];
