import React, { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: [number, number, number];
  alpha: number;
}

const PALETTE: Array<{ rgb: [number, number, number]; weight: number }> = [
  { rgb: [56, 189, 248], weight: 0.45 }, // Soft cyan
  { rgb: [96, 165, 250], weight: 0.35 }, // Solar blue
  { rgb: [251, 191, 36], weight: 0.2 },  // Warm solar gold
];

function pickColor(): [number, number, number] {
  const r = Math.random();
  let acc = 0;
  for (const item of PALETTE) {
    acc += item.weight;
    if (r <= acc) return item.rgb;
  }
  return PALETTE[0].rgb;
}

export const ParticleBackground: React.FC<{ paused?: boolean }> = ({ paused = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    let particles: Particle[] = [];
    let rafId = 0;
    let lastDrawTime = 0;

    const buildParticles = () => {
      const targetCount = width < 640 ? 12 : 18;
      particles = Array.from({ length: targetCount }, () => {
        const speed = 0.2 + Math.random() * 0.28;
        const angle = Math.random() * Math.PI * 2;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: 1.5 + Math.random() * 1.6,
          color: pickColor(),
          alpha: 0.35 + Math.random() * 0.35,
        };
      });
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildParticles();
    };

    const drawFrame = (animate: boolean) => {
      ctx.clearRect(0, 0, width, height);
      const connectDist = width < 640 ? 90 : 130;
      const connectDistSq = connectDist * connectDist;

      if (animate) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x += p.vx;
          p.y += p.vy;

          if (p.x < -12) p.x = width + 12;
          else if (p.x > width + 12) p.x = -12;
          if (p.y < -12) p.y = height + 12;
          else if (p.y > height + 12) p.y = -12;
        }
      }

      // Soft connecting lines
      ctx.lineWidth = 0.75;
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < connectDistSq) {
            const ratio = 1 - distSq / connectDistSq;
            const isWarm = a.color[0] === 251 || b.color[0] === 251;
            const lineAlpha = ratio * (isWarm ? 0.14 : 0.15);
            ctx.strokeStyle = isWarm
              ? `rgba(251, 191, 36, ${lineAlpha.toFixed(3)})`
              : `rgba(125, 211, 252, ${lineAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Single-pass crisp glowing particles (smooth & lightweight)
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const [r, g, b] = p.color;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${p.alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      if (!document.hidden && !pausedRef.current && now - lastDrawTime >= 45) {
        lastDrawTime = now;
        drawFrame(true);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    resize();
    drawFrame(false);

    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    const handleVisibilityChange = () => {
      if (!document.hidden && !prefersReducedMotion && !rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
};
