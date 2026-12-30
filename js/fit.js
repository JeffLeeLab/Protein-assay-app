// Standard-curve models. Each fit returns an object with
//   model, params, predict(x), invert(y), r2, equation-ready parameters
// or null when the data cannot support the model.
//
// invert(y) returns { conc } or { conc: null, reason: "below" | "above" } when
// no concentration on the rising part of the curve gives that absorbance.

export const MODELS = {
  linear: { label: "Linear", nParams: 2 },
  quadratic: { label: "Quadratic", nParams: 3 },
  "4pl": { label: "4PL", nParams: 4 },
};

// One more concentration than parameters; with fewer, R² would always be 1.
export const minPoints = (model) => MODELS[model].nParams + 1;

const FALLBACK = { "4pl": "quadratic", quadratic: "linear", linear: null };

const sum = (a) => a.reduce((s, v) => s + v, 0);

export function rSquared(y, predicted) {
  const mean = sum(y) / y.length;
  const total = sum(y.map((v) => (v - mean) ** 2));
  const residual = sum(y.map((v, i) => (v - predicted[i]) ** 2));
  return total > 0 ? 1 - residual / total : NaN;
}

// Solve a small linear system by Gaussian elimination with partial pivoting.
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    x[r] = (M[r][n] - sum(x.slice(r + 1).map((v, i) => v * M[r][r + 1 + i]))) / M[r][r];
  }
  return x;
}

// Least-squares polynomial. x is scaled to 0..1 so the system stays well conditioned.
function polyfit(x, y, degree) {
  const scale = Math.max(...x.map(Math.abs)) || 1;
  const u = x.map((v) => v / scale);
  const powers = Array.from({ length: 2 * degree + 1 }, (_, k) => sum(u.map((v) => v ** k)));
  const A = Array.from({ length: degree + 1 }, (_, i) =>
    Array.from({ length: degree + 1 }, (_, j) => powers[i + j]),
  );
  const b = Array.from({ length: degree + 1 }, (_, i) => sum(u.map((v, k) => y[k] * v ** i)));
  const c = solve(A, b);
  return c && c.map((v, i) => v / scale ** i);
}

function fitLinear(x, y) {
  const c = polyfit(x, y, 1);
  if (!c) return null;
  const [intercept, slope] = c;
  return {
    params: { slope, intercept },
    predict: (v) => intercept + slope * v,
    invert: (a) => positive((a - intercept) / slope),
  };
}

function fitQuadratic(x, y) {
  const coef = polyfit(x, y, 2);
  if (!coef) return null;
  const [c, b, a] = coef;
  const peak = a < 0 ? -b / (2 * a) : null;
  if (peak !== null && peak <= 0) return null; // falls over the whole range
  return {
    params: { a, b, c },
    peak,
    predict: (v) => c + b * v + a * v * v,
    invert: (abs) => {
      const disc = b * b - 4 * a * (c - abs);
      if (disc < 0) return { conc: null, reason: a < 0 ? "above" : "below" };
      const root = Math.sqrt(disc);
      // Both forms give the root where the slope is +sqrt(disc), i.e. the rising
      // side. The first avoids cancellation (and division by a ~ 0) when b > 0.
      return positive(b > 0 ? (2 * (abs - c)) / (b + root) : (-b + root) / (2 * a));
    },
  };
}

// 4PL: y = bottom + (top - bottom) * g(x),  g = x^h / (x^h + ec50^h)
//
// For fixed (h, ec50) this is a straight line in g, so bottom and top have an
// exact solution. Only (h, ec50) need searching: a coarse grid, then
// Nelder-Mead from the best few cells. Deterministic, with no starting guess.
const HILL_RANGE = [0.3, 5];
const EC50_MAX_FACTOR = 100; // x highest standard; beyond this data cannot tell

function fit4pl(x, y) {
  const xMax = Math.max(...x);
  const xMin = Math.min(...x.filter((v) => v > 0));
  const lo = [Math.log(HILL_RANGE[0]), Math.log(xMin / 10)];
  const hi = [Math.log(HILL_RANGE[1]), Math.log(xMax * EC50_MAX_FACTOR)];

  const curve = (h, ec50) => (v) => (v <= 0 ? 0 : 1 / (1 + (ec50 / v) ** h));

  const inner = ([lh, le]) => {
    const g = x.map(curve(Math.exp(lh), Math.exp(le)));
    const n = g.length;
    const gm = sum(g) / n;
    const ym = sum(y) / n;
    const sxx = sum(g.map((v) => (v - gm) ** 2));
    const sxy = sum(g.map((v, i) => (v - gm) * (y[i] - ym)));
    const span = sxy / sxx;
    const bottom = ym - span * gm;
    const sse = sum(g.map((v, i) => (y[i] - bottom - span * v) ** 2));
    return { bottom, span, sse: Number.isFinite(sse) && span > 0 ? sse : Infinity };
  };
  const cost = (p) =>
    p.some((v, i) => v < lo[i] || v > hi[i]) ? Infinity : inner(p).sse;

  const N = 24;
  const grid = [];
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const p = [lo[0] + ((hi[0] - lo[0]) * i) / N, lo[1] + ((hi[1] - lo[1]) * j) / N];
      grid.push({ p, f: cost(p) });
    }
  }
  grid.sort((a, b) => a.f - b.f);
  if (!Number.isFinite(grid[0].f)) return null;
  const step = [(hi[0] - lo[0]) / N / 2, (hi[1] - lo[1]) / N / 2];
  const best = grid
    .slice(0, 6)
    .map(({ p }) => nelderMead(cost, nelderMead(cost, p, step).p, step))
    .reduce((a, b) => (b.f < a.f ? b : a));

  const hill = Math.exp(best.p[0]);
  const ec50 = Math.exp(best.p[1]);
  const { bottom, span } = inner(best.p);
  const top = bottom + span;
  const g = curve(hill, ec50);
  return {
    params: { bottom, top, ec50, hill },
    // The standards stop well short of the plateau, so `top` is a guess.
    plateauUndefined: ec50 > 2 * xMax,
    predict: (v) => bottom + span * g(v),
    invert: (abs) => {
      if (abs >= top) return { conc: null, reason: "above" };
      if (abs < bottom) return { conc: null, reason: "below" };
      const f = (abs - bottom) / span;
      return positive(ec50 * (f / (1 - f)) ** (1 / hill));
    },
  };
}

function nelderMead(f, start, step) {
  let s = [start, [start[0] + step[0], start[1]], [start[0], start[1] + step[1]]].map((p) => ({
    p,
    f: f(p),
  }));
  const at = (p) => ({ p, f: f(p) });
  const mix = (a, b, t) => a.map((v, i) => v + t * (b[i] - v));
  for (let it = 0; it < 1000; it++) {
    s.sort((a, b) => a.f - b.f);
    const size = Math.max(...s.slice(1).flatMap(({ p }) => p.map((v, i) => Math.abs(v - s[0].p[i]))));
    if (size < 1e-9) break;
    const mid = mix(s[0].p, s[1].p, 0.5);
    const reflected = at(mix(mid, s[2].p, -1));
    if (reflected.f < s[0].f) {
      const expanded = at(mix(mid, s[2].p, -2));
      s[2] = expanded.f < reflected.f ? expanded : reflected;
    } else if (reflected.f < s[1].f) {
      s[2] = reflected;
    } else {
      const contracted = at(mix(mid, reflected.f < s[2].f ? reflected.p : s[2].p, 0.5));
      if (contracted.f < Math.min(reflected.f, s[2].f)) s[2] = contracted;
      else s = [s[0], ...s.slice(1).map(({ p }) => at(mix(s[0].p, p, 0.5)))];
    }
  }
  return s.reduce((a, b) => (b.f < a.f ? b : a));
}

function positive(conc) {
  return conc >= 0 && Number.isFinite(conc) ? { conc } : { conc: null, reason: "below" };
}

const FITTERS = { linear: fitLinear, quadratic: fitQuadratic, "4pl": fit4pl };

// Colour must increase with protein; flat or falling standards are not a curve.
function rises(x, y) {
  const line = polyfit(x, y, 1);
  return !!line && line[1] * Math.max(...x) > 1e-9 * Math.max(...y.map(Math.abs));
}

/** Fit exactly the requested model, or return null. */
export function fitModel(model, x, y) {
  if (new Set(x).size < minPoints(model) || !rises(x, y)) return null;
  const fit = FITTERS[model](x, y);
  if (!fit) return null;
  return { model, ...fit, r2: rSquared(y, x.map(fit.predict)) };
}

/** Fit the requested model, stepping down to a simpler one when it cannot be used. */
export function fitWithFallback(requested, x, y) {
  const n = new Set(x).size;
  let notice = null;
  for (let model = requested; model; model = FALLBACK[model]) {
    const fit = fitModel(model, x, y);
    if (fit) return { fit, notice };
    notice ??=
      n < minPoints(requested)
        ? `${MODELS[requested].label} needs at least ${minPoints(requested)} different concentrations, including the blank; there are ${n}.`
        : !rises(x, y)
          ? "Readings do not rise with concentration. Check that the readings are in the same order as the concentrations."
          : `${MODELS[requested].label} could not be fitted to these standards.`;
  }
  return { fit: null, notice };
}
