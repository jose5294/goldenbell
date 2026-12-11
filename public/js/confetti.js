// Lightweight festive confetti engine for Golden Bell celebration
(function attachConfetti(global) {
  let activeTimer = null;

  function launchConfetti(durationMs = 4500) {
    let canvas = document.getElementById('gb-confetti-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'gb-confetti-canvas';
      canvas.style.position = 'fixed';
      canvas.style.inset = '0';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.pointerEvents = 'none';
      canvas.style.zIndex = '9999';
      document.body.appendChild(canvas);
    }

    const ctx = canvas.getContext('2d');
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const colors = ['#F5C451', '#FFE08A', '#00B8A9', '#FF5C77', '#3B82F6', '#FFFFFF'];
    const particles = [];
    for (let i = 0; i < 160; i += 1) {
      particles.push({
        x: Math.random() * canvas.width,
        y: -20 - Math.random() * canvas.height * 0.6,
        vx: (Math.random() - 0.5) * 4.5,
        vy: 2.5 + Math.random() * 4.8,
        size: 6 + Math.random() * 8,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.2,
        tilt: Math.random() * 10
      });
    }

    const endAt = Date.now() + durationMs;
    if (activeTimer) cancelAnimationFrame(activeTimer);

    function frame() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const now = Date.now();
      let alive = 0;

      for (const p of particles) {
        p.x += p.vx + Math.sin(p.tilt) * 0.7;
        p.y += p.vy;
        p.rotation += p.rotSpeed;
        p.tilt += 0.06;

        if (now < endAt && p.y > canvas.height + 20) {
          p.y = -20;
          p.x = Math.random() * canvas.width;
        }
        if (p.y <= canvas.height + 30) {
          alive += 1;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.62);
          ctx.restore();
        }
      }

      if (alive > 0 && now < endAt + 2200) {
        activeTimer = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    activeTimer = requestAnimationFrame(frame);
  }

  global.launchGoldenConfetti = launchConfetti;
})(window);
