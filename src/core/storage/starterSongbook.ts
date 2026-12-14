import { parseMidiKaraoke } from '@/core/adapters/MidiKaraokeAdapter';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

export const STARTER_SONGBOOK_COUNT = 10;

const PPQ = 480;
const BASE_TIMESTAMP = 1_700_000_000_000;

interface StarterSyllable {
  text: string;
  midi: number; // 0 = rest
  beats: number;
}

interface StarterChordBar {
  beats: number;
  bass: number;
  triad: [number, number, number];
}

interface StarterSongBlueprint {
  songCode: string;
  title: string;
  artist: string;
  bpm: number;
  introBeats: number;
  lines: StarterSyllable[][];
  chords: StarterChordBar[];
}

export interface StarterSongbookEntry {
  track: Track;
  blob: Blob;
  mimeType: 'audio/midi';
  lyrics: LyricsDocument;
}

const STARTER_SONGS: StarterSongBlueprint[] = [
  {
    songCode: '10001',
    title: 'Bahay Kubo',
    artist: 'Traditional Filipino',
    bpm: 112,
    introBeats: 3,
    lines: [
      [
        { text: 'Ba', midi: 67, beats: 1 },
        { text: 'hay ', midi: 67, beats: 1 },
        { text: 'ku', midi: 69, beats: 1 },
        { text: 'bo, ', midi: 67, beats: 2 },
        { text: 'ka', midi: 64, beats: 1 },
        { text: 'hit ', midi: 60, beats: 1 },
        { text: 'mun', midi: 62, beats: 1 },
        { text: 'ti,', midi: 64, beats: 3 },
      ],
      [
        { text: 'Ang ', midi: 67, beats: 1 },
        { text: 'ha', midi: 67, beats: 1 },
        { text: 'la', midi: 69, beats: 1 },
        { text: 'man ', midi: 67, beats: 2 },
        { text: 'do', midi: 64, beats: 1 },
        { text: 'on ', midi: 62, beats: 2 },
        { text: 'ay ', midi: 60, beats: 1 },
        { text: 'sa', midi: 62, beats: 1 },
        { text: 'ri-', midi: 64, beats: 1 },
        { text: 'sa', midi: 62, beats: 1 },
        { text: 'ri.', midi: 60, beats: 3 },
      ],
      [
        { text: 'Sing', midi: 67, beats: 1 },
        { text: 'ka', midi: 67, beats: 1 },
        { text: 'mas ', midi: 69, beats: 1 },
        { text: 'at ', midi: 67, beats: 2 },
        { text: 'ta', midi: 64, beats: 1 },
        { text: 'long, ', midi: 60, beats: 2 },
        { text: 'si', midi: 62, beats: 1 },
        { text: 'ga', midi: 64, beats: 1 },
        { text: 'ril', midi: 67, beats: 1 },
        { text: 'yas ', midi: 64, beats: 1 },
        { text: 'at ', midi: 62, beats: 1 },
        { text: 'ma', midi: 60, beats: 1 },
        { text: 'ni.', midi: 60, beats: 3 },
      ],
    ],
    chords: [
      { beats: 3, bass: 48, triad: [60, 64, 67] },
      { beats: 3, bass: 48, triad: [60, 64, 67] },
      { beats: 3, bass: 43, triad: [59, 62, 67] },
      { beats: 3, bass: 48, triad: [60, 64, 67] },
      { beats: 3, bass: 48, triad: [60, 64, 67] },
      { beats: 3, bass: 45, triad: [57, 60, 64] },
      { beats: 3, bass: 43, triad: [59, 62, 67] },
      { beats: 3, bass: 48, triad: [60, 64, 67] },
      { beats: 3, bass: 41, triad: [57, 60, 65] },
      { beats: 3, bass: 48, triad: [60, 64, 67] },
      { beats: 3, bass: 43, triad: [59, 62, 67] },
      { beats: 3, bass: 48, triad: [60, 64, 67] },
    ],
  },
  {
    songCode: '10002',
    title: 'Leron Leron Sinta',
    artist: 'Traditional Filipino',
    bpm: 116,
    introBeats: 4,
    lines: [
      [
        { text: 'Le', midi: 64, beats: 1 },
        { text: 'ron, ', midi: 64, beats: 1 },
        { text: 'Le', midi: 67, beats: 1 },
        { text: 'ron ', midi: 64, beats: 1 },
        { text: 'sin', midi: 62, beats: 1 },
        { text: 'ta,', midi: 60, beats: 3 },
      ],
      [
        { text: 'Bu', midi: 62, beats: 1 },
        { text: 'ko ', midi: 64, beats: 1 },
        { text: 'ng ', midi: 65, beats: 1 },
        { text: 'pa', midi: 64, beats: 1 },
        { text: 'pa', midi: 62, beats: 1 },
        { text: 'ya.', midi: 60, beats: 3 },
      ],
      [
        { text: 'Da', midi: 64, beats: 1 },
        { text: 'la-', midi: 64, beats: 1 },
        { text: 'da', midi: 67, beats: 1 },
        { text: 'la\'y ', midi: 64, beats: 1 },
        { text: 'bus', midi: 62, beats: 1 },
        { text: 'lo,', midi: 60, beats: 3 },
      ],
      [
        { text: 'Si', midi: 62, beats: 1 },
        { text: 'sid', midi: 64, beats: 1 },
        { text: 'lan ', midi: 65, beats: 1 },
        { text: 'ng ', midi: 64, beats: 1 },
        { text: 'bun', midi: 62, beats: 1 },
        { text: 'ga.', midi: 60, beats: 3 },
      ],
    ],
    chords: [
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 43, triad: [59, 62, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 41, triad: [57, 60, 65] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 43, triad: [59, 62, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
    ],
  },
  {
    songCode: '10003',
    title: 'Sitsiritsit',
    artist: 'Traditional Filipino',
    bpm: 120,
    introBeats: 4,
    lines: [
      [
        { text: 'Sit', midi: 67, beats: 1 },
        { text: 'si', midi: 67, beats: 1 },
        { text: 'rit', midi: 69, beats: 1 },
        { text: 'sit, ', midi: 67, beats: 1 },
        { text: 'a', midi: 64, beats: 1 },
        { text: 'li', midi: 64, beats: 1 },
        { text: 'bang', midi: 62, beats: 1 },
        { text: 'bang,', midi: 60, beats: 1 },
      ],
      [
        { text: 'Sa', midi: 62, beats: 1 },
        { text: 'la', midi: 64, beats: 1 },
        { text: 'gub', midi: 65, beats: 1 },
        { text: 'ang ', midi: 64, beats: 1 },
        { text: 'sa', midi: 62, beats: 1 },
        { text: 'la', midi: 60, beats: 1 },
        { text: 'gu', midi: 62, beats: 1 },
        { text: 'bang.', midi: 60, beats: 1 },
      ],
      [
        { text: 'San', midi: 67, beats: 1 },
        { text: 'to ', midi: 67, beats: 1 },
        { text: 'Ni', midi: 69, beats: 1 },
        { text: 'ño ', midi: 67, beats: 1 },
        { text: 'sa ', midi: 64, beats: 1 },
        { text: 'Pan', midi: 64, beats: 1 },
        { text: 'da', midi: 62, beats: 1 },
        { text: 'can,', midi: 60, beats: 1 },
      ],
      [
        { text: 'Pu', midi: 62, beats: 1 },
        { text: 'to ', midi: 64, beats: 1 },
        { text: 'se', midi: 65, beats: 1 },
        { text: 'ko ', midi: 64, beats: 1 },
        { text: 'sa ', midi: 62, beats: 1 },
        { text: 'tin', midi: 62, beats: 1 },
        { text: 'da', midi: 60, beats: 1 },
        { text: 'han.', midi: 60, beats: 1 },
      ],
    ],
    chords: [
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 43, triad: [59, 62, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 41, triad: [57, 60, 65] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 43, triad: [59, 62, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
      { beats: 4, bass: 48, triad: [60, 64, 67] },
    ],
  },
  {
    songCode: '10004',
    title: 'Paru-Parong Bukid',
    artist: 'Traditional Filipino',
    bpm: 112,
    introBeats: 3,
    lines: [
      [
        { text: 'Pa', midi: 64, beats: 1 },
        { text: 'ru-', midi: 67, beats: 1 },
        { text: 'pa', midi: 69, beats: 1 },
        { text: 'rong ', midi: 67, beats: 2 },
        { text: 'bu', midi: 64, beats: 1 },
        { text: 'kid ', midi: 62, beats: 3 },
      ],
      [
        { text: 'na ', midi: 62, beats: 1 },
        { text: 'li', midi: 64, beats: 1 },
        { text: 'li', midi: 65, beats: 1 },
        { text: 'pad-', midi: 64, beats: 2 },
        { text: 'li', midi: 62, beats: 1 },
        { text: 'pad,', midi: 60, beats: 3 },
      ],
      [
        { text: 'Sa ', midi: 64, beats: 1 },
        { text: 'git', midi: 67, beats: 1 },
        { text: 'na ', midi: 69, beats: 1 },
        { text: 'ng ', midi: 67, beats: 2 },
        { text: 'da', midi: 64, beats: 1 },
        { text: 'an ', midi: 62, beats: 3 },
      ],
      [
        { text: 'pa', midi: 62, beats: 1 },
        { text: 'pa', midi: 64, beats: 1 },
        { text: 'ga-', midi: 65, beats: 1 },
        { text: 'pa', midi: 64, beats: 2 },
        { text: 'gas', midi: 62, beats: 1 },
        { text: 'pas.', midi: 60, beats: 3 },
      ],
    ],
    chords: Array.from({ length: 13 }, (_, idx) => ({
      beats: 3,
      bass: idx % 3 === 1 ? 43 : 48,
      triad: idx % 3 === 1 ? ([59, 62, 67] as [number, number, number]) : ([60, 64, 67] as [number, number, number]),
    })),
  },
  {
    songCode: '10005',
    title: "Magtanim Ay 'Di Biro",
    artist: 'Traditional Filipino',
    bpm: 116,
    introBeats: 4,
    lines: [
      [
        { text: 'Mag', midi: 60, beats: 1 },
        { text: 'ta', midi: 64, beats: 1 },
        { text: 'nim ', midi: 67, beats: 1 },
        { text: 'ay ', midi: 67, beats: 1 },
        { text: '\'di ', midi: 69, beats: 1 },
        { text: 'bi', midi: 67, beats: 1 },
        { text: 'ro,', midi: 64, beats: 2 },
      ],
      [
        { text: 'Mag', midi: 62, beats: 1 },
        { text: 'ha', midi: 64, beats: 1 },
        { text: 'pong ', midi: 65, beats: 1 },
        { text: 'na', midi: 64, beats: 1 },
        { text: 'ka', midi: 62, beats: 1 },
        { text: 'yu', midi: 60, beats: 1 },
        { text: 'ko.', midi: 60, beats: 2 },
      ],
      [
        { text: '\'Di ', midi: 60, beats: 1 },
        { text: 'na', midi: 64, beats: 1 },
        { text: 'man ', midi: 67, beats: 1 },
        { text: 'ma', midi: 67, beats: 1 },
        { text: 'ka', midi: 69, beats: 1 },
        { text: 'ta', midi: 67, beats: 1 },
        { text: 'yo,', midi: 64, beats: 2 },
      ],
      [
        { text: '\'Di ', midi: 62, beats: 1 },
        { text: 'na', midi: 64, beats: 1 },
        { text: 'man ', midi: 65, beats: 1 },
        { text: 'ma', midi: 64, beats: 1 },
        { text: 'ka', midi: 62, beats: 1 },
        { text: 'u', midi: 60, beats: 1 },
        { text: 'po.', midi: 60, beats: 2 },
      ],
    ],
    chords: Array.from({ length: 9 }, (_, idx) => ({
      beats: 4,
      bass: idx % 2 === 1 ? 43 : 48,
      triad: idx % 2 === 1 ? ([59, 62, 67] as [number, number, number]) : ([60, 64, 67] as [number, number, number]),
    })),
  },
  {
    songCode: '10006',
    title: 'Atin Cu Pung Singsing',
    artist: 'Kapampangan Folk',
    bpm: 104,
    introBeats: 3,
    lines: [
      [
        { text: 'A', midi: 64, beats: 1 },
        { text: 'tin ', midi: 67, beats: 1 },
        { text: 'cu ', midi: 67, beats: 1 },
        { text: 'pung ', midi: 69, beats: 2 },
        { text: 'sing', midi: 67, beats: 1 },
        { text: 'sing,', midi: 64, beats: 3 },
      ],
      [
        { text: 'Me', midi: 62, beats: 1 },
        { text: 'tung ', midi: 64, beats: 1 },
        { text: 'yang ', midi: 65, beats: 1 },
        { text: 'tim', midi: 64, beats: 2 },
        { text: 'pu', midi: 62, beats: 1 },
        { text: 'can.', midi: 60, beats: 3 },
      ],
      [
        { text: 'A', midi: 64, beats: 1 },
        { text: 'ma', midi: 67, beats: 1 },
        { text: 'na ', midi: 67, beats: 1 },
        { text: 'que ', midi: 69, beats: 2 },
        { text: 'i', midi: 67, beats: 1 },
        { text: 'ti', midi: 64, beats: 3 },
      ],
      [
        { text: 'Qing ', midi: 62, beats: 1 },
        { text: 'in', midi: 64, beats: 1 },
        { text: 'dung ', midi: 65, beats: 1 },
        { text: 'i', midi: 64, beats: 2 },
        { text: 'ba', midi: 62, beats: 1 },
        { text: 'tan.', midi: 60, beats: 3 },
      ],
    ],
    chords: Array.from({ length: 13 }, (_, idx) => ({
      beats: 3,
      bass: idx % 3 === 1 ? 41 : 48,
      triad: idx % 3 === 1 ? ([57, 60, 65] as [number, number, number]) : ([60, 64, 67] as [number, number, number]),
    })),
  },
  {
    songCode: '10007',
    title: 'Auld Lang Syne',
    artist: 'Traditional',
    bpm: 96,
    introBeats: 4,
    lines: [
      [
        { text: 'Should ', midi: 60, beats: 1 },
        { text: 'auld ', midi: 65, beats: 1.5 },
        { text: 'ac', midi: 65, beats: 0.5 },
        { text: 'quain', midi: 65, beats: 1 },
        { text: 'tance ', midi: 69, beats: 1 },
        { text: 'be ', midi: 67, beats: 1.5 },
        { text: 'for', midi: 65, beats: 0.5 },
        { text: 'got,', midi: 67, beats: 1 },
      ],
      [
        { text: 'And ', midi: 69, beats: 1 },
        { text: 'ne', midi: 65, beats: 1 },
        { text: 'ver ', midi: 65, beats: 1 },
        { text: 'brought ', midi: 69, beats: 1 },
        { text: 'to ', midi: 72, beats: 1 },
        { text: 'mind?', midi: 74, beats: 3 },
      ],
      [
        { text: 'For ', midi: 74, beats: 1 },
        { text: 'auld ', midi: 72, beats: 1.5 },
        { text: 'lang ', midi: 69, beats: 0.5 },
        { text: 'syne, ', midi: 69, beats: 1 },
        { text: 'my ', midi: 65, beats: 1 },
        { text: 'dear,', midi: 67, beats: 3 },
      ],
      [
        { text: 'For ', midi: 69, beats: 1 },
        { text: 'auld ', midi: 67, beats: 1 },
        { text: 'lang ', midi: 65, beats: 2 },
        { text: 'syne.', midi: 65, beats: 4 },
      ],
    ],
    chords: Array.from({ length: 9 }, (_, idx) => ({
      beats: 4,
      bass: idx % 2 === 1 ? 48 : 41,
      triad: idx % 2 === 1 ? ([60, 64, 67] as [number, number, number]) : ([57, 60, 65] as [number, number, number]),
    })),
  },
  {
    songCode: '10008',
    title: 'Amazing Grace',
    artist: 'Traditional',
    bpm: 92,
    introBeats: 3,
    lines: [
      [
        { text: 'A', midi: 60, beats: 1 },
        { text: 'ma', midi: 65, beats: 2 },
        { text: 'zing ', midi: 69, beats: 0.5 },
        { text: 'grace, ', midi: 65, beats: 0.5 },
        { text: 'how ', midi: 69, beats: 2 },
        { text: 'sweet ', midi: 67, beats: 1 },
        { text: 'the ', midi: 65, beats: 2 },
        { text: 'sound,', midi: 62, beats: 1 },
      ],
      [
        { text: 'That ', midi: 60, beats: 2 },
        { text: 'saved ', midi: 60, beats: 1 },
        { text: 'a ', midi: 65, beats: 2 },
        { text: 'wretch ', midi: 69, beats: 1 },
        { text: 'like ', midi: 67, beats: 1 },
        { text: 'me.', midi: 72, beats: 3 },
      ],
      [
        { text: 'I ', midi: 69, beats: 1 },
        { text: 'once ', midi: 72, beats: 2 },
        { text: 'was ', midi: 69, beats: 1 },
        { text: 'lost, ', midi: 65, beats: 2 },
        { text: 'but ', midi: 60, beats: 1 },
        { text: 'now ', midi: 62, beats: 2 },
        { text: 'am ', midi: 65, beats: 1 },
        { text: 'found.', midi: 65, beats: 3 },
      ],
    ],
    chords: Array.from({ length: 12 }, (_, idx) => ({
      beats: 3,
      bass: idx % 3 === 1 ? 46 : 41,
      triad: idx % 3 === 1 ? ([58, 62, 65] as [number, number, number]) : ([57, 60, 65] as [number, number, number]),
    })),
  },
  {
    songCode: '10009',
    title: 'Danny Boy',
    artist: 'Traditional',
    bpm: 88,
    introBeats: 4,
    lines: [
      [
        { text: 'Oh, ', midi: 64, beats: 1 },
        { text: 'Dan', midi: 65, beats: 1.5 },
        { text: 'ny ', midi: 67, beats: 0.5 },
        { text: 'Boy, ', midi: 69, beats: 2 },
        { text: 'the ', midi: 67, beats: 1 },
        { text: 'pipes, ', midi: 65, beats: 1 },
        { text: 'the ', midi: 62, beats: 1 },
        { text: 'pipes ', midi: 60, beats: 1 },
        { text: 'are ', midi: 64, beats: 1 },
        { text: 'cal', midi: 65, beats: 1 },
        { text: 'ling,', midi: 67, beats: 2 },
      ],
      [
        { text: 'From ', midi: 67, beats: 1 },
        { text: 'glen ', midi: 69, beats: 1.5 },
        { text: 'to ', midi: 71, beats: 0.5 },
        { text: 'glen, ', midi: 72, beats: 2 },
        { text: 'and ', midi: 71, beats: 1 },
        { text: 'down ', midi: 69, beats: 1 },
        { text: 'the ', midi: 67, beats: 1 },
        { text: 'moun', midi: 64, beats: 1 },
        { text: 'tain ', midi: 62, beats: 1 },
        { text: 'side.', midi: 60, beats: 3 },
      ],
    ],
    chords: Array.from({ length: 8 }, (_, idx) => ({
      beats: 4,
      bass: idx % 2 === 1 ? 43 : 48,
      triad: idx % 2 === 1 ? ([59, 62, 67] as [number, number, number]) : ([60, 64, 67] as [number, number, number]),
    })),
  },
  {
    songCode: '10010',
    title: 'Happy Birthday',
    artist: 'Party Classic',
    bpm: 112,
    introBeats: 3,
    lines: [
      [
        { text: 'Hap', midi: 60, beats: 0.75 },
        { text: 'py ', midi: 60, beats: 0.25 },
        { text: 'Birth', midi: 62, beats: 1 },
        { text: 'day ', midi: 60, beats: 1 },
        { text: 'to ', midi: 65, beats: 1 },
        { text: 'you,', midi: 64, beats: 2 },
      ],
      [
        { text: 'Hap', midi: 60, beats: 0.75 },
        { text: 'py ', midi: 60, beats: 0.25 },
        { text: 'Birth', midi: 62, beats: 1 },
        { text: 'day ', midi: 60, beats: 1 },
        { text: 'to ', midi: 67, beats: 1 },
        { text: 'you,', midi: 65, beats: 2 },
      ],
      [
        { text: 'Hap', midi: 60, beats: 0.75 },
        { text: 'py ', midi: 60, beats: 0.25 },
        { text: 'Birth', midi: 72, beats: 1 },
        { text: 'day ', midi: 69, beats: 1 },
        { text: 'dear ', midi: 65, beats: 1 },
        { text: 'friend,', midi: 64, beats: 1 },
        { text: 'hey!', midi: 62, beats: 2 },
      ],
      [
        { text: 'Hap', midi: 70, beats: 0.75 },
        { text: 'py ', midi: 70, beats: 0.25 },
        { text: 'Birth', midi: 69, beats: 1 },
        { text: 'day ', midi: 65, beats: 1 },
        { text: 'to ', midi: 67, beats: 1 },
        { text: 'you!', midi: 65, beats: 3 },
      ],
    ],
    chords: Array.from({ length: 10 }, (_, idx) => ({
      beats: 3,
      bass: idx % 3 === 1 ? 48 : 41,
      triad: idx % 3 === 1 ? ([60, 64, 67] as [number, number, number]) : ([57, 60, 65] as [number, number, number]),
    })),
  },
];

function pushUint16BE(out: number[], value: number): void {
  out.push((value >>> 8) & 0xff, value & 0xff);
}

function pushUint32BE(out: number[], value: number): void {
  out.push(
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  );
}

function pushVarLen(out: number[], value: number): void {
  const safe = Math.max(0, Math.round(value));
  let buffer = safe & 0x7f;
  const bytes = [buffer];
  let rem = safe >> 7;
  while (rem > 0) {
    buffer = (rem & 0x7f) | 0x80;
    bytes.unshift(buffer);
    rem >>= 7;
  }
  for (const b of bytes) {
    out.push(b);
  }
}

function encodeUtf8Bytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function pushMetaEvent(out: number[], deltaTicks: number, metaType: number, data: number[]): void {
  pushVarLen(out, deltaTicks);
  out.push(0xff, metaType);
  pushVarLen(out, data.length);
  for (const b of data) {
    out.push(b);
  }
}

function wrapTrackChunk(trackBytes: number[]): number[] {
  const chunk: number[] = [0x4d, 0x54, 0x72, 0x6b]; // MTrk
  pushUint32BE(chunk, trackBytes.length);
  for (const b of trackBytes) {
    chunk.push(b);
  }
  return chunk;
}

export function buildStarterKarBinary(blueprint: StarterSongBlueprint): Uint8Array {
  const usPerQuarter = Math.round(60_000_000 / blueprint.bpm);
  const introTicks = Math.round(blueprint.introBeats * PPQ);

  // Track 0: Tempo, @T metadata, and FF 05 syllable-level lyrics
  const metaTrack: number[] = [];
  pushMetaEvent(metaTrack, 0, 0x03, encodeUtf8Bytes('Lyrics'));
  pushMetaEvent(metaTrack, 0, 0x51, [
    (usPerQuarter >>> 16) & 0xff,
    (usPerQuarter >>> 8) & 0xff,
    usPerQuarter & 0xff,
  ]);
  pushMetaEvent(metaTrack, 0, 0x01, encodeUtf8Bytes(`@T${blueprint.title}`));
  pushMetaEvent(metaTrack, 0, 0x01, encodeUtf8Bytes(`@T${blueprint.artist}`));

  let pendingMetaDelta = introTicks;
  for (const line of blueprint.lines) {
    for (let idx = 0; idx < line.length; idx += 1) {
      const syl = line[idx]!;
      const lyricText = idx === 0 ? `/${syl.text}` : syl.text;
      pushMetaEvent(metaTrack, pendingMetaDelta, 0x05, encodeUtf8Bytes(lyricText));
      pendingMetaDelta = Math.round(syl.beats * PPQ);
    }
  }
  pushMetaEvent(metaTrack, pendingMetaDelta, 0x2f, []);

  // Track 1: Channel 0 Guide Melody
  const melodyTrack: number[] = [];
  pushMetaEvent(melodyTrack, 0, 0x03, encodeUtf8Bytes('Melody'));
  pushVarLen(melodyTrack, 0);
  melodyTrack.push(0xc0, 73); // Flute lead

  let pendingMelodyDelta = introTicks;
  for (const line of blueprint.lines) {
    for (const syl of line) {
      const ticks = Math.max(60, Math.round(syl.beats * PPQ));
      if (syl.midi > 0) {
        const noteDuration = Math.max(40, Math.round(ticks * 0.88));
        const restGap = Math.max(10, ticks - noteDuration);
        pushVarLen(melodyTrack, pendingMelodyDelta);
        melodyTrack.push(0x90, syl.midi, 96);
        pushVarLen(melodyTrack, noteDuration);
        melodyTrack.push(0x80, syl.midi, 0);
        pendingMelodyDelta = restGap;
      } else {
        pendingMelodyDelta += ticks;
      }
    }
  }
  pushMetaEvent(melodyTrack, pendingMelodyDelta, 0x2f, []);

  // Track 2: Channel 1 Piano Chords
  const chordTrack: number[] = [];
  pushMetaEvent(chordTrack, 0, 0x03, encodeUtf8Bytes('Chords'));
  pushVarLen(chordTrack, 0);
  chordTrack.push(0xc1, 0); // Acoustic Grand Piano

  let pendingChordDelta = 0;
  for (const bar of blueprint.chords) {
    const barTicks = Math.max(120, Math.round(bar.beats * PPQ));
    const holdTicks = Math.max(80, Math.round(barTicks * 0.9));
    for (let i = 0; i < bar.triad.length; i += 1) {
      pushVarLen(chordTrack, i === 0 ? pendingChordDelta : 0);
      chordTrack.push(0x91, bar.triad[i]!, 64);
    }
    for (let i = 0; i < bar.triad.length; i += 1) {
      pushVarLen(chordTrack, i === 0 ? holdTicks : 0);
      chordTrack.push(0x81, bar.triad[i]!, 0);
    }
    pendingChordDelta = Math.max(10, barTicks - holdTicks);
  }
  pushMetaEvent(chordTrack, pendingChordDelta, 0x2f, []);

  // Track 3: Channel 2 Bassline
  const bassTrack: number[] = [];
  pushMetaEvent(bassTrack, 0, 0x03, encodeUtf8Bytes('Bass'));
  pushVarLen(bassTrack, 0);
  bassTrack.push(0xc2, 32); // Acoustic Bass

  let pendingBassDelta = 0;
  for (const bar of blueprint.chords) {
    const barTicks = Math.max(120, Math.round(bar.beats * PPQ));
    const holdTicks = Math.max(80, Math.round(barTicks * 0.85));
    pushVarLen(bassTrack, pendingBassDelta);
    bassTrack.push(0x92, bar.bass, 78);
    pushVarLen(bassTrack, holdTicks);
    bassTrack.push(0x82, bar.bass, 0);
    pendingBassDelta = Math.max(10, barTicks - holdTicks);
  }
  pushMetaEvent(bassTrack, pendingBassDelta, 0x2f, []);

  const fileBytes: number[] = [0x4d, 0x54, 0x68, 0x64]; // MThd
  pushUint32BE(fileBytes, 6);
  pushUint16BE(fileBytes, 1); // Format 1
  pushUint16BE(fileBytes, 4); // 4 tracks
  pushUint16BE(fileBytes, PPQ);

  for (const chunk of [
    wrapTrackChunk(metaTrack),
    wrapTrackChunk(melodyTrack),
    wrapTrackChunk(chordTrack),
    wrapTrackChunk(bassTrack),
  ]) {
    for (const b of chunk) {
      fileBytes.push(b);
    }
  }

  return new Uint8Array(fileBytes);
}

export function createStarterSongbookEntries(): StarterSongbookEntry[] {
  return STARTER_SONGS.map((song, index) => {
    const trackId = `starter-${song.songCode}`;
    const bytes = buildStarterKarBinary(song);
    const parsed = parseMidiKaraoke(bytes, {
      title: song.title,
      artist: song.artist,
      trackId,
    });

    const lyrics: LyricsDocument = {
      ...parsed.lyrics,
      id: trackId,
      trackId,
      title: song.title,
      artist: song.artist,
      source: 'local-file',
      updatedAt: BASE_TIMESTAMP + index,
    };

    const track: Track = {
      id: trackId,
      songCode: song.songCode,
      sourceType: 'local-midi-kar',
      title: song.title,
      artist: song.artist,
      durationMs: Math.max(15000, Math.round(parsed.durationMs)),
      hasBlobInDb: true,
      syncOffsetMs: 0,
      lyricsId: trackId,
      isFavorite: false,
      createdAt: BASE_TIMESTAMP + index,
    };

    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
    return {
      track,
      blob,
      mimeType: 'audio/midi',
      lyrics,
    };
  });
}
