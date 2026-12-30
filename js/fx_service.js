/**
 * Tactile feedback engine for Couponia:
 * - Zero-asset Web Audio API synthesizer (iOS Safari unlock friendly)
 * - Lightweight 60fps canvas confetti bursts
 * - Floating "+20 °P" score burst animations
 */

let audioCtx = null;
let soundEnabled = true;

let confettiRaf = null;
let confettiParticles = [];

export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
}

function getAudioContext() {
  if (!soundEnabled) return null;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(freq, startOffset, duration, type = 'sine', volume = 0.14, endFreq = null) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore audio errors silently
  }
}

export function playCoin() {
  playTone(880, 0, 0.12, 'triangle', 0.14);
  playTone(1318.5, 0.075, 0.22, 'sine', 0.16);
}

export function playFanfare() {
  playTone(523.25, 0, 0.16, 'triangle', 0.14);
  playTone(659.25, 0.09, 0.16, 'triangle', 0.14);
  playTone(783.99, 0.18, 0.2, 'triangle', 0.15);
  playTone(1046.5, 0.28, 0.38, 'sine', 0.17);
}

export function playCouponSnap() {
  playTone(320, 0, 0.09, 'sine', 0.14, 720);
  playTone(987.77, 0.06, 0.16, 'triangle', 0.1);
}

export function playStamp() {
  playTone(165, 0, 0.12, 'square', 0.08, 70);
  playTone(659.25, 0.08, 0.22, 'sine', 0.13);
}

export function playPending() {
  playTone(523.25, 0, 0.11, 'sine', 0.11);
  playTone(659.25, 0.11, 0.16, 'sine', 0.1);
}

export function playError() {
  playTone(240, 0, 0.1, 'sawtooth', 0.06, 190);
  playTone(190, 0.1, 0.14, 'sawtooth', 0.06, 150);
}

export function launchConfetti(intensity = 'normal') {
  const canvas = document.getElementById('confettiCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ['#ec4899', '#8b5cf6', '#f59e0b', '#10b981', '#0ea5e9', '#f43f5e', '#fde047'];
  const count = intensity === 'big' ? 95 : 52;
  const originX = w / 2;
  const originY = Math.min(h * 0.38, 280);

  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (intensity === 'big' ? 5.5 : 4.2) + Math.random() * (intensity === 'big' ? 8 : 6);
    confettiParticles.push({
      x: originX + (Math.random() - 0.5) * 90,
      y: originY + (Math.random() - 0.5) * 40,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (4.5 + Math.random() * 4),
      size: 6 + Math.random() * 7,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.25,
      gravity: 0.24 + Math.random() * 0.08,
      life: 1,
      decay: 0.011 + Math.random() * 0.008,
      shape: Math.random() > 0.35 ? 'rect' : 'circle'
    });
  }

  if (confettiRaf) return;

  const step = () => {
    ctx.clearRect(0, 0, w, h);
    for (let i = confettiParticles.length - 1; i >= 0; i -= 1) {
      const p = confettiParticles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.985;
      p.rotation += p.rotSpeed;
      p.life -= p.decay;

      if (p.life <= 0 || p.y > h + 40) {
        confettiParticles.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (confettiParticles.length > 0) {
      confettiRaf = requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, w, h);
      confettiRaf = null;
    }
  };

  confettiRaf = requestAnimationFrame(step);
}

export function showPointsBurst(text, originEl = null) {
  const el = document.createElement('div');
  el.className = 'points-burst';
  el.textContent = text;
  if (originEl && typeof originEl.getBoundingClientRect === 'function') {
    const rect = originEl.getBoundingClientRect();
    el.style.left = `${rect.left + rect.width / 2}px`;
    el.style.top = `${Math.max(70, rect.top + rect.height * 0.25)}px`;
  } else {
    el.style.left = '50%';
    el.style.top = '32%';
  }
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1150);
}
