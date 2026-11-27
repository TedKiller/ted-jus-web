import React, { useEffect, useRef } from 'react';
import type { OrbState } from '../types/legal';

interface Particle {
  theta: number;
  phi: number;
  seed: number;
  isCyan: boolean;
  size: number;
}

interface ParticleOrbProps {
  state: OrbState;
  audioEnergy: number;
  statusLabel: string;
}

export const ParticleOrb: React.FC<ParticleOrbProps> = ({ state, audioEnergy, statusLabel }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const energyRef = useRef(audioEnergy);

  stateRef.current = state;
  energyRef.current = audioEnergy;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const count = 900;
    const particles: Particle[] = [];
    for (let i = 0; i < count; i++) {
      // Fibonacci sphere distribution for smooth organic volume
      const y = 1 - (i / (count - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const goldenAngle = Math.PI * (3 - Math.sqrt(5)) * i;
      const theta = goldenAngle;
      const phi = Math.acos(Math.max(-1, Math.min(1, y)));
      particles.push({
        theta,
        phi,
        seed: (i * 0.6180339) % 1,
        isCyan: i % 5 === 0,
        size: 1.1 + (i % 3) * 0.45 + radiusAtY * 0.25,
      });
    }

    let animId = 0;
    let time = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || 300;
      const height = canvas.clientHeight || 220;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const curState = stateRef.current;
      const curEnergy = energyRef.current;
      const speedMult =
        curState === 'THINKING' || curState === 'EXECUTING'
          ? 2.4
          : curState === 'SPEAKING' || curState === 'LISTENING'
          ? 1.7 + curEnergy * 1.4
          : 0.65;

      time += 0.018 * speedMult;

      ctx.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2 - 4;
      const baseRadius = Math.min(width, height) * 0.31;

      // Ambient radial aura
      const auraGrad = ctx.createRadialGradient(cx, cy, baseRadius * 0.15, cx, cy, baseRadius * 1.65);
      if (curState === 'LISTENING') {
        auraGrad.addColorStop(0, 'rgba(0, 229, 255, 0.24)');
        auraGrad.addColorStop(0.55, 'rgba(212, 255, 0, 0.07)');
        auraGrad.addColorStop(1, 'rgba(10, 11, 13, 0)');
      } else if (curState === 'EXECUTING' || curState === 'THINKING') {
        auraGrad.addColorStop(0, 'rgba(212, 255, 0, 0.18)');
        auraGrad.addColorStop(0.5, 'rgba(0, 229, 255, 0.12)');
        auraGrad.addColorStop(1, 'rgba(10, 11, 13, 0)');
      } else {
        auraGrad.addColorStop(0, 'rgba(245, 166, 35, 0.26)');
        auraGrad.addColorStop(0.55, 'rgba(0, 229, 255, 0.06)');
        auraGrad.addColorStop(1, 'rgba(10, 11, 13, 0)');
      }
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.7, 0, Math.PI * 2);
      ctx.fill();

      // Orbital luminous rings (matching Reference 1)
      ctx.save();
      ctx.translate(cx, cy);
      for (let r = 0; r < 2; r++) {
        ctx.save();
        ctx.rotate(time * (r === 0 ? 0.35 : -0.28) + r * 1.1);
        ctx.scale(1, r === 0 ? 0.42 : 0.36);
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * (1.28 + r * 0.16 + curEnergy * 0.12), 0, Math.PI * 2);
        ctx.strokeStyle = r === 0 ? 'rgba(0, 229, 255, 0.32)' : 'rgba(245, 166, 35, 0.28)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Orbiting satellite spark
        const sx = Math.cos(time * 1.6 + r * 2) * baseRadius * (1.28 + r * 0.16);
        const sy = Math.sin(time * 1.6 + r * 2) * baseRadius * (1.28 + r * 0.16);
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = r === 0 ? '#00E5FF' : '#D4FF00';
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Project 3D harmonic displaced particles
      const rotY = time * 0.55;
      const rotX = Math.sin(time * 0.3) * 0.28;
      const amp =
        curState === 'IDLE'
          ? 0.075
          : curState === 'THINKING' || curState === 'EXECUTING'
          ? 0.17
          : 0.12 + curEnergy * 0.28;

      const projected: Array<{ x: number; y: number; z: number; alpha: number; color: string; size: number }> = [];

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const wave =
          Math.sin(p.phi * 4 + time * 2.1) *
          Math.cos(p.theta * 3 - time * 1.6) *
          amp;
        const r = baseRadius * (1 + wave);

        let x = r * Math.sin(p.phi) * Math.cos(p.theta);
        let y = r * Math.cos(p.phi);
        let z = r * Math.sin(p.phi) * Math.sin(p.theta);

        // Rotate Y
        const x1 = x * Math.cos(rotY) - z * Math.sin(rotY);
        const z1 = x * Math.sin(rotY) + z * Math.cos(rotY);
        // Rotate X
        const y2 = y * Math.cos(rotX) - z1 * Math.sin(rotX);
        const z2 = y * Math.sin(rotX) + z1 * Math.cos(rotX);

        const perspective = 260 / (260 - z2);
        const sx = cx + x1 * perspective;
        const sy = cy + y2 * perspective;
        const depthNorm = (z2 + baseRadius) / (2 * baseRadius);
        const alpha = Math.max(0.16, Math.min(0.98, 0.22 + depthNorm * 0.78));

        let color = '#F5A623';
        if (curState === 'LISTENING') {
          color = p.isCyan ? '#D4FF00' : '#00E5FF';
        } else if (curState === 'EXECUTING') {
          color = p.isCyan ? '#00E5FF' : '#D4FF00';
        } else {
          color = p.isCyan ? '#00E5FF' : p.seed > 0.5 ? '#FFD166' : '#F59E0B';
        }

        projected.push({ x: sx, y: sy, z: z2, alpha, color, size: p.size * perspective * 0.78 });
      }

      projected.sort((a, b) => a.z - b.z);
      for (const pt of projected) {
        ctx.globalAlpha = pt.alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, []);

  const badgeColor =
    state === 'LISTENING'
      ? 'text-[#00E5FF] border-[#00E5FF]/40 bg-[#00E5FF]/10'
      : state === 'EXECUTING' || state === 'THINKING'
      ? 'text-[#D4FF00] border-[#D4FF00]/40 bg-[#D4FF00]/10'
      : state === 'SPEAKING'
      ? 'text-[#F5A623] border-[#F5A623]/40 bg-[#F5A623]/10'
      : 'text-[#8B949E] border-[#22262E] bg-[#121418]';

  return (
    <div className="relative flex flex-col items-center justify-center bg-[#0A0B0D] border-b border-[#22262E] px-3 pt-2 pb-3 select-none">
      <div className="w-full flex items-center justify-between text-[10px] tracking-[0.18em] uppercase text-[#8B949E] mb-1">
        <span className="font-mono-tabular">ORBE JURÍDICO</span>
        <span className={`px-2 py-0.5 rounded-full border font-mono-tabular ${badgeColor}`}>{statusLabel}</span>
      </div>
      <canvas ref={canvasRef} className="w-full h-[184px]" />
    </div>
  );
};
