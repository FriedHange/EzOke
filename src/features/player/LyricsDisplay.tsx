import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  buildSyllableSweepWords,
  computeWordSweepPcts,
  type SweepWordSpan,
} from '@/core/lyrics/sweepTiming';
import {
  computeEffectiveTimeMs,
  DEFAULT_INSTRUMENTAL_GAP_MS,
  type InstrumentalGapInfo,
} from '@/core/lyrics/syncEngine';
import { useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';
import type { LyricLine, LyricsDocument } from '@/types/lyrics';
import type { LyricTransitionStyle } from '@/types/theme';

export interface LyricsDisplayProps {
  lyricsDoc: LyricsDocument | null;
  activeLineIndex: number;
  activeWordIndex?: number;
  instrumentalGap?: InstrumentalGapInfo;
  fontScale?: number;
  hidden?: boolean;
  onLineSelect?: (timeMs: number) => void;
}

type VisibleLineRole = 'prev' | 'active' | 'next' | 'extra-0' | 'extra-1';

interface VisibleLineEntry {
  lineIndex: number;
  line: LyricLine;
  role: VisibleLineRole;
  targetOpacity: number;
  alignClass: string;
}

const TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const TRANSITION_DURATION_MS = 380;
const COUNTDOWN_LEAD_IN_MS = 4000;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function buildLineKeyframes(
  role: VisibleLineRole,
  targetOpacity: number,
  deltaY: number,
  isNew: boolean,
  dir: number,
  transition: LyricTransitionStyle,
): { keyframes: Keyframe[]; duration: number } {
  if (!isNew) {
    const clampedDelta = Math.max(-180, Math.min(180, deltaY));
    const startScale = role === 'active' ? 0.94 : role === 'prev' ? 1.05 : 1;
    const endScale = 1;
    const startOpacity = role === 'active' ? 0.82 : role === 'prev' ? 0.92 : Math.max(0.35, targetOpacity - 0.18);
    if (transition === 'fade') {
      return {
        duration: TRANSITION_DURATION_MS,
        keyframes: [
          { transform: `translate3d(0, ${clampedDelta}px, 0)`, opacity: startOpacity },
          { transform: 'translate3d(0, 0, 0)', opacity: targetOpacity },
        ],
      };
    }
    return {
      duration: TRANSITION_DURATION_MS,
      keyframes: [
        {
          transform: `translate3d(0, ${clampedDelta}px, 0) scale(${startScale})`,
          opacity: startOpacity,
        },
        {
          transform: `translate3d(0, 0, 0) scale(${endScale})`,
          opacity: targetOpacity,
        },
      ],
    };
  }

  const enterOffset = dir * (role === 'active' ? 28 : 22);

  switch (transition) {
    case 'fade':
      return {
        duration: TRANSITION_DURATION_MS,
        keyframes: [
          { opacity: 0 },
          { opacity: targetOpacity },
        ],
      };
    case 'pop-scale':
      return {
        duration: TRANSITION_DURATION_MS,
        keyframes: [
          {
            opacity: 0,
            transform: `translate3d(0, ${enterOffset * 0.6}px, 0) scale(${role === 'active' ? 0.88 : 0.94})`,
          },
          {
            opacity: targetOpacity,
            transform: 'translate3d(0, 0, 0) scale(1)',
          },
        ],
      };
    case 'blur-focus':
      return {
        duration: TRANSITION_DURATION_MS,
        keyframes: [
          {
            opacity: 0,
            filter: 'blur(8px)',
            transform: `translate3d(0, ${enterOffset * 0.5}px, 0) scale(1.03)`,
          },
          {
            opacity: targetOpacity,
            filter: 'blur(0px)',
            transform: 'translate3d(0, 0, 0) scale(1)',
          },
        ],
      };
    case 'karaoke-flip':
      return {
        duration: 420,
        keyframes: [
          {
            opacity: 0,
            transform:
              role === 'active'
                ? 'perspective(700px) rotateX(52deg) translate3d(0, 14px, 0)'
                : `translate3d(0, ${enterOffset}px, 0)`,
          },
          {
            opacity: targetOpacity,
            transform: 'perspective(700px) rotateX(0deg) translate3d(0, 0, 0)',
          },
        ],
      };
    case 'slide-up':
    default:
      return {
        duration: TRANSITION_DURATION_MS,
        keyframes: [
          {
            opacity: 0,
            transform: `translate3d(0, ${enterOffset}px, 0)`,
          },
          {
            opacity: targetOpacity,
            transform: 'translate3d(0, 0, 0)',
          },
        ],
      };
  }
}

export function LyricsDisplay({
  lyricsDoc,
  activeLineIndex,
  instrumentalGap,
  fontScale: propFontScale,
  hidden = false,
  onLineSelect,
}: LyricsDisplayProps) {
  const lyricFont = useThemeStore((state) => state.lyricFont);
  const storeFontScale = useThemeStore((state) => state.lyricFontScale);
  const sweepColor = useThemeStore((state) => state.sweepColor);
  const outlineStyle = useThemeStore((state) => state.outlineStyle);
  const upcomingColor = useThemeStore((state) => state.upcomingColor);
  const strokeWidthPx = useThemeStore((state) => state.strokeWidthPx);
  const lyricLayout = useThemeStore((state) => state.lyricLayout);
  const lyricTransition = useThemeStore((state) => state.lyricTransition);

  const status = usePlayerStore((state) => state.status);
  const introCountdown = usePlayerStore((state) => state.introCountdown);
  const syncOffsetMs = usePlayerStore((state) => state.syncOffsetMs);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const wordTokenRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const wordFillRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const lineNodeRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const prevTopsRef = useRef<Map<number, number>>(new Map());
  const prevActiveRef = useRef<{ docId: string | null; activeLineIndex: number }>({
    docId: null,
    activeLineIndex: -999,
  });
  const activeAnimationsRef = useRef<WeakMap<HTMLElement, Animation>>(new WeakMap());

  const fontScale = propFontScale ?? storeFontScale;

  const isBeforeStart = activeLineIndex < 0;
  const activeLine =
    lyricsDoc?.isSynced && !isBeforeStart ? (lyricsDoc.lines[activeLineIndex] ?? null) : null;
  const nextLineForTiming =
    lyricsDoc?.isSynced && !isBeforeStart ? (lyricsDoc.lines[activeLineIndex + 1] ?? null) : null;

  // Progressive syllable/word sweep is ONLY enabled when real timed tokens exist on the line.
  // Pure line-synced lyrics highlight the entire active line at once to avoid pace drift.
  const hasTimedTokens = Boolean(activeLine?.words && activeLine.words.length > 0);

  const sweepWords = useMemo(
    () =>
      activeLine && hasTimedTokens
        ? buildSyllableSweepWords(activeLine, nextLineForTiming?.timeMs)
        : [],
    [activeLine, hasTimedTokens, nextLineForTiming?.timeMs],
  );

  const tokenGroups = useMemo(() => {
    const groups: Array<Array<{ word: SweepWordSpan; spanIndex: number }>> = [];
    let currentGroup: Array<{ word: SweepWordSpan; spanIndex: number }> = [];
    for (let i = 0; i < sweepWords.length; i += 1) {
      const word = sweepWords[i]!;
      currentGroup.push({ word, spanIndex: i });
      if (!word.joinNext) {
        groups.push(currentGroup);
        currentGroup = [];
      }
    }
    if (currentGroup.length > 0) {
      groups.push(currentGroup);
    }
    return groups;
  }, [sweepWords]);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) {
      return;
    }
    const safeScale = Number.isFinite(fontScale) ? Math.min(1.5, Math.max(0.75, fontScale)) : 1;
    node.style.setProperty('--kf-lyric-scale', String(safeScale));
  }, [fontScale]);

  const paintSweep = useCallback(() => {
    if (
      hidden ||
      introCountdown !== null ||
      !lyricsDoc?.isSynced ||
      lyricsDoc.lines.length === 0 ||
      sweepWords.length === 0
    ) {
      return;
    }

    const liveOffsetMs = usePlayerStore.getState().syncOffsetMs;
    const effectiveMs = computeEffectiveTimeMs(getCurrentTimeMs(), liveOffsetMs);
    const pcts = computeWordSweepPcts(sweepWords, effectiveMs);
    for (let i = 0; i < sweepWords.length; i += 1) {
      const target = wordFillRefs.current[i];
      const token = wordTokenRefs.current[i];
      const pct = pcts[i] ?? 0;
      const sweepState = pct >= 99.5 ? 'done' : pct <= 0.1 ? 'idle' : 'sweeping';
      if (target) {
        target.style.setProperty('--kf-word-pct', `${pct.toFixed(1)}%`);
        target.dataset.sweepState = sweepState;
      }
      if (token) {
        token.dataset.sweepState = sweepState;
      }
    }
  }, [hidden, introCountdown, lyricsDoc, sweepWords, getCurrentTimeMs]);

  // Repaint immediately when offset changes without tearing down the rAF loop.
  useEffect(() => {
    paintSweep();
  }, [syncOffsetMs, paintSweep]);

  useEffect(() => {
    wordTokenRefs.current.length = sweepWords.length;
    wordFillRefs.current.length = sweepWords.length;

    if (
      hidden ||
      introCountdown !== null ||
      !lyricsDoc?.isSynced ||
      lyricsDoc.lines.length === 0 ||
      sweepWords.length === 0
    ) {
      return;
    }

    paintSweep();

    if (status !== 'playing' || activeLineIndex < 0) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      paintSweep();
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [hidden, introCountdown, lyricsDoc, activeLineIndex, sweepWords, status, paintSweep]);

  const isOutroPause = Boolean(instrumentalGap?.isOutro);
  const isLongPause = Boolean(
    instrumentalGap?.isInstrumental &&
      !isOutroPause &&
      instrumentalGap.durationMs > DEFAULT_INSTRUMENTAL_GAP_MS,
  );
  const isPauseHidingLyrics =
    isOutroPause || (isLongPause && (instrumentalGap?.remainingMs ?? 0) > COUNTDOWN_LEAD_IN_MS);

  const visibleLines = useMemo<VisibleLineEntry[]>(() => {
    if (!lyricsDoc?.isSynced || lyricsDoc.lines.length === 0 || isPauseHidingLyrics) {
      return [];
    }

    const lines = lyricsDoc.lines;
    const showPrevLine = lyricLayout === 'center-stage' || lyricLayout === 'teleprompter';
    const isDualSplit = lyricLayout === 'dual-split';
    const entries: VisibleLineEntry[] = [];

    const alignForIndex = (idx: number): string => {
      if (!isDualSplit) {
        return '';
      }
      return Math.max(0, idx) % 2 === 0 ? 'self-start text-left max-w-[85%]' : 'self-end text-right max-w-[85%]';
    };

    // During the final 4-second countdown of a long pause, show only the upcoming cue lines
    // (never the stale finished line from before the instrumental break).
    if (isLongPause) {
      const cueStartIdx =
        instrumentalGap && instrumentalGap.nextLineIndex >= 0
          ? instrumentalGap.nextLineIndex
          : isBeforeStart
            ? 0
            : activeLineIndex + 1;
      const cueLine = lines[cueStartIdx];
      if (cueLine) {
        entries.push({
          lineIndex: cueStartIdx,
          line: cueLine,
          role: 'next',
          targetOpacity: 0.92,
          alignClass: alignForIndex(cueStartIdx),
        });
      }
      const followingIdx = cueStartIdx + 1;
      const followingLine = lines[followingIdx];
      if (followingLine) {
        entries.push({
          lineIndex: followingIdx,
          line: followingLine,
          role: 'extra-0',
          targetOpacity: 0.65,
          alignClass: alignForIndex(followingIdx),
        });
      }
      return entries;
    }

    if (showPrevLine && activeLineIndex > 0) {
      const prevIdx = activeLineIndex - 1;
      const prev = lines[prevIdx];
      if (prev) {
        entries.push({
          lineIndex: prevIdx,
          line: prev,
          role: 'prev',
          targetOpacity: 0.55,
          alignClass: alignForIndex(prevIdx),
        });
      }
    }

    if (!isBeforeStart && activeLine) {
      entries.push({
        lineIndex: activeLineIndex,
        line: activeLine,
        role: 'active',
        targetOpacity: 1,
        alignClass: alignForIndex(activeLineIndex),
      });
    }

    const nextIdx = isBeforeStart ? 0 : activeLineIndex + 1;
    const next = lines[nextIdx];
    if (next) {
      entries.push({
        lineIndex: nextIdx,
        line: next,
        role: 'next',
        targetOpacity: isBeforeStart ? 0.9 : 0.85,
        alignClass: alignForIndex(nextIdx),
      });
    }

    if (lyricLayout === 'teleprompter') {
      [nextIdx + 1, nextIdx + 2].forEach((idx, offset) => {
        const extra = lines[idx];
        if (extra) {
          entries.push({
            lineIndex: idx,
            line: extra,
            role: offset === 0 ? 'extra-0' : 'extra-1',
            targetOpacity: offset === 0 ? 0.65 : 0.45,
            alignClass: alignForIndex(idx),
          });
        }
      });
    }

    return entries;
  }, [
    lyricsDoc,
    activeLineIndex,
    activeLine,
    isBeforeStart,
    lyricLayout,
    isPauseHidingLyrics,
    isLongPause,
    instrumentalGap,
  ]);

  const docId = lyricsDoc
    ? `${lyricsDoc.id}:${lyricsDoc.updatedAt ?? 0}:${lyricsDoc.source}:${lyricsDoc.lines.length}`
    : null;

  useLayoutEffect(() => {
    const nextTops = new Map<number, number>();
    for (const item of visibleLines) {
      const node = lineNodeRefs.current.get(item.lineIndex);
      if (node) {
        nextTops.set(item.lineIndex, node.getBoundingClientRect().top);
      }
    }

    const prevState = prevActiveRef.current;
    const sameDoc = prevState.docId === docId;
    const lineChanged = prevState.activeLineIndex !== activeLineIndex;
    const isLargeJump =
      prevState.activeLineIndex >= -1 &&
      Math.abs(activeLineIndex - prevState.activeLineIndex) > 1;
    const shouldAnimate =
      !hidden &&
      introCountdown === null &&
      lyricTransition !== 'instant' &&
      !prefersReducedMotion() &&
      sameDoc &&
      lineChanged &&
      !isLargeJump &&
      visibleLines.length > 0;

    const dir = activeLineIndex >= prevState.activeLineIndex ? 1 : -1;

    if (!sameDoc || lineChanged) {
      for (const item of visibleLines) {
        const node = lineNodeRefs.current.get(item.lineIndex);
        if (!node) {
          continue;
        }
        const priorAnim = activeAnimationsRef.current.get(node);
        if (priorAnim) {
          priorAnim.cancel();
          activeAnimationsRef.current.delete(node);
        }
      }
    }

    if (shouldAnimate) {
      for (const item of visibleLines) {
        const node = lineNodeRefs.current.get(item.lineIndex);
        if (!node || typeof node.animate !== 'function') {
          continue;
        }

        const prevTop = prevTopsRef.current.get(item.lineIndex);
        const currTop = nextTops.get(item.lineIndex);
        const isNew = prevTop === undefined || currTop === undefined;
        const deltaY = !isNew ? prevTop - currTop : 0;

        if (!isNew && Math.abs(deltaY) < 1 && item.role !== 'active') {
          continue;
        }

        const { keyframes, duration } = buildLineKeyframes(
          item.role,
          item.targetOpacity,
          deltaY,
          isNew,
          dir,
          lyricTransition,
        );

        const anim = node.animate(keyframes, {
          duration,
          easing: TRANSITION_EASING,
          fill: 'backwards',
        });
        activeAnimationsRef.current.set(node, anim);
      }
    }

    prevTopsRef.current = nextTops;
    prevActiveRef.current = { docId, activeLineIndex };
  }, [visibleLines, activeLineIndex, docId, lyricLayout, lyricTransition, hidden, introCountdown]);

  if (hidden || introCountdown !== null || !lyricsDoc) {
    return null;
  }

  if (!lyricsDoc.isSynced || lyricsDoc.lines.length === 0) {
    const plainLines = (lyricsDoc.plainText ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (plainLines.length === 0) {
      return null;
    }

    return (
      <div
        ref={containerRef}
        data-lyric-font={lyricFont}
        data-outline-style={outlineStyle}
        data-upcoming-color={upcomingColor}
        data-stroke-width={String(strokeWidthPx)}
        data-lyric-layout={lyricLayout}
        data-lyric-transition={lyricTransition}
        className="kf-lyric-layout-container fixed inset-0 z-10 pointer-events-none flex flex-col items-center px-4 sm:px-10 pt-20"
      >
        <div className="pointer-events-auto w-full max-w-4xl max-h-full overflow-y-auto kf-scroll-contain text-center flex flex-col gap-3 py-4">
          {plainLines.map((line, index) => (
            <p
              key={`${index}-${line}`}
              className="kf-stage-lyric-next kf-videoke-stroke text-ink/90 break-words select-text"
            >
              {line}
            </p>
          ))}
        </div>
      </div>
    );
  }

  const isDualSplit = lyricLayout === 'dual-split';
  const supportsWaapi =
    typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.animate === 'function';

  const showCountdownDots = isLongPause;
  const remainingSec = isLongPause
    ? Math.max(0, Math.ceil((instrumentalGap?.remainingMs ?? 0) / 1000))
    : 0;
  const litDotsCount =
    showCountdownDots && remainingSec > 0 && remainingSec <= 4 ? remainingSec : 0;

  return (
    <div
      ref={containerRef}
      data-lyric-font={lyricFont}
      data-sweep-color={sweepColor}
      data-outline-style={outlineStyle}
      data-upcoming-color={upcomingColor}
      data-stroke-width={String(strokeWidthPx)}
      data-lyric-layout={lyricLayout}
      data-lyric-transition={lyricTransition}
      data-highlight-mode={hasTimedTokens ? 'token' : 'line'}
      data-flip-fallback={supportsWaapi ? 'false' : 'true'}
      className="kf-lyric-layout-container fixed inset-0 z-10 pointer-events-none flex flex-col items-center px-4 sm:px-10 pt-20"
    >
      <div
        className={[
          'w-full max-w-[min(92vw,76rem)] 2xl:max-w-[min(86vw,92rem)] flex flex-col gap-3 sm:gap-5',
          isDualSplit ? 'items-stretch' : 'items-center text-center',
        ].join(' ')}
      >
        {/* 4-Dot Videoke Countdown Indicator */}
        {showCountdownDots && (
          <div
            role="status"
            aria-label={litDotsCount > 0 ? `Vocal entry in ${litDotsCount}` : 'Instrumental break'}
            className="self-center flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-chrome/65 border border-seam/70 backdrop-blur-sm"
          >
            {[4, 3, 2, 1].map((dotNumber) => {
              const isLit = litDotsCount >= dotNumber;
              return (
                <span
                  key={dotNumber}
                  aria-hidden="true"
                  className={[
                    'h-3 w-3 rounded-full transition-colors duration-150',
                    isLit ? 'bg-accent scale-110' : 'bg-muted/35',
                  ].join(' ')}
                />
              );
            })}
          </div>
        )}

        {visibleLines.map((item) => {
          const lineText = item.line.text.trim().length > 0 ? item.line.text : '...';
          const isActive = item.role === 'active';
          const isNext = item.role === 'next';
          const roleClass = isActive
            ? 'kf-lyric-enter kf-stage-lyric-active select-text'
            : isNext
              ? isBeforeStart
                ? 'kf-lyric-enter-next kf-stage-lyric-active opacity-90'
                : 'kf-lyric-enter-next kf-stage-lyric-next opacity-85'
              : item.role === 'prev'
                ? 'kf-stage-lyric-next opacity-55'
                : item.role === 'extra-0'
                  ? 'kf-stage-lyric-next opacity-65'
                  : 'kf-stage-lyric-next opacity-45';

          return (
            <button
              key={`${docId ?? 'none'}-line-${item.lineIndex}`}
              ref={(node) => {
                if (node) {
                  lineNodeRefs.current.set(item.lineIndex, node);
                } else {
                  lineNodeRefs.current.delete(item.lineIndex);
                }
              }}
              type="button"
              onClick={() => onLineSelect?.(item.line.timeMs)}
              aria-label={lineText}
              aria-current={isActive ? 'true' : undefined}
              data-line-role={item.role}
              className={[
                'kf-lyric-line pointer-events-auto max-w-[min(92vw,76rem)] 2xl:max-w-[min(86vw,92rem)] break-words kf-control',
                roleClass,
                item.alignClass,
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {isActive ? (
                hasTimedTokens ? (
                  <span className="kf-videoke-stroke">
                    {tokenGroups.map((group, groupIdx) => (
                      <Fragment key={`${item.lineIndex}-grp-${groupIdx}`}>
                        {groupIdx > 0 ? ' ' : null}
                        <span className="kf-word-group">
                          {group.map(({ word, spanIndex }) => (
                            <span
                              key={`${item.lineIndex}-${spanIndex}-${word.text}`}
                              ref={(node) => {
                                wordTokenRefs.current[spanIndex] = node;
                              }}
                              className="kf-word-token"
                            >
                              <span className="kf-word-base">{word.text}</span>
                              <span
                                ref={(node) => {
                                  wordFillRefs.current[spanIndex] = node;
                                }}
                                aria-hidden="true"
                                className="kf-word-fill"
                              >
                                {word.text}
                              </span>
                            </span>
                          ))}
                        </span>
                      </Fragment>
                    ))}
                  </span>
                ) : (
                  <span className="kf-videoke-stroke kf-lyric-line-active">{lineText}</span>
                )
              ) : (
                <span className="kf-videoke-stroke kf-lyric-sweep-base">{lineText}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
