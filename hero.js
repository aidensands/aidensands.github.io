// Draws the sampler from sampler.js on a 3D density surface.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js';
import { targets, nuts, metropolis } from './sampler.js';

const LIMIT = 4.5, SCALE = 0.45, HEIGHT = 1.5, MAX_SAMPLES = 3000;
const $ = id => document.getElementById(id);
const canvas = $('sampler');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
const world = new THREE.Group();
world.rotation.y = -0.45;
scene.add(world);

let name = 'banana', method = 'nuts', peak = 0;
let q, samples, steps, divergences, current, shown, wait;
let playing = !still;

// Height of the surface above (x, y): the density, scaled so the peak is HEIGHT
function heightAt(x, y) {
  if (Math.abs(x) > LIMIT || Math.abs(y) > LIMIT) return 0;
  // Square root makes the low-density regions easier to see
  return HEIGHT * Math.sqrt(Math.exp(targets[name](x, y)[0] - peak));
}
const point = (x, y, lift = 0) => [x * SCALE, heightAt(x, y) + lift - 0.5, -y * SCALE];

function makeLine(size, type) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(size * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(size * 3), 3));
  g.setDrawRange(0, 0);
  const material = type === THREE.Points
    ? new THREE.PointsMaterial({ size: 0.04, vertexColors: true })
    : new THREE.LineBasicMaterial({ vertexColors: true, transparent: true });
  const object = new type(g, material);
  object.frustumCulled = false;
  world.add(object);
  return object;
}

const N = 64;
const surface = makeLine(N * (N + 1) * 4, THREE.LineSegments);
surface.material.opacity = 0.5;
const trail = makeLine(256 * 8 * 2, THREE.LineSegments);
const dots = makeLine(MAX_SAMPLES, THREE.Points);
const bad = makeLine(300, THREE.Points);
bad.material.size = 0.09;
const marker = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 16), new THREE.MeshBasicMaterial());
world.add(marker);

let colors;
function readColors() {
  const css = getComputedStyle(document.documentElement);
  const get = v => new THREE.Color(css.getPropertyValue(v).trim());
  colors = {
    forward: get('--accent'), back: get('--accent2'), ink: get('--ink'),
    low: get('--line'), bad: new THREE.Color('#e5484d'),
  };
  marker.material.color = colors.ink;
}

function put(object, i, xyz, color) {
  object.geometry.attributes.position.array.set(xyz, i * 3);
  object.geometry.attributes.color.array.set([color.r, color.g, color.b], i * 3);
}
function commit(object, count) {
  object.geometry.setDrawRange(0, count);
  object.geometry.attributes.position.needsUpdate = true;
  object.geometry.attributes.color.needsUpdate = true;
}

function drawSurface() {
  let i = 0;
  const color = new THREE.Color();
  const at = k => -LIMIT + 2 * LIMIT * k / N;
  const vertex = (x, y) => {
    color.copy(colors.low).lerp(colors.forward, heightAt(x, y) / HEIGHT);
    put(surface, i++, point(x, y), color);
  };
  for (let a = 0; a <= N; a++) {
    for (let b = 0; b < N; b++) {
      vertex(at(a), at(b)); vertex(at(a), at(b + 1));
      vertex(at(b), at(a)); vertex(at(b + 1), at(a));
    }
  }
  commit(surface, i);
}

// Draw the first `count` leapfrog steps of the current trajectory
function drawTrail(count) {
  let i = 0;
  for (const s of current.path.slice(0, count)) {
    const color = s.diverged || s.rejected ? colors.bad : s.dir > 0 ? colors.forward : colors.back;
    // Subdivide each step so it follows the surface
    for (let k = 0; k < 8; k++) {
      for (const t of [k / 8, (k + 1) / 8]) {
        const x = s.from[0] + (s.to[0] - s.from[0]) * t, y = s.from[1] + (s.to[1] - s.from[1]) * t;
        put(trail, i++, point(x, y, 0.025), color);
      }
    }
  }
  commit(trail, i);
}

function drawSamples() {
  samples.forEach((s, i) => put(dots, i, point(s[0], s[1], 0.015), colors.ink));
  commit(dots, samples.length);
  divergences.slice(-300).forEach((s, i) => put(bad, i, point(s[0], s[1], 0.04), colors.bad));
  commit(bad, Math.min(divergences.length, 300));
  marker.position.set(...point(q[0], q[1], 0.05));
}

function nextTransition() {
  const size = Number($('step').value);
  current = method === 'nuts' ? nuts(targets[name], q, size) : metropolis(targets[name], q, size);
  shown = 0;
  wait = 0;
}

function accept() {
  q = current.sample;
  samples.push(q);
  if (samples.length > MAX_SAMPLES) samples.shift();
  steps += current.path.length;
  const d = current.path.find(s => s.diverged);
  if (d) divergences.push(d.from);
}

function report() {
  const parts = [`${samples.length} samples`];
  if (method === 'nuts') parts.push(`${steps} leapfrog steps`, `${divergences.length} divergences`, `last stop: ${current.stop}`);
  else parts.push(`last proposal ${current.stop}`);
  $('stats').textContent = parts.join(' · ');
}

const render = () => renderer.render(scene, camera);

function restart() {
  peak = -Infinity;
  for (let x = -LIMIT; x <= LIMIT; x += 0.05) {
    for (let y = -LIMIT; y <= LIMIT; y += 0.05) peak = Math.max(peak, targets[name](x, y)[0]);
  }
  q = [0.5, 0.5];
  samples = [];
  divergences = [];
  steps = 0;
  drawSurface();
  nextTransition();
  if (still && !playing) run(400);
  drawTrail(playing ? 0 : current.path.length);
  drawSamples();
  report();
  render();
}

// Take many transitions at once, without animating them
function run(count) {
  for (let i = 0; i < count; i++) { accept(); nextTransition(); }
}

let clock = 0;
function frame(now) {
  const dt = Math.min(now - clock, 50);
  clock = now;
  if (!playing) return;
  if ($('fast').checked) {
    run(4);
    drawTrail(current.path.length);
    drawSamples();
    report();
  } else if (shown < current.path.length) {
    // Longer trajectories draw faster, so none takes more than about 2 seconds
    shown += dt * Math.max(method === 'nuts' ? 0.015 : 0.008, current.path.length / 2000);
    drawTrail(Math.floor(shown));
  } else if ((wait += dt) > 250) {
    accept();
    drawSamples();
    report();
    nextTransition();
  }
  render();
}

// ---- Controls ----
function choose(group, value) {
  document.querySelectorAll(`[data-${group}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[group] === value));
}
document.querySelectorAll('[data-target]').forEach(b => b.addEventListener('click', () => {
  name = b.dataset.target;
  choose('target', name);
  restart();
}));
document.querySelectorAll('[data-method]').forEach(b => b.addEventListener('click', () => {
  method = b.dataset.method;
  choose('method', method);
  $('step-label').textContent = method === 'nuts' ? 'Step size' : 'Proposal width';
  $('step').value = method === 'nuts' ? 0.2 : 0.6;
  $('step-value').textContent = $('step').value;
  restart();
}));
$('step').addEventListener('input', () => { $('step-value').textContent = $('step').value; restart(); });
const playLabel = () => { $('play').textContent = playing ? 'Pause' : 'Play'; };
$('play').addEventListener('click', () => { playing = !playing; playLabel(); });

let last = null;
canvas.addEventListener('pointerdown', e => { last = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!last) return;
  world.rotation.y += (e.clientX - last[0]) * 0.008;
  world.rotation.x = Math.max(-0.4, Math.min(0.9, world.rotation.x + (e.clientY - last[1]) * 0.006));
  last = [e.clientX, e.clientY];
  render();
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { last = null; });

addEventListener('themechange', () => {
  readColors();
  drawSurface();
  drawSamples();
  drawTrail(Math.floor(shown));
  render();
});

new ResizeObserver(() => {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const back = 1 / Math.min(1, w / h / 1.3);
  camera.position.set(0, 3.8 * back, 5.5 * back);
  camera.lookAt(0, -0.1, 0);
  camera.updateProjectionMatrix();
  render();
}).observe(canvas);

// Run only while the figure is on screen
new IntersectionObserver(([entry]) => {
  renderer.setAnimationLoop(entry.isIntersecting ? frame : null);
}).observe(canvas);

readColors();
playLabel();
restart();
