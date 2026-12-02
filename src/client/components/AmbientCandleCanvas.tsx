/**
 * src/client/components/AmbientCandleCanvas.tsx
 * Living Atmosphere Layer — 60fps HTML5 <canvas> rendering 32 drifting warm
 * candle embers + smooth mouse-following radial candlelight glow.
 *
 * Guarantees:
 *  - Strictly non-interactive (`fixed inset-0 pointer-events-none z-[1]`).
 *  - Smooth RGB mood interpolation ('neutral' brass/amber, 'cursed' crimson,
 *    'verified' phosphor emerald).
 *  - Automatically pauses when `document.hidden === true`.
 *  - Renders a static subtle ambient vignette only when
 *    `prefers-reduced-motion: reduce` is active.
 */

import { useEffect, useRef } from 'react';

export type AmbientMood = 'neutral' | 'cursed' | 'verified';

interface AmbientCandleCanvasProps {
  mood: AmbientMood;
}

interface EmberParticle {
  x: number;
  y: number;
  vy: number;
  radius: number;
  alpha: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  warmVariant: number;
}

const MOOD_PALETTES: Record<
  AmbientMood,
  { primary: [number, number, number]; secondary: [number, number, number]; glow: [number, number, number] }
> = {
  neutral: {
    primary: [200, 162, 83],   // #c8a253 tarnished brass
    secondary: [245, 158, 11], // #f59e0b candle amber
    glow: [200, 162, 83],
  },
  cursed: {
    primary: [225, 29, 72],    // #e11d48 wax-seal crimson
    secondary: [251, 113, 133],
    glow: [225, 29, 72],
  },
  verified: {
    primary: [52, 211, 153],   // #34d399 spectral phosphor emerald
    secondary: [200, 162, 83],
    glow: [52, 211, 153],
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function AmbientCandleCanvas({ mood }: AmbientCandleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moodRef = useRef<AmbientMood>(mood);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId: number | null = null;

    // Mouse target & lerped candlelight coordinates
    const pointer = {
      tx: width * 0.5,
      ty: height * 0.42,
      x: width * 0.5,
      y: height * 0.42,
    };

    // Current interpolated RGB color state
    const currentColors = {
      primary: [...MOOD_PALETTES[moodRef.current].primary] as [number, number, number],
      secondary: [...MOOD_PALETTES[moodRef.current].secondary] as [number, number, number],
      glow: [...MOOD_PALETTES[moodRef.current].glow] as [number, number, number],
    };

    const EMBER_COUNT = 32;
    const embers: EmberParticle[] = Array.from({ length: EMBER_COUNT }, (_, i) => ({
      x: ((i * 97) % 100) * 0.01 * width,
      y: ((i * 53) % 100) * 0.01 * height,
      vy: 0.22 + (i % 7) * 0.065,
      radius: 1.0 + (i % 4) * 0.55,
      alpha: 0.16 + (i % 5) * 0.065,
      swayAmp: 0.18 + (i % 4) * 0.1,
      swayFreq: 0.008 + (i % 5) * 0.0025,
      phase: i * 1.13,
      warmVariant: i % 2 === 0 ? 0 : 1,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reducedMotion) drawStaticVignette();
    };

    const drawStaticVignette = () => {
      ctx.clearRect(0, 0, width, height);
      const target = MOOD_PALETTES[moodRef.current].glow;
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.35,
        20,
        width * 0.5,
        height * 0.35,
        Math.max(width, height) * 0.65,
      );
      grad.addColorStop(0, `rgba(${target[0]}, ${target[1]}, ${target[2]}, 0.06)`);
      grad.addColorStop(1, 'rgba(11, 10, 14, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    };

    let tick = 0;
    const render = () => {
      if (document.hidden || reducedMotion) {
        rafId = null;
        return;
      }

      tick += 1;
      ctx.clearRect(0, 0, width, height);

      // Smoothly interpolate palette toward target mood
      const targetPalette = MOOD_PALETTES[moodRef.current];
      for (let c = 0; c < 3; c++) {
        currentColors.primary[c] = lerp(currentColors.primary[c]!, targetPalette.primary[c]!, 0.04);
        currentColors.secondary[c] = lerp(
          currentColors.secondary[c]!,
          targetPalette.secondary[c]!,
          0.04,
        );
        currentColors.glow[c] = lerp(currentColors.glow[c]!, targetPalette.glow[c]!, 0.04);
      }

      // Smoothly lerp candlelight toward pointer
      pointer.x = lerp(pointer.x, pointer.tx, 0.075);
      pointer.y = lerp(pointer.y, pointer.ty, 0.075);

      const gr = Math.round(currentColors.glow[0]);
      const gg = Math.round(currentColors.glow[1]);
      const gb = Math.round(currentColors.glow[2]);

      // Mouse-following warm radial candlelight glow
      const candleRadius = Math.min(420, Math.max(260, width * 0.28));
      const candleGrad = ctx.createRadialGradient(
        pointer.x,
        pointer.y,
        8,
        pointer.x,
        pointer.y,
        candleRadius,
      );
      candleGrad.addColorStop(0, `rgba(${gr}, ${gg}, ${gb}, 0.085)`);
      candleGrad.addColorStop(0.5, `rgba(${gr}, ${gg}, ${gb}, 0.03)`);
      candleGrad.addColorStop(1, 'rgba(11, 10, 14, 0)');
      ctx.fillStyle = candleGrad;
      ctx.fillRect(0, 0, width, height);

      // Rising floating candle embers
      const pr = Math.round(currentColors.primary[0]);
      const pg = Math.round(currentColors.primary[1]);
      const pb = Math.round(currentColors.primary[2]);
      const sr = Math.round(currentColors.secondary[0]);
      const sg = Math.round(currentColors.secondary[1]);
      const sb = Math.round(currentColors.secondary[2]);

      for (let i = 0; i < embers.length; i++) {
        const e = embers[i]!;
        e.y -= e.vy;
        e.x += Math.sin(tick * e.swayFreq + e.phase) * e.swayAmp;

        if (e.y < -12) {
          e.y = height + 10;
          e.x = ((e.x + width * 0.37) % width + width) % width;
        }
        if (e.x < -10) e.x = width + 8;
        if (e.x > width + 10) e.x = -8;

        const flicker = 0.72 + 0.28 * Math.sin(tick * 0.045 + e.phase);
        const alpha = e.alpha * flicker;
        const [r, g, b] = e.warmVariant === 0 ? [pr, pg, pb] : [sr, sg, sb];

        // Soft outer ember halo
        ctx.beginPath();
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.32})`;
        ctx.arc(e.x, e.y, e.radius * 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Crisp glowing ember core
        ctx.beginPath();
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    const startLoopIfEligible = () => {
      if (reducedMotion) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        drawStaticVignette();
        return;
      }
      if (!document.hidden && rafId === null) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      pointer.tx = ev.clientX;
      pointer.ty = ev.clientY;
    };

    const onVisibilityChange = () => {
      if (document.hidden && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      } else {
        startLoopIfEligible();
      }
    };

    const onMotionPrefChange = (ev: MediaQueryListEvent) => {
      reducedMotion = ev.matches;
      startLoopIfEligible();
    };

    resize();
    startLoopIfEligible();

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    motionQuery.addEventListener('change', onMotionPrefChange);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      motionQuery.removeEventListener('change', onMotionPrefChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[1]"
    />
  );
}
