import React, { useEffect, useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';

export default function LiveAmbientBackdrop({
  image = '/images/indian-farmer-grains-bg.jpg',
  variant = 'horizon',
  tone = 'warm',
}) {
  const canvasRef = useRef(null);
  const isFull = variant === 'full';

  // Smooth mouse-tracking parallax (±14px)
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 45, damping: 20, mass: 0.8 });
  const springY = useSpring(rawY, { stiffness: 45, damping: 20, mass: 0.8 });

  useEffect(() => {
    const handleMouseMove = (e) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      rawX.set(-nx * 14);
      rawY.set(-ny * 14);
    };
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [rawX, rawY]);

  // Lightweight 12-particle canvas loop that pauses when tab is inactive
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animId = null;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const isCool = tone === 'cool';
    const PARTICLE_COUNT = 12;

    const particles = Array.from({ length: PARTICLE_COUNT }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      radius: isCool ? 1.5 + Math.random() * 2 : 1.2 + Math.random() * 1.8,
      speedY: -(0.18 + Math.random() * 0.32),
      speedX: (Math.random() - 0.5) * 0.22,
      alpha: 0.16 + Math.random() * 0.28,
      hue: isCool
        ? (Math.random() > 0.5 ? '167, 243, 208' : '186, 230, 253')
        : (Math.random() > 0.45 ? '251, 191, 36' : '52, 211, 153'),
    }));

    const render = () => {
      if (document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.speedX;
        p.y += p.speedY;

        if (p.y < -10) {
          p.y = canvas.height + 10;
          p.x = Math.random() * canvas.width;
        }
        if (p.x < -10) p.x = canvas.width + 10;
        if (p.x > canvas.width + 10) p.x = -10;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.hue}, ${p.alpha})`;
        ctx.fill();
      }
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      if (animId) cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [tone, isFull]);

  const versionedImage = image.includes('?') ? image : `${image}?v=5`;

  if (!isFull) {
    return (
      <div className="fixed top-0 left-0 right-0 h-[380px] z-0 pointer-events-none overflow-hidden bg-[#090F0D]">
        {/* Layer 1: Top Horizon Documentary Photo with Ken Burns + Mouse Parallax */}
        <motion.div
          style={{ x: springX, y: springY }}
          className="absolute -inset-5 will-change-transform"
        >
          <img
            src={versionedImage}
            alt=""
            aria-hidden="true"
            loading="eager"
            style={{ filter: 'contrast(1.05) saturate(0.85) brightness(0.82)' }}
            className="w-full h-full object-cover object-center animate-kenburns opacity-80"
          />
        </motion.div>

        {/* Layer 2: Lightweight Ambient Particles (<= 15) */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          aria-hidden="true"
        />

        {/* Layer 3: Multi-stop fade into solid #090F0D */}
        <div
          className="absolute inset-0 bg-gradient-to-b from-[#090F0D]/65 via-[#090F0D]/75 to-[#090F0D]"
          aria-hidden="true"
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#090F0D]">
      {/* Layer 1: Full-Viewport Documentary Photo with Ken Burns + Mouse Parallax */}
      <motion.div
        style={{ x: springX, y: springY }}
        className="absolute -inset-5 will-change-transform"
      >
        <img
          src={versionedImage}
          alt=""
          aria-hidden="true"
          loading="eager"
          style={{ filter: 'contrast(1.05) saturate(0.85) brightness(0.84)' }}
          className="w-full h-full object-cover object-center animate-kenburns opacity-85"
        />
      </motion.div>

      {/* Layer 2: Lightweight Ambient Particles (<= 15) */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      />

      {/* Layer 3: Editorial Vignette */}
      <div
        className="absolute inset-0 bg-gradient-to-b from-[#040F0B]/76 via-[#061812]/58 to-[#030A08]/92"
        aria-hidden="true"
      />
    </div>
  );
}
