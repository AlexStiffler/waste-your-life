import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const green = 0xc6ed55;
const initialYaw = -.38;
const initialPitch = .17;
const frameInterval = 1000 / 30;

function model(scene) {
  const graphite = new THREE.MeshStandardMaterial({ color: 0x222929, metalness: .75, roughness: .36 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x66746f, metalness: .9, roughness: .3 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xa7c2af, transparent: true, opacity: .24, metalness: .42, roughness: .16,
    clearcoat: 1, envMapIntensity: 1.4, depthWrite: false, side: THREE.DoubleSide,
  });
  const neon = new THREE.MeshStandardMaterial({ color: green, emissive: 0xa2d939, emissiveIntensity: .48, roughness: .62 });
  const grain = new THREE.MeshStandardMaterial({ color: green, emissive: 0x80a92d, emissiveIntensity: .24, roughness: .85 });

  function mesh(geometry, material, x = 0, y = 0, z = 0) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    scene.add(object);
    return object;
  }

  function cylinder(radius, height, y, material) {
    return mesh(new THREE.CylinderGeometry(radius, radius, height, 72), material, 0, y);
  }

  function ring(radius, thickness, y, material) {
    const object = mesh(new THREE.TorusGeometry(radius, thickness, 10, 80), material, 0, y);
    object.rotation.x = Math.PI / 2;
    return object;
  }

  cylinder(1.28, .15, -1.82, graphite);
  cylinder(1.22, .055, -1.72, metal);
  ring(1.23, .009, -1.76, neon);

  for (const y of [-1.49, 1.49]) {
    cylinder(.93, .19, y, graphite);
    ring(.905, .027, y + .077, metal);
    ring(.89, .014, y - .082, metal);
  }

  ring(.73, .022, -1.33, metal);
  ring(.73, .022, 1.33, metal);

  const shape = [
    [.69, -1.36], [.77, -1.30], [.78, -1.18], [.74, -1.01], [.62, -.80],
    [.47, -.56], [.28, -.32], [.15, -.13], [.115, 0], [.15, .13],
    [.28, .32], [.47, .56], [.62, .80], [.74, 1.01], [.78, 1.18],
    [.77, 1.30], [.69, 1.36],
  ];
  const lathe = (path) => new THREE.LatheGeometry(path.map(([r, y]) => new THREE.Vector2(r, y)), 84);
  const vessel = mesh(lathe(shape), glass);
  vessel.renderOrder = 3;

  mesh(lathe([[0, -1.35], [.67, -1.35], [.70, -1.25], [.54, -1.19],
    [.40, -1.17], [.24, -1.10], [.10, -1.02], [0, -.995]]), grain);
  mesh(lathe([[0, .18], [.10, .18], [.23, .29], [.38, .47], [.53, .67],
    [.63, .83], [.54, .88], [.28, .83], [.14, .72], [0, .68]]), grain);

  // The struts distinguish the sides of the instrument as it is rotated.
  const supports = new THREE.CylinderGeometry(.038, .048, 2.9, 15);
  const bolts = new THREE.CylinderGeometry(.062, .062, .042, 14);
  for (let angle = Math.PI / 3; angle < Math.PI * 2; angle += Math.PI * 2 / 3) {
    const x = Math.cos(angle) * .834;
    const z = Math.sin(angle) * .834;
    mesh(supports, graphite, x, 0, z);
    mesh(bolts, metal, x, 1.605, z);
    mesh(bolts, metal, x, -1.603, z);
  }

  const specks = new Float32Array(96 * 3);
  const offsets = Array.from({ length: 96 }, (_, i) => ({
    phase: (i * .618034) % 1,
    x: Math.sin(i * 41.723) * .085,
    z: Math.sin(i * 78.36) * .085,
  }));
  const dust = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(specks, 3).setUsage(THREE.DynamicDrawUsage);
  dust.setAttribute('position', positions);
  const particles = new THREE.Points(dust, new THREE.PointsMaterial({
    color: 0xe4ff99, size: .018, transparent: true, opacity: .88, depthWrite: false,
  }));
  particles.frustumCulled = false;
  scene.add(particles);

  return (seconds) => {
    for (let i = 0; i < offsets.length; i += 1) {
      const { x, z, phase } = offsets[i];
      const progress = (phase + seconds * .66) % 1;
      const spread = .32 + Math.max(0, progress - .67) * 2;
      positions.setXYZ(i, x * spread, .23 - progress ** 1.55 * 1.28, z * spread);
    }
    positions.needsUpdate = true;
  };
}

export function mountHourglass({ viewer, canvas, context, controls, motion, reset, label, storage }) {
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setClearColor(0x101412, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, .1, 34);
  const room = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .07, .1, 50, { size: 64 });
  scene.environment = environment.texture;
  room.dispose();
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xe9fff1, 3.2);
  key.position.set(-3, 5, 4);
  const rim = new THREE.DirectionalLight(0xcaff78, 2.3);
  rim.position.set(4, 3, -3);
  const fill = new THREE.HemisphereLight(0xd1dbd8, 0x28321a, 1.1);
  scene.add(key, rim, fill);
  const updateSand = model(scene);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reducedMotion.matches || storage.get('scene-paused') === true;
  let available = true;
  let visible = true;
  let frame = 0;
  let lastFrame;
  let yaw = initialYaw;
  let pitch = initialPitch;
  let seconds = 0;
  let pointer = null;

  function render() {
    if (!available) return;
    const distance = 8.15;
    const level = Math.cos(pitch) * distance;
    camera.position.set(Math.sin(yaw) * level, Math.sin(pitch) * distance - .10, Math.cos(yaw) * level);
    camera.lookAt(0, -.18, 0);
    updateSand(seconds);
    renderer.render(scene, camera);
  }

  function resize() {
    if (!available) return;
    const { clientWidth: width, clientHeight: height } = viewer;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1_150_000 / (width * height))));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  }

  function animate(now) {
    if (lastFrame === undefined || now - lastFrame >= frameInterval) {
      const elapsed = lastFrame === undefined ? 0 : Math.min(now - lastFrame, 66) / 1000;
      lastFrame = now;
      seconds += elapsed;
      if (!pointer && document.activeElement !== canvas) yaw += elapsed * .09;
      render();
    }
    frame = requestAnimationFrame(animate);
  }

  function syncMotion() {
    const running = available && visible && !paused && !document.hidden;
    if (running && !frame) frame = requestAnimationFrame(animate);
    if (!running && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      lastFrame = undefined;
    }
    motion.dataset.paused = String(paused);
    label.textContent = paused ? 'Play motion' : 'Pause motion';
  }

  function rotate(horizontal, vertical) {
    yaw += horizontal;
    pitch = THREE.MathUtils.clamp(pitch + vertical, -.15, .64);
    render();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pointer?.id !== event.pointerId) return;
    rotate((pointer.x - event.clientX) * .009, (event.clientY - pointer.y) * .007);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(event, (current) => { if (pointer?.id === current.pointerId) pointer = null; });
  }
  canvas.addEventListener('keydown', (event) => {
    const movement = { ArrowLeft: [-.16, 0], ArrowRight: [.16, 0], ArrowUp: [0, .11], ArrowDown: [0, -.11] }[event.key];
    if (!movement) return;
    event.preventDefault();
    rotate(...movement);
  });

  reset.addEventListener('click', () => {
    yaw = initialYaw;
    pitch = initialPitch;
    render();
  });
  motion.addEventListener('click', () => {
    paused = !paused;
    storage.set('scene-paused', paused);
    syncMotion();
  });
  reducedMotion.addEventListener('change', (event) => {
    paused = event.matches || storage.get('scene-paused') === true;
    syncMotion();
  });
  document.addEventListener('visibilitychange', syncMotion);
  window.addEventListener('pagehide', () => { visible = false; syncMotion(); });
  window.addEventListener('pageshow', () => { visible = true; syncMotion(); });
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncMotion();
  });
  const size = new ResizeObserver(resize);
  intersection.observe(viewer);
  size.observe(viewer);

  canvas.addEventListener('webglcontextlost', () => {
    available = false;
    syncMotion();
    canvas.hidden = controls.hidden = motion.hidden = true;
    viewer.removeAttribute('data-interactive');
    viewer.querySelector('img')?.removeAttribute('aria-hidden');
    size.disconnect();
    intersection.disconnect();
  }, { once: true });

  resize();
  canvas.hidden = controls.hidden = motion.hidden = false;
  viewer.dataset.interactive = '';
  viewer.querySelector('img')?.setAttribute('aria-hidden', 'true');
  syncMotion();
}
