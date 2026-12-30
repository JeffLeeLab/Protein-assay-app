"""Regenerate scipy_reference.json: curve fits computed independently of the app.

    pip install numpy scipy
    python tests/reference/make_reference.py
"""

import json
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

GOLD = {
    0: [0.424, 0.42], 125: [0.493, 0.49], 250: [0.586, 0.568], 500: [0.702, 0.696],
    1000: [0.992, 0.972], 2000: [1.564, 1.549], 5000: [3.0, 2.915], 10000: [5.425, 5.34],
}
P660 = {
    0: [0.141, 0.141], 125: [0.197, 0.208], 250: [0.274, 0.256], 500: [0.453, 0.382],
    750: [0.479, 0.371], 1000: [0.574, 0.457], 1500: [0.591, 0.58], 2000: [0.663, 0.59],
}


def net_means(readings):
    x = np.array(list(readings), float)
    y = np.array([np.mean(v) for v in readings.values()])
    return x, y - y[0]


def four_pl(p, x):
    bottom, top, log_ec50, hill = p
    with np.errstate(divide="ignore"):
        g = np.where(x > 0, 1 / (1 + (np.exp(log_ec50) / np.where(x > 0, x, 1)) ** hill), 0)
    return bottom + (top - bottom) * g


def fit_4pl(x, y):
    """Bounded multi-start fit; same limits on EC50 and hill as js/fit.js."""
    lo = [-np.inf, -np.inf, np.log(x[x > 0].min() / 10), 0.3]
    hi = [np.inf, np.inf, np.log(x.max() * 100), 5]
    best = None
    for ec50 in x.max() * np.array([0.05, 0.2, 0.5, 1, 3, 10, 50]):
        for hill in (0.6, 1, 1.5, 3):
            start = [y.min(), y.max() * (1 + ec50 / x.max()), np.log(ec50), hill]
            r = least_squares(lambda p: four_pl(p, x) - y, start, bounds=(lo, hi), x_scale="jac",
                              xtol=1e-14, ftol=1e-14, gtol=1e-14, max_nfev=20000)
            if best is None or r.cost < best.cost:
                best = r
    return best.x


def r2(y, f):
    return float(1 - ((y - f) ** 2).sum() / ((y - y.mean()) ** 2).sum())


def synthetic(seed, p, x, noise):
    rng = np.random.default_rng(seed)
    y = four_pl([p[0], p[1], np.log(p[2]), p[3]], x)
    return x, y * (1 + rng.normal(0, noise, len(x))) + rng.normal(0, noise / 10, len(x))


BCA_X = np.array([0, 25, 125, 250, 500, 750, 1000, 1500, 2000.0])
CASES = {
    "rapid gold": net_means(GOLD),
    "pierce 660": net_means(P660),
    "synthetic saturating": synthetic(1, (0.0, 3.0, 900, 1.1), BCA_X, 0.02),
    "synthetic near-linear": synthetic(2, (0.0, 8.0, 6000, 1.0), BCA_X, 0.02),
    "synthetic sigmoid": synthetic(3, (0.05, 2.0, 400, 2.2), BCA_X, 0.02),
}

out = {}
for name, (x, y) in CASES.items():
    grid = np.linspace(x[1], x.max(), 9)
    p = fit_4pl(x, y)
    out[name] = {
        "x": x.tolist(), "y": y.tolist(), "grid": grid.tolist(),
        "linear": {"coef": np.polyfit(x, y, 1).tolist()},
        "quadratic": {"coef": np.polyfit(x, y, 2).tolist()},
        "4pl": {"sse": float(((four_pl(p, x) - y) ** 2).sum()), "curve": four_pl(p, grid).tolist(),
                "bottom": p[0], "top": p[1], "ec50": float(np.exp(p[2])), "hill": p[3]},
    }
    out[name]["linear"]["r2"] = r2(y, np.polyval(out[name]["linear"]["coef"], x))
    out[name]["quadratic"]["r2"] = r2(y, np.polyval(out[name]["quadratic"]["coef"], x))
    out[name]["4pl"]["r2"] = r2(y, four_pl(p, x))

path = Path(__file__).with_name("scipy_reference.json")
path.write_text(json.dumps(out, indent=1) + "\n")
print({k: {m: round(v[m]["r2"], 5) for m in ("linear", "quadratic", "4pl")} for k, v in out.items()})
print({k: [round(v["4pl"][q], 3) for q in ("bottom", "top", "ec50", "hill")] for k, v in out.items()})
