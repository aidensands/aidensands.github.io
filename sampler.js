// The statistics, with no drawing code.
// Each target returns [log density, d/dx, d/dy] for a point (x, y).
export const targets = {
  gaussian(x, y) {
    const rho = 0.9, k = 1 - rho * rho;
    return [-(x * x - 2 * rho * x * y + y * y) / (2 * k), -(x - rho * y) / k, -(y - rho * x) / k];
  },
  banana(x, y) {
    const r = y - 0.5 * x * x + 1.5;
    return [-x * x / 2.88 - r * r / 0.32, -x / 1.44 + r * x / 0.16, -r / 0.16];
  },
  funnel(x, y) { // Neal's funnel: the spread of x depends on y
    const e = Math.exp(-y);
    return [-y * y / 4.5 - y / 2 - x * x * e / 2, -x * e, -y / 2.25 - 0.5 + x * x * e / 2];
  },
  peaks(x, y) { // equal mixture of two Gaussians
    const s2 = 0.36;
    const a = -((x - 1.7) ** 2 + y * y) / (2 * s2), b = -((x + 1.7) ** 2 + y * y) / (2 * s2);
    const m = Math.max(a, b), pa = Math.exp(a - m), pb = Math.exp(b - m);
    const w = pa / (pa + pb);
    return [m + Math.log(pa + pb), -(x - 1.7 * (2 * w - 1)) / s2, -y / s2];
  },
};

const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

// One leapfrog step of Hamiltonian dynamics. A state is {q: position, p: momentum, g: gradient, lp}.
function leapfrog(target, s, eps) {
  const px = s.p[0] + eps / 2 * s.g[0], py = s.p[1] + eps / 2 * s.g[1];
  const q = [s.q[0] + eps * px, s.q[1] + eps * py];
  const [lp, gx, gy] = target(q[0], q[1]);
  return { q, p: [px + eps / 2 * gx, py + eps / 2 * gy], g: [gx, gy], lp };
}

const joint = s => s.lp - (s.p[0] ** 2 + s.p[1] ** 2) / 2;

// The trajectory has turned around if either end is heading back toward the other
function uTurn(minus, plus) {
  const dx = plus.q[0] - minus.q[0], dy = plus.q[1] - minus.q[1];
  return dx * minus.p[0] + dy * minus.p[1] < 0 || dx * plus.p[0] + dy * plus.p[1] < 0;
}

// Build a subtree of 2^depth leapfrog steps in direction dir
function buildTree(target, state, logu, dir, depth, eps, path) {
  if (depth === 0) {
    const next = leapfrog(target, state, dir * eps);
    const h = joint(next);
    const diverged = !(h > logu - 1000);
    path.push({ from: state.q, to: next.q, dir, diverged });
    return { minus: next, plus: next, pick: next, n: logu <= h ? 1 : 0, ok: !diverged, diverged };
  }
  const a = buildTree(target, state, logu, dir, depth - 1, eps, path);
  if (!a.ok) return a;
  const b = buildTree(target, dir < 0 ? a.minus : a.plus, logu, dir, depth - 1, eps, path);
  const minus = dir < 0 ? b.minus : a.minus;
  const plus = dir < 0 ? a.plus : b.plus;
  const n = a.n + b.n;
  return {
    minus, plus, n,
    pick: Math.random() * n < b.n ? b.pick : a.pick,
    ok: b.ok && !uTurn(minus, plus),
    diverged: b.diverged,
  };
}

// No-U-Turn Sampler: Hoffman & Gelman (2014), Algorithm 3, with identity mass matrix
export function nuts(target, q, eps, maxDepth = 8) {
  const [lp, gx, gy] = target(q[0], q[1]);
  const start = { q, p: [normal(), normal()], g: [gx, gy], lp };
  const logu = joint(start) + Math.log(1 - Math.random());
  let minus = start, plus = start, sample = q, n = 1, stop = 'max depth';
  const path = [];
  for (let depth = 0; depth < maxDepth; depth++) {
    const dir = Math.random() < 0.5 ? -1 : 1;
    const tree = buildTree(target, dir < 0 ? minus : plus, logu, dir, depth, eps, path);
    if (dir < 0) minus = tree.minus; else plus = tree.plus;
    if (!tree.ok) { stop = tree.diverged ? 'divergence' : 'U-turn'; break; }
    if (Math.random() * n < tree.n) sample = tree.pick.q;
    n += tree.n;
    if (uTurn(minus, plus)) { stop = 'U-turn'; break; }
  }
  return { sample, path, stop };
}

// Random-walk Metropolis, for comparison
export function metropolis(target, q, width) {
  const next = [q[0] + width * normal(), q[1] + width * normal()];
  const accept = Math.log(1 - Math.random()) < target(...next)[0] - target(...q)[0];
  return {
    sample: accept ? next : q,
    path: [{ from: q, to: next, dir: 1, rejected: !accept }],
    stop: accept ? 'accepted' : 'rejected',
  };
}
