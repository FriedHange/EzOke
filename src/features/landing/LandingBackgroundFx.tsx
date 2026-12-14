import { useEffect, useRef } from 'react';

type CursorMode = 'constellation' | 'ripples' | 'aura' | 'off';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  color: string;
}

interface TrailDot {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

export function LandingBackgroundFx() {
  const cursorMode = 'ripples' as CursorMode;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spotlightRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<CursorMode>(cursorMode);

  useEffect(() => {
    modeRef.current = cursorMode;
  }, [cursorMode]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const canvas = canvasRef.current;
    const spotlight = spotlightRef.current;
    if (!canvas || !spotlight) {
      return;
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      return;
    }

    const finePointerMQ = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1024px)');
    const reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');

    let width = 0;
    let height = 0;
    let rafId = 0;
    let lastFrameMs = 0;
    const mouse = { x: 0, y: 0, active: false };
    const particles: Particle[] = [];
    const ripples: Ripple[] = [];
    const trail: TrailDot[] = [];

    const auraSprite = document.createElement('canvas');
    auraSprite.width = 64;
    auraSprite.height = 64;
    const auraCtx = auraSprite.getContext('2d');
    if (auraCtx) {
      const grad = auraCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(251, 191, 36, 0.28)');
      grad.addColorStop(0.55, 'rgba(244, 114, 182, 0.1)');
      grad.addColorStop(1, 'rgba(244, 114, 182, 0)');
      auraCtx.fillStyle = grad;
      auraCtx.fillRect(0, 0, 64, 64);
    }

    const isAllowed = () => finePointerMQ.matches && !reducedMotionMQ.matches;

    const initParticles = () => {
      particles.length = 0;
      const count = Math.min(38, Math.max(18, Math.floor((width * height) / 48000)));
      const palette = ['#fbbf24', '#f59e0b', '#f472b6', '#38bdf8', '#10b981'];
      for (let i = 0; i < count; i += 1) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.85,
          vy: (Math.random() - 0.5) * 0.85,
          r: Math.random() * 1.6 + 1.1,
          color: palette[i % palette.length]!,
        });
      }
    };

    const resize = () => {
      if (!isAllowed()) {
        if (width !== 0) {
          width = 0;
          height = 0;
          canvas.width = 0;
          canvas.height = 0;
        }
        return;
      }
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!mouse.active) {
        mouse.x = width * 0.5;
        mouse.y = height * 0.35;
      }
      initParticles();
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const clearStage = () => {
      if (width > 0 && height > 0) {
        ctx.clearRect(0, 0, width, height);
      }
      spotlight.style.opacity = '0';
    };

    const tick = (now: number) => {
      rafId = 0;
      const activeMode = modeRef.current;
      if (!isAllowed() || activeMode === 'off' || document.hidden) {
        return;
      }

      if (now - lastFrameMs >= 33) {
        lastFrameMs = now;
        ctx.clearRect(0, 0, width, height);

        if (mouse.active) {
          spotlight.style.transform = `translate3d(${mouse.x - 240}px, ${mouse.y - 240}px, 0)`;
          spotlight.style.opacity = '1';
        }

        if (activeMode === 'constellation' || activeMode === 'ripples') {
          const mouseDistSq = 180 * 180;
          const pairDistSq = 115 * 115;
          const mouseSegments: number[] = [];
          const nearSegments: number[] = [];

          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i]!;
            p.x += p.vx;
            p.y += p.vy;

            if (p.x < 0) {
              p.x = 0;
              p.vx *= -1;
            } else if (p.x > width) {
              p.x = width;
              p.vx *= -1;
            }
            if (p.y < 0) {
              p.y = 0;
              p.vy *= -1;
            } else if (p.y > height) {
              p.y = height;
              p.vy *= -1;
            }

            if (mouse.active) {
              const dx = mouse.x - p.x;
              const dy = mouse.y - p.y;
              const distSq = dx * dx + dy * dy;
              if (distSq < mouseDistSq && distSq > 4) {
                const dist = Math.sqrt(distSq);
                const force = (180 - dist) / 180;
                const push = activeMode === 'constellation' ? 0.95 : -1.25;
                p.x += (dx / dist) * force * push;
                p.y += (dy / dist) * force * push;
                mouseSegments.push(p.x, p.y, mouse.x, mouse.y);
              }
            }

            if (activeMode === 'constellation') {
              for (let j = i + 1; j < particles.length; j += 1) {
                const q = particles[j]!;
                const dx = p.x - q.x;
                const dy = p.y - q.y;
                if (dx * dx + dy * dy < pairDistSq) {
                  nearSegments.push(p.x, p.y, q.x, q.y);
                }
              }
            }

            ctx.fillStyle = p.color;
            ctx.globalAlpha = 0.62;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
          }

          if (nearSegments.length > 0) {
            ctx.globalAlpha = 0.14;
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            for (let i = 0; i < nearSegments.length; i += 4) {
              ctx.moveTo(nearSegments[i]!, nearSegments[i + 1]!);
              ctx.lineTo(nearSegments[i + 2]!, nearSegments[i + 3]!);
            }
            ctx.stroke();
          }

          if (mouseSegments.length > 0) {
            ctx.globalAlpha = 0.24;
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let i = 0; i < mouseSegments.length; i += 4) {
              ctx.moveTo(mouseSegments[i]!, mouseSegments[i + 1]!);
              ctx.lineTo(mouseSegments[i + 2]!, mouseSegments[i + 3]!);
            }
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }

        for (let i = trail.length - 1; i >= 0; i -= 1) {
          const t = trail[i]!;
          t.alpha -= 0.036;
          t.r += activeMode === 'aura' ? 2.2 : 1.4;
          if (t.alpha <= 0) {
            trail.splice(i, 1);
            continue;
          }
          if (activeMode === 'aura') {
            ctx.globalAlpha = t.alpha;
            const size = t.r * 2;
            ctx.drawImage(auraSprite, t.x - t.r, t.y - t.r, size, size);
          } else {
            ctx.globalAlpha = t.alpha * 0.4;
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        for (let i = ripples.length - 1; i >= 0; i -= 1) {
          const rp = ripples[i]!;
          rp.r += 7.5;
          rp.alpha *= 0.91;
          if (rp.r >= rp.maxR || rp.alpha <= 0.03) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = rp.alpha;
          ctx.strokeStyle = rp.color;
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId || !isAllowed() || modeRef.current === 'off' || document.hidden) {
        return;
      }
      lastFrameMs = 0;
      rafId = requestAnimationFrame(tick);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isAllowed() || e.pointerType !== 'mouse') return;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
      const activeMode = modeRef.current;
      if (activeMode === 'aura' || activeMode === 'ripples') {
        trail.push({
          x: e.clientX,
          y: e.clientY,
          r: activeMode === 'aura' ? 24 : 9,
          alpha: 0.65,
        });
        if (trail.length > 22) trail.shift();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!isAllowed() || e.pointerType !== 'mouse' || modeRef.current === 'off') return;
      ripples.push({
        x: e.clientX,
        y: e.clientY,
        r: 8,
        maxR: modeRef.current === 'ripples' ? 190 : 130,
        alpha: 0.72,
        color: '#fbbf24',
      });
    };

    const handleVisibilityOrMedia = () => {
      resize();
      if (isAllowed() && modeRef.current !== 'off' && !document.hidden) {
        startLoop();
      } else {
        stopLoop();
        clearStage();
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('resize', handleVisibilityOrMedia, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityOrMedia);
    finePointerMQ.addEventListener('change', handleVisibilityOrMedia);
    reducedMotionMQ.addEventListener('change', handleVisibilityOrMedia);

    resize();
    if (cursorMode === 'off') {
      stopLoop();
      clearStage();
    } else {
      startLoop();
    }

    return () => {
      stopLoop();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleVisibilityOrMedia);
      document.removeEventListener('visibilitychange', handleVisibilityOrMedia);
      finePointerMQ.removeEventListener('change', handleVisibilityOrMedia);
      reducedMotionMQ.removeEventListener('change', handleVisibilityOrMedia);
    };
  }, [cursorMode]);

  return (
    <>
      <div className="kf-lp-ambient" aria-hidden="true" />
      <canvas ref={canvasRef} id="kf-lp-bg-canvas" className="kf-lp-canvas" aria-hidden="true" />
      <div ref={spotlightRef} id="kf-lp-spotlight" className="kf-lp-spotlight" aria-hidden="true" />

      {/* <div className="kf-lp-fx-dock" role="region" aria-label="Cursor background effect">
        <span className="inline-flex items-center gap-1.5 pl-2 pr-1 font-mono text-[11px] text-muted">
          <MousePointer2 className="h-3.5 w-3.5 text-accent-hover" aria-hidden="true" />
          FX:
        </span>
        {FX_MODES.map((item) => {
          const active = cursorMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setCursorMode(item.id)}
              aria-pressed={active}
              className={
                active
                  ? 'min-h-9 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-accent text-accent-ink kf-control'
                  : 'min-h-9 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-muted kf-control kf-hover-surface'
              }
            >
              {item.label}
            </button>
          );
        })}
      </div> */}
    </>
  );
}
