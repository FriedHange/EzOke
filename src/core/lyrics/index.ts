export { parseLrc, serializeLrc, type ParseLrcOptions } from './lrcParser';
export { parseQrc, type ParseQrcOptions } from './qrcParser';
export { parseTtml, parseTtmlTimestampMs, type ParseTtmlOptions } from './ttmlParser';
export {
  stripParentheticalsFromDocument,
  stripParentheticalsFromLine,
  stripParentheticalsFromText,
  stripParentheticalsFromWords,
} from './parentheticalFilter';
export {
  computeAutoDurationOffsetMs,
  computeEffectiveTimeMs,
  DEFAULT_INSTRUMENTAL_GAP_MS,
  findActiveLineIndex,
  findActiveWordIndex,
  getInstrumentalGapInfo,
  MAX_SYNC_OFFSET_MS,
  MIN_SYNC_OFFSET_MS,
  type InstrumentalGapInfo,
} from './syncEngine';
export { parseYouTubeSongTitle, type ParsedSongTitle, type SongTitlePair } from './titleParser';
export {
  buildSyllableSweepWords,
  buildSweepWords,
  computeWordSweepPcts,
  countWordSyllables,
  getPunctuationPauseUnits,
  splitWordIntoSyllables,
  type BuildSweepWordsOptions,
  type SweepWordSpan,
} from './sweepTiming';
export type { LyricsCandidate, LyricsProvider, LyricsQuery, LyricsStructuredQuery } from './LyricsProvider';
export {
  BetterLyricsLegatoProvider,
  betterLyricsLegatoProvider,
  BetterLyricsPortatoProvider,
  betterLyricsPortatoProvider,
  BetterLyricsProvider,
  betterLyricsProvider,
  BiniLyricsProvider,
  biniLyricsProvider,
  parseLyricsPlusJson,
  UnisonProvider,
  unisonProvider,
  type BetterLyricsProviderOptions,
  type BiniLyricsProviderOptions,
  type LyricsPlusLineItem,
  type LyricsPlusResponsePayload,
  type LyricsPlusSyllabusItem,
  type UnisonProviderOptions,
} from './BetterLyricsProvider';
export {
  LrclibProvider,
  lrclibProvider,
  sortLrclibCandidates,
  type LrclibApiRecord,
  type LrclibProviderOptions,
} from './LrclibProvider';
export {
  ProxyLyricsProvider,
  proxyLyricsProvider,
  type ProxyLyricsProviderOptions,
} from './ProxyLyricsProvider';
export {
  LyricsService,
  lyricsService,
  type LyricsServiceDependencies,
  type ResolveLyricsOptions,
} from './LyricsService';
