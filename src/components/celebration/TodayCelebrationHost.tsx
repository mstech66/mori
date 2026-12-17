"use client";

import React, { useCallback, useEffect, useRef } from "react";
import { MORI_CELEBRATE_ALL_DONE_EVENT } from "@/lib/celebration";
import { playAllDoneCelebrationSound } from "@/lib/sounds";
import { triggerHaptic } from "@/lib/haptics";

const MORI_CONFETTI_COLORS = [
  "#fbe89d", // butter yellow
  "#cbe5fa", // sky blue
  "#c4f99b", // lime mint
  "#dec8fa", // soft lavender
  "#fcbdf0", // bubblegum pink
  "#ffd6ba", // warm apricot
  "#5c9e47", // mori emerald
];

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  color: string;
  rotation: number;
  vr: number;
  tilt: number;
  vt: number;
  opacity: number;
  shape: "rect" | "circle";
}

const TodayCelebrationHost: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<ConfettiParticle[]>([]);
  const animFrameRef = useRef<number | null>(null);

  const stopConfetti = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    particlesRef.current = [];
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const launchConfetti = useCallback(() => {
    if (
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isMobile = width < 640;
    const total = isMobile ? 64 : 100;
    const newParticles: ConfettiParticle[] = [];

    for (let i = 0; i < total; i++) {
      const fromLeft = i % 2 === 0;
      const originX = fromLeft ? width * 0.22 : width * 0.78;
      const originY = height * 0.72;
      const baseAngle = fromLeft ? -Math.PI * 0.34 : -Math.PI * 0.66;
      const angle = baseAngle + (Math.random() - 0.5) * 0.55;
      const speed = (isMobile ? 9.5 : 13) + Math.random() * 8.5;

      newParticles.push({
        x: originX + (Math.random() - 0.5) * 32,
        y: originY + (Math.random() - 0.5) * 20,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        width: 7 + Math.random() * 5,
        height: 4.5 + Math.random() * 4,
        color:
          MORI_CONFETTI_COLORS[
            Math.floor(Math.random() * MORI_CONFETTI_COLORS.length)
          ],
        rotation: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.22,
        tilt: Math.random() * Math.PI,
        vt: 0.08 + Math.random() * 0.12,
        opacity: 1,
        shape: Math.random() > 0.25 ? "rect" : "circle",
      });
    }

    particlesRef.current = newParticles;

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const step = () => {
      const currWidth = window.innerWidth;
      const currHeight = window.innerHeight;
      ctx.clearRect(0, 0, currWidth, currHeight);

      const alive: ConfettiParticle[] = [];
      for (const p of particlesRef.current) {
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.34;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vr;
        p.tilt += p.vt;

        if (p.y > currHeight * 0.78) {
          p.opacity -= 0.028;
        }

        if (p.opacity > 0.02 && p.y < currHeight + 40) {
          alive.push(p);
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.opacity);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.scale(1, Math.cos(p.tilt));
          ctx.fillStyle = p.color;
          if (p.shape === "circle") {
            ctx.beginPath();
            ctx.arc(0, 0, p.width * 0.42, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.roundRect(-p.width / 2, -p.height / 2, p.width, p.height, 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      particlesRef.current = alive;
      if (alive.length > 0) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        animFrameRef.current = null;
        ctx.clearRect(0, 0, currWidth, currHeight);
      }
    };

    animFrameRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    const handleCelebrate = () => {
      triggerHaptic("success");
      playAllDoneCelebrationSound();
      launchConfetti();
    };

    window.addEventListener(MORI_CELEBRATE_ALL_DONE_EVENT, handleCelebrate);
    return () => {
      window.removeEventListener(MORI_CELEBRATE_ALL_DONE_EVENT, handleCelebrate);
      stopConfetti();
    };
  }, [launchConfetti, stopConfetti]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[1600]"
    />
  );
};

export default TodayCelebrationHost;
