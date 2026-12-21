// Every figure on the page is drawn here. No libraries needed.
let ACCENT, INK, LINE;
function readColors() {
  const css = getComputedStyle(document.documentElement);
  ACCENT = css.getPropertyValue('--accent').trim();
  INK = css.getPropertyValue('--ink').trim();
  LINE = css.getPropertyValue('--line').trim();
}
readColors();
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Size a canvas for sharp drawing and return its context and size.
function setup(id) {
  const c = document.getElementById(id);
  const r = devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  c.width = w * r;
  c.height = h * r;
  const g = c.getContext('2d');
  g.scale(r, r);
  return { g, w, h };
}

// Seeded random numbers, so figures look the same on each visit.
function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// ---- Posterior: Metropolis sampling of a standard normal ----
function posterior(t) {
  const { g, w, h } = setup('posterior');
  const rand = rng(11);
  const bins = new Array(36).fill(0);
  const logp = x => -x * x / 2;
  let x = 0;
  for (let i = 0; i < 20000; i++) {
    const next = x + (rand() - 0.5) * 2;
    if (Math.log(rand()) < logp(next) - logp(x)) x = next;
    const b = Math.floor((x + 4) / 8 * bins.length);
    if (b >= 0 && b < bins.length) bins[b]++;
  }
  const max = Math.max(...bins), bw = w / bins.length;
  g.fillStyle = ACCENT;
  bins.forEach((n, i) => {
    const bh = n / max * (h - 20) * t;
    g.fillRect(i * bw + 1, h - bh, bw - 2, bh);
  });
}

// ---- Rossler attractor ----
function rossler(t) {
  const { g, w, h } = setup('rossler');
  let x = 1, y = 1, z = 0;
  const dt = 0.01;
  g.strokeStyle = ACCENT;
  g.lineWidth = 0.6;
  g.beginPath();
  for (let i = 0; i < 30000 * t; i++) {
    const dx = -y - z, dy = x + 0.2 * y, dz = 0.2 + z * (x - 5.7);
    x += dx * dt; y += dy * dt; z += dz * dt;
    g.lineTo(w / 2 + x * w / 28, h * 0.68 + y * h / 30 - z * h / 40);
  }
  g.stroke();
}

// ---- RNA arc diagram from dot-bracket notation ----
function arcs(t) {
  const { g, w, h } = setup('arcs');
  const structure = '((((((...((((....))))...(((((....)))))...))))))';
  const step = (w - 20) / (structure.length - 1);
  const base = h - 20;
  const at = i => 10 + i * step;
  const stack = [];
  g.strokeStyle = ACCENT;
  g.lineWidth = 1.2;
  [...structure].forEach((ch, i) => {
    if (i > t * structure.length) return;
    if (ch === '(') stack.push(i);
    if (ch === ')') {
      const j = stack.pop();
      const r = (at(i) - at(j)) / 2;
      g.beginPath();
      g.ellipse(at(j) + r, base, r, Math.min(r, h - 30), 0, Math.PI, 2 * Math.PI);
      g.stroke();
    }
  });
  g.fillStyle = INK;
  for (let i = 0; i < structure.length; i++) g.fillRect(at(i) - 1.5, base - 1.5, 3, 3);
}

// ---- k-means elbow plot on toy data ----
function elbow(t) {
  const { g, w, h } = setup('elbow');
  const rand = rng(5);
  const points = [[2, 2], [8, 3], [5, 8]].flatMap(([cx, cy]) =>
    Array.from({ length: 40 }, () => [cx + rand() * 2 - 1, cy + rand() * 2 - 1]));
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

  function kmeans(k) {
    // Start centers far apart from each other
    const centers = [points[0]];
    while (centers.length < k) {
      const gap = p => Math.min(...centers.map(c => dist(p, c)));
      centers.push(points.reduce((a, b) => (gap(b) > gap(a) ? b : a)));
    }
    for (let it = 0; it < 20; it++) {
      const sums = centers.map(() => [0, 0, 0]);
      for (const p of points) {
        const d = centers.map(c => dist(p, c));
        const s = sums[d.indexOf(Math.min(...d))];
        s[0] += p[0]; s[1] += p[1]; s[2]++;
      }
      sums.forEach(([sx, sy, n], i) => { if (n) centers[i] = [sx / n, sy / n]; });
    }
    return points.reduce((t, p) => t + Math.min(...centers.map(c => dist(p, c))), 0);
  }

  const errors = [1, 2, 3, 4, 5, 6, 7, 8].map(kmeans);
  const px = i => 30 + i * (w - 45) / 7;
  const py = e => h - 28 - e / errors[0] * (h - 45);
  g.strokeStyle = LINE;
  g.beginPath(); g.moveTo(20, 10); g.lineTo(20, h - 24); g.lineTo(w - 5, h - 24); g.stroke();
  g.strokeStyle = ACCENT;
  g.lineWidth = 2;
  g.beginPath();
  errors.forEach((e, i) => { if (i <= t * 7) g.lineTo(px(i), py(e)); });
  g.stroke();
  g.font = '12px system-ui';
  g.textAlign = 'center';
  errors.forEach((e, i) => {
    if (i > t * 7) return;
    g.fillStyle = i === 2 ? INK : ACCENT;
    g.beginPath(); g.arc(px(i), py(e), i === 2 ? 6 : 3, 0, 2 * Math.PI); g.fill();
    g.fillStyle = INK;
    g.fillText(i + 1, px(i), h - 8);
  });
}

// Draws each figure whose canvas is on the page, so removing one is safe.
// ---- Animation, scroll effects and theme ----
const figures = { posterior, rossler, arcs, elbow };
const progress = {};

function animate(id) {
  const start = performance.now();
  (function step(now) {
    progress[id] = still ? 1 : Math.max(0, Math.min((now - start) / 1400, 1));
    figures[id](1 - (1 - progress[id]) ** 3);
    if (progress[id] < 1) requestAnimationFrame(step);
  })(start);
}

function redraw() {
  for (const id in progress) figures[id](progress[id]);
}

// Fade each card in, and draw its figure, the first time it is seen
const seen = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    target.classList.remove('reveal');
    seen.unobserve(target);
    const id = target.querySelector('canvas')?.id;
    if (figures[id]) animate(id);
  }
}, { threshold: 0.15 });

document.querySelectorAll('.project, #about').forEach(el => {
  if (!still) el.classList.add('reveal');
  seen.observe(el);
});

document.getElementById('theme').addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
  readColors();
  redraw();
  dispatchEvent(new Event('themechange'));
});

// Redraw when the window width changes
let lastWidth = innerWidth, timer;
addEventListener('resize', () => {
  if (innerWidth === lastWidth) return;
  lastWidth = innerWidth;
  clearTimeout(timer);
  timer = setTimeout(redraw, 200);
});
