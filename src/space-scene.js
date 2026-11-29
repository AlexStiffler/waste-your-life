const vertexSource = `
  attribute vec4 aParticle;
  attribute vec2 aAppearance;
  uniform vec2 uLook;
  uniform vec2 uOrbitCenter;
  uniform vec2 uOrbitScale;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec4 vColor;

  void main() {
    float seed = aAppearance.y;
    float flicker = 0.78 + 0.22 * sin(uTime * (0.6 + seed) + seed * 54.0);
    vec2 screenPosition;
    float size = aAppearance.x;

    if (aParticle.w > 0.5) {
      // A flattened disk rotated into 3D. Its near and far edges project at different scales.
      float radius = aParticle.x;
      float angle = aParticle.y + uTime * (0.09 / sqrt(radius));
      vec3 point = vec3(cos(angle) * radius, aParticle.z, sin(angle) * radius);
      point.yz = mat2(0.24, 0.97, -0.97, 0.24) * point.zy;
      point.xy = mat2(0.945, 0.327, -0.327, 0.945) * point.xy;
      float perspective = 2.8 / (2.8 - point.z);
      screenPosition = uOrbitCenter + (point.xy + uLook * 0.032) * uOrbitScale * perspective;
      size *= perspective;
      vec3 ember = mix(vec3(1.0, 0.36, 0.14), vec3(1.0, 0.80, 0.56), seed);
      vColor = vec4(ember, (0.22 + seed * 0.45) * flicker);
    } else {
      // The camera shift is divided by depth, so foreground stars move farther.
      float depth = aParticle.z;
      screenPosition = (aParticle.xy - uLook * 0.14) / depth;
      size *= 1.27 - depth * 0.13;
      vec3 starlight = mix(vec3(0.69, 0.77, 1.0), vec3(1.0, 0.81, 0.62), seed);
      vColor = vec4(starlight, (0.22 + seed * 0.58) * flicker);
    }

    gl_Position = vec4(screenPosition, 0.0, 1.0);
    gl_PointSize = max(1.0, size * uPixelRatio);
  }
`;

const fragmentSource = `
  precision mediump float;
  varying vec4 vColor;
  void main() {
    float radius = length(gl_PointCoord - 0.5);
    float glow = 1.0 - smoothstep(0.06, 0.50, radius);
    gl_FragColor = vec4(vColor.rgb, vColor.a * glow);
  }
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  throw new Error('Space scene shader could not compile.');
}

function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  let seed = 418;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const particles = [];
  for (let index = 0; index < 370; index += 1) {
    const depth = 1 + random() * 2;
    const x = (random() * 2.12 - 1.06) * depth;
    const y = (random() * 2.12 - 1.06) * depth;
    particles.push(x, y, depth, 0, .95 + random() ** 3 * 2.05, random());
  }
  for (let index = 0; index < 280; index += 1) {
    const radius = .62 + random() ** 1.6 * .89;
    const angle = random() * Math.PI * 2;
    const height = (random() - .5) * .13;
    particles.push(radius, angle, height, 1, 1.05 + random() ** 3 * 2.7, random());
  }

  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(particles), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aParticle');
  const appearance = gl.getAttribLocation(program, 'aAppearance');
  gl.vertexAttribPointer(position, 4, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(appearance, 2, gl.FLOAT, false, 24, 16);
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(appearance);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const time = gl.getUniformLocation(program, 'uTime');
  const look = gl.getUniformLocation(program, 'uLook');
  const center = gl.getUniformLocation(program, 'uOrbitCenter');
  const scale = gl.getUniformLocation(program, 'uOrbitScale');
  const deviceScale = gl.getUniformLocation(program, 'uPixelRatio');

  return {
    resize(width, height, originX, originY, radius) {
      const ratio = Math.min(devicePixelRatio || 1, 1.6, Math.sqrt(1_750_000 / (width * height)));
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(deviceScale, ratio);
      gl.uniform2f(center, originX * 2 / width - 1, 1 - originY * 2 / height);
      gl.uniform2f(scale, radius * 2 / width, radius * 2 / height);
    },
    draw(seconds, x, y) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(time, seconds);
      gl.uniform2f(look, x, -y);
      gl.drawArrays(gl.POINTS, 0, particles.length / 6);
    },
  };
}

export function mountSpaceScene({ scene, artwork, canvas, button, label, storage }) {
  const renderer = createRenderer(canvas);
  if (!renderer) return;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reducedMotion.matches || storage.get('scene-paused') === true;
  let visible = true;
  let available = true;
  let frameId = 0;
  let lastFrame;
  let seconds = 0;
  let x = 0;
  let y = 0;
  let targetX = 0;
  let targetY = 0;

  function draw() {
    artwork.style.setProperty('--scene-x', x * 7 + 'px');
    artwork.style.setProperty('--scene-y', y * 5 + 'px');
    renderer.draw(seconds, x, y);
  }

  function resize() {
    if (!available) return;
    const viewport = scene.getBoundingClientRect();
    if (viewport.width < 1 || viewport.height < 1) return;
    const art = artwork.getBoundingClientRect();
    const originX = art.left - viewport.left + art.width * .598 - x * 7;
    const originY = art.top - viewport.top + art.height * .452 - y * 5;
    renderer.resize(viewport.width, viewport.height, originX, originY, art.width * .27);
    draw();
  }

  function animate(now) {
    if (lastFrame === undefined || now - lastFrame >= 1000 / 31) {
      if (lastFrame !== undefined) seconds += Math.min(now - lastFrame, 60) / 1000;
      lastFrame = now;
      x += (targetX - x) * .085;
      y += (targetY - y) * .085;
      draw();
    }
    frameId = requestAnimationFrame(animate);
  }

  function syncPlayback() {
    const running = available && visible && !paused && !document.hidden;
    if (running && !frameId) frameId = requestAnimationFrame(animate);
    if (!running && frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      lastFrame = undefined;
    }
    button.dataset.paused = String(paused);
    label.textContent = paused ? 'Play motion' : 'Pause motion';
  }

  button.hidden = false;
  button.addEventListener('click', () => {
    paused = !paused;
    storage.set('scene-paused', paused);
    if (paused) {
      x = targetX = 0;
      y = targetY = 0;
      draw();
    }
    syncPlayback();
  });

  window.addEventListener('pointermove', (event) => {
    if (paused || !visible || event.pointerType === 'touch') return;
    targetX = Math.max(-1, Math.min(1, 2 * event.clientX / window.innerWidth - 1));
    targetY = Math.max(-1, Math.min(1, 2 * event.clientY / window.innerHeight - 1));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { targetX = targetY = 0; });
  reducedMotion.addEventListener('change', (event) => {
    paused = event.matches || storage.get('scene-paused') === true;
    if (paused) {
      x = targetX = 0;
      y = targetY = 0;
      draw();
    }
    syncPlayback();
  });
  document.addEventListener('visibilitychange', syncPlayback);
  window.addEventListener('pagehide', () => { visible = false; syncPlayback(); });
  window.addEventListener('pageshow', () => { visible = true; syncPlayback(); });
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncPlayback();
  });
  const resizeObserver = new ResizeObserver(resize);
  intersection.observe(scene);
  resizeObserver.observe(scene);
  canvas.addEventListener('webglcontextlost', () => {
    available = false;
    button.hidden = true;
    canvas.hidden = true;
    intersection.disconnect();
    resizeObserver.disconnect();
    syncPlayback();
  }, { once: true });
  resize();
  syncPlayback();
}
