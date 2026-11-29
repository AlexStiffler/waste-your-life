const glyphs = '01ABCDEFGHIJKLMNOPQRSTUVWXYZアイウエオカキクケコサシスセソタチツテト';
const cell = 18;
const frameInterval = 1000 / 24;

export function mountMatrixRain(canvas, button) {
  const background = canvas.parentElement;
  const context = canvas.getContext('2d');
  if (!context) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reducedMotion.matches;
  let streams = [];
  let height = 0;
  let frame = 0;
  let lastPaint = 0;

  function resetStream(stream, start) {
    stream.head = start;
    stream.speed = 0.2 + Math.random() * 0.55;
    stream.characters = Array.from({ length: 9 + Math.floor(Math.random() * 18) },
      () => glyphs[Math.floor(Math.random() * glyphs.length)]);
    return stream;
  }

  function paint(advance = false) {
    context.clearRect(0, 0, canvas.clientWidth, height);
    for (const [column, stream] of streams.entries()) {
      if (advance) stream.head += stream.speed;
      if (stream.head - stream.characters.length > height / cell) {
        resetStream(stream, -Math.random() * 12);
      }
      const x = column * cell + cell / 2;
      const head = Math.floor(stream.head);
      for (const [index, character] of stream.characters.entries()) {
        const y = (head - index) * cell;
        if (y < 0 || y > height) continue;
        const opacity = 0.69 * (1 - index / stream.characters.length);
        context.fillStyle = index === 0 ? '#94b49d' : `rgba(91, 147, 111, ${opacity})`;
        context.fillText(character, x, y);
      }
    }
  }

  function resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.font = '700 15px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    streams = Array.from({ length: Math.ceil(width / cell) },
      () => resetStream({}, Math.random() * height / cell));
    paint();
  }

  function animate(now) {
    if (now - lastPaint >= frameInterval) {
      lastPaint = now - (now - lastPaint) % frameInterval;
      paint(true);
    }
    frame = requestAnimationFrame(animate);
  }

  function updateMotion() {
    cancelAnimationFrame(frame);
    button.textContent = paused ? 'Jump back in' : 'Skip the Matrix';
    if (!paused && !document.hidden) {
      lastPaint = performance.now();
      frame = requestAnimationFrame(animate);
    }
  }

  function clearGlow() { background.removeAttribute('data-glow'); }

  function positionGlow({ clientX, clientY }) {
    background.style.setProperty('--pointer-x', `${clientX}px`);
    background.style.setProperty('--pointer-y', `${clientY}px`);
    background.setAttribute('data-glow', '');
  }

  function trackTouch(event) {
    const touch = event.touches[0];
    if (touch) positionGlow(touch);
    else clearGlow();
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') positionGlow(event);
  }, { passive: true });
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
    window.addEventListener(type, trackTouch, { passive: true });
  }
  window.addEventListener('pointerout', (event) => {
    if (event.pointerType === 'mouse' && !event.relatedTarget) clearGlow();
  });
  window.addEventListener('blur', clearGlow);

  new ResizeObserver(resize).observe(canvas);
  button.addEventListener('click', () => { paused = !paused; updateMotion(); });
  reducedMotion.addEventListener('change', () => { paused = reducedMotion.matches; updateMotion(); });
  document.addEventListener('visibilitychange', updateMotion);
  resize();
  button.hidden = false;
  updateMotion();
}
