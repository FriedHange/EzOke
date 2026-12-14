import { describe, expect, it } from 'vitest';
import { parseYouTubeSongTitle } from '@/core/lyrics/titleParser';

describe('parseYouTubeSongTitle', () => {
  it('parses "Open Arms - Journey (Karaoke Version)" as Title - Artist and strips Sing King channel', () => {
    const res = parseYouTubeSongTitle('Open Arms - Journey (Karaoke Version)', 'Sing King');
    expect(res.title).toBe('Open Arms');
    expect(res.artist).toBe('Journey');
    expect(res.swapped).toEqual({ title: 'Journey', artist: 'Open Arms' });
    expect(res.cleanQuery).toBe('Open Arms Journey');
  });

  it('parses "Journey - Open Arms (Karaoke / Instrumental) [HD]" with swapped candidate', () => {
    const res = parseYouTubeSongTitle('Journey - Open Arms (Karaoke / Instrumental) [HD]');
    expect(res.title).toBe('Journey');
    expect(res.artist).toBe('Open Arms');
    expect(res.swapped).toEqual({ title: 'Open Arms', artist: 'Journey' });
  });

  it('extracts explicit "Originally Performed by" attribution', () => {
    const res = parseYouTubeSongTitle(
      'Open Arms (Originally Performed by Journey) [Karaoke]',
      'KaraFun Karaoke',
    );
    expect(res.title).toBe('Open Arms');
    expect(res.artist).toBe('Journey');
    expect(res.swapped).toBeUndefined();
    expect(res.cleanQuery).toBe('Open Arms Journey');
  });

  it('extracts "Open Arms by Journey - Piano Karaoke Lower Key -2 | Sing King"', () => {
    const res = parseYouTubeSongTitle(
      'Open Arms by Journey - Piano Karaoke Lower Key -2 | Sing King',
      'Sing King',
    );
    expect(res.title).toBe('Open Arms');
    expect(res.artist).toBe('Journey');
    expect(res.swapped).toBeUndefined();
  });

  it('extracts "made famous by" and "in the style of" attributions', () => {
    const famous = parseYouTubeSongTitle('Tadhana [Made Famous by Up Dharma Down] (Minus One)');
    expect(famous.title).toBe('Tadhana');
    expect(famous.artist).toBe('Up Dharma Down');

    const styleOf = parseYouTubeSongTitle('My Way (In the Style of Frank Sinatra) [4K]');
    expect(styleOf.title).toBe('My Way');
    expect(styleOf.artist).toBe('Frank Sinatra');
  });

  it('never uses channelName as artist when channel appears in title or standalone', () => {
    const res = parseYouTubeSongTitle(
      'Eraserheads - Ang Huling El Bimbo | Atomic Karaoke (Official Video)',
      'Atomic Karaoke',
    );
    expect(res.title).toBe('Eraserheads');
    expect(res.artist).toBe('Ang Huling El Bimbo');
    expect(res.swapped).toEqual({ title: 'Ang Huling El Bimbo', artist: 'Eraserheads' });
    expect(res.cleanQuery).not.toContain('Atomic');
  });

  it('decodes HTML entities and normalizes unicode dashes and pipes', () => {
    const res = parseYouTubeSongTitle(
      'Ben&amp;Ben – Leaves ｜ Acoustic Karaoke [Male Key +2] // OPM',
      'OPM Videoke',
    );
    expect(res.title).toBe('Ben&Ben');
    expect(res.artist).toBe('Leaves');
    expect(res.swapped).toEqual({ title: 'Leaves', artist: 'Ben&Ben' });
  });

  it('preserves meaningful title parentheses that are not karaoke noise', () => {
    const res = parseYouTubeSongTitle(
      '(Everything I Do) I Do It For You - Bryan Adams (Karaoke Version)',
    );
    expect(res.title).toBe('(Everything I Do) I Do It For You');
    expect(res.artist).toBe('Bryan Adams');
    expect(res.swapped).toEqual({
      title: 'Bryan Adams',
      artist: '(Everything I Do) I Do It For You',
    });
  });

  it('strips trailing key shift tokens and standalone noise phrases', () => {
    const res = parseYouTubeSongTitle(
      'Bohemian Rhapsody - Queen - Female Key -1 - Backing Track - HQ',
    );
    expect(res.title).toBe('Bohemian Rhapsody');
    expect(res.artist).toBe('Queen');
    expect(res.swapped).toEqual({ title: 'Queen', artist: 'Bohemian Rhapsody' });
  });

  it('handles single-segment titles without inventing channel as artist', () => {
    const res = parseYouTubeSongTitle('Buwan (Minus One With Lyrics)', 'Pinoy Videoke Hub');
    expect(res.title).toBe('Buwan');
    expect(res.artist).toBe('');
    expect(res.cleanQuery).toBe('Buwan');
  });

  it('handles "Stand By Me" without mis-splitting "by Me" as artist', () => {
    const res = parseYouTubeSongTitle('Stand By Me - Ben E. King (Karaoke)');
    expect(res.title).toBe('Stand By Me');
    expect(res.artist).toBe('Ben E. King');
    expect(res.swapped).toEqual({ title: 'Ben E. King', artist: 'Stand By Me' });
  });

  it('handles Japanese brackets and slowed/reverb/tribute tags cleanly', () => {
    const res = parseYouTubeSongTitle('Rivermaya — 214 【No Vocals / Tribute】 [Slowed + Reverb]');
    expect(res.title).toBe('Rivermaya');
    expect(res.artist).toBe('214');
    expect(res.swapped).toEqual({ title: '214', artist: 'Rivermaya' });
  });

  it('extracts non-noise bracketed/parenthetical artist and ignores uploader channel', () => {
    const airSupply = parseYouTubeSongTitle(
      'HERE I AM [ AIR SUPPLY ] INSTRUMENTAL | MINUS ONE',
      'SYNCTUNADO',
    );
    expect(airSupply.title).toBe('HERE I AM');
    expect(airSupply.artist).toBe('AIR SUPPLY');
    expect(airSupply.swapped).toEqual({ title: 'AIR SUPPLY', artist: 'HERE I AM' });
    expect(airSupply.cleanQuery).toBe('HERE I AM AIR SUPPLY');

    const bini = parseYouTubeSongTitle('Pantropiko (BINI) Karaoke');
    expect(bini.title).toBe('Pantropiko');
    expect(bini.artist).toBe('BINI');
    expect(bini.swapped).toEqual({ title: 'BINI', artist: 'Pantropiko' });

    const journey = parseYouTubeSongTitle('Open Arms [Journey] Minus One');
    expect(journey.title).toBe('Open Arms');
    expect(journey.artist).toBe('Journey');
    expect(journey.swapped).toEqual({ title: 'Journey', artist: 'Open Arms' });
  });
});
