'use strict';

// Paint the back half first, then the opaque crescent, then the near half.
// The head, halo and each piece of the tail belong to their own depth plane.
function createMoonweaveOrbit(canvas, { loop = false, light = false } = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.hidden = true;
    return null;
  }
  const pi = Math.PI;
  const turn = 2 * pi;
  const moon = new Path2D('M-9 -34 C-48 -23 -42 28 -10 35 C9 40 27 30 34 14 C5 24 -20 -3 -9 -34Z');
  const spark = new Path2D('M0 -1 Q.09 -.1 .82 0 Q.09 .1 0 1 Q-.09 .1 -.82 0 Q-.09 -.1 0 -1Z');
  ctx.setTransform(2, 0, 0, 2, 320, 160);
  ctx.lineCap = 'round';
  const pearl = ctx.createLinearGradient(-30, -31, 24, 39);
  pearl.addColorStop(0, light ? '#ab89ff' : '#fff');
  pearl.addColorStop(.46, light ? '#8252d8' : '#dfceff');
  pearl.addColorStop(1, light ? '#532b96' : '#b598ff');

  function glow(radius, color) {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, color.slice(0, 7) + '00');
    return gradient;
  }
  const moonGlow = glow(77, light ? '#9367f531' : '#b28bff55');
  const starGlow = glow(13, light ? '#b6a1ffba' : '#a4daffdc');
  const starlight = light ? '#7142be' : '#fff';
  const finishGlow = glow(79, '#e0caffcd');
  const dust = Array.from({ length: 32 }, (_, i) => {
    const a = i * 2.4, r = .55 + .45 * Math.abs(Math.sin(i * 7.3));
    return [137 * r * Math.cos(a), 69 * r * Math.sin(a)];
  });

  function star(x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.fillStyle = color;
    ctx.fill(spark);
    ctx.restore();
  }

  return function draw(t, fraction, burst) {
    const head = fraction * turn;
    const tilt = -.38;
    const pulse = Math.sin(pi * burst);
    ctx.clearRect(-160, -80, 320, 160);
    ctx.fillStyle = moonGlow;
    ctx.fillRect(-78, -78, 156, 156);
    if (pulse > 0) {
      ctx.globalAlpha = pulse;
      ctx.fillStyle = finishGlow;
      ctx.fillRect(-80, -80, 160, 160);
    }
    dust.forEach(([x, y], i) => {
      const brightness = .52 + .32 * Math.sin(t * 1.6 + i);
      ctx.globalAlpha = brightness;
      if (i % 6 === 0) star(x, y, 2 + 2 * brightness, light ? '#926acc' : '#decfff');
      else {
        ctx.fillStyle = starlight;
        ctx.beginPath();
        ctx.arc(x, y, .8, 0, turn);
        ctx.fill();
      }
    });
    ctx.globalAlpha = 1;
    function half(front) {
      const start = front ? 0 : pi, end = start + pi;
      ctx.save();
      ctx.rotate(tilt);
      function ring(to, width, color) {
        if (to <= start) return;
        ctx.beginPath();
        ctx.ellipse(0, 0, 100, 19, 0, start, Math.min(end, to));
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      ring(end, loop ? 1.35 : 1, light ? '#7247b679' : loop ? '#d5caff88' : '#d5caff44');
      if (!loop) ring(head, 1.45 + pulse, '#c5aeffcc');
      // Split the tail at the two ends of the ellipse, even when it spans both halves.
      for (let i = 27; i >= 0; i--) {
        let a = head - (i + .5) * .035;
        if (a < 0 && loop) a += turn;
        if (a < 0) continue;
        if ((a < pi) !== front) continue;
        const strength = 1 - i / 28;
        ctx.globalAlpha = strength * strength;
        ctx.lineWidth = 2.3 * strength;
        ctx.strokeStyle = light ? '#8350d9' : '#c0e5ff';
        ctx.beginPath();
        ctx.ellipse(0, 0, 100, 19, 0, a - .018, a + .018);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if ((head < pi) === front) {
        ctx.translate(100 * Math.cos(head), 19 * Math.sin(head));
        ctx.rotate(-tilt);
        ctx.scale(1 + pulse * .85, 1 + pulse * .85);
        ctx.fillStyle = starGlow;
        ctx.fillRect(-13, -13, 26, 26);
        star(0, 0, 8 + Math.sin(3 * t), starlight);
        ctx.fillStyle = starlight;
        ctx.beginPath();
        ctx.arc(0, 0, 1.8, 0, turn);
        ctx.fill();
      }
      ctx.restore();
    }

    half(false);
    ctx.save();
    ctx.translate(0, 1.7 * Math.sin(t * 1.6));
    ctx.scale(1 + .08 * pulse, 1 + .08 * pulse);
    ctx.fillStyle = pearl;
    ctx.shadowColor = '#bb9cff88';
    ctx.shadowBlur = 18 + 24 * pulse;
    ctx.fill(moon);
    ctx.shadowBlur = 0;
    if (pulse > 0) {
      ctx.fillStyle = starlight;
      ctx.globalAlpha = pulse * .8;
      ctx.fill(moon);
      ctx.globalAlpha = 1;
    }
    star(14, -16, 12 + 1.8 * Math.sin(2.4 * t), starlight);
    star(30, -31, 4.4, '#bc9dff');
    ctx.restore();
    half(true);
    if (pulse > 0) {
      const radius = 40 + 68 * burst;
      ctx.globalAlpha = pulse;
      for (let i = 0; i < 14; i++) {
        const a = turn * i / 14;
        star(radius * Math.cos(a), radius * .66 * Math.sin(a), 4 * pulse, '#eee7ff');
      }
      ctx.globalAlpha = 1;
    }
  };
}

// Decorative only. Keep the same phase when the intro leaves the viewport.
(() => {
  const canvas = document.querySelector('.orbit-art canvas');
  if (!canvas) return;

  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false;
  let frame, lastTime;
  let elapsed = 0;
  let draw;

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (now - lastTime < 1000 / 30 - 1) return;
    elapsed += (now - lastTime) / 1000;
    lastTime = now;
    draw(elapsed, (.1 + elapsed / 5.6) % 1, 0);
  }

  function update() {
    cancelAnimationFrame(frame);
    if (!visible || document.hidden || root.dataset.view === 'game') return;
    if (!draw) draw = createMoonweaveOrbit(canvas, { loop: true, light: root.dataset.theme === 'light' });
    if (!draw) return;
    if (motion.matches) {
      draw(0, .1, 0);
      return;
    }
    lastTime = performance.now();
    draw(elapsed, (.1 + elapsed / 5.6) % 1, 0);
    frame = requestAnimationFrame(tick);
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(canvas);
  new MutationObserver(() => {
    draw = null;
    update();
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  motion.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  document.addEventListener('moonweave:viewchange', update);
})();
