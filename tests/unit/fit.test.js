import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitModel, fitWithFallback, minPoints } from "../../js/fit.js";

const close = (a, b, rel = 1e-6, msg) =>
  assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-9), `${msg ?? ""} ${a} vs ${b}`);

const reference = JSON.parse(
  readFileSync(new URL("../reference/scipy_reference.json", import.meta.url)),
);

for (const [name, ref] of Object.entries(reference)) {
  test(`matches SciPy: ${name}`, () => {
    const lin = fitModel("linear", ref.x, ref.y);
    close(lin.params.slope, ref.linear.coef[0]);
    close(lin.params.intercept, ref.linear.coef[1]);
    close(lin.r2, ref.linear.r2);

    const quad = fitModel("quadratic", ref.x, ref.y);
    close(quad.params.a, ref.quadratic.coef[0]);
    close(quad.params.b, ref.quadratic.coef[1]);
    close(quad.params.c, ref.quadratic.coef[2], 1e-5);
    close(quad.r2, ref.quadratic.r2);

    const fpl = fitModel("4pl", ref.x, ref.y);
    close(fpl.r2, ref["4pl"].r2);
    ref.grid.forEach((x, i) => close(fpl.predict(x), ref["4pl"].curve[i], 1e-5, `at ${x}`));
  });

  test(`invert undoes predict: ${name}`, () => {
    for (const model of ["linear", "quadratic", "4pl"]) {
      const fit = fitModel(model, ref.x, ref.y);
      for (const x of ref.grid) {
        if (fit.peak && x > fit.peak) continue;
        close(fit.invert(fit.predict(x)).conc, x, 1e-6, model);
      }
    }
  });
}

test("quadratic gives no concentration above its peak, and never clamps to it", () => {
  const { x, y } = reference["pierce 660"];
  const fit = fitModel("quadratic", x, y);
  const top = fit.predict(fit.peak);
  assert.deepEqual(fit.invert(top + 0.001), { conc: null, reason: "above" });
  assert.ok(fit.invert(top - 0.001).conc < fit.peak);
});

test("quadratic with a = 0 behaves as a straight line", () => {
  const x = [0, 1, 2, 3, 4];
  const fit = fitModel("quadratic", x, x.map((v) => 2 * v + 1));
  close(fit.invert(6).conc, 2.5);
});

test("4PL gives no value outside its plateaus", () => {
  const { x, y } = reference["synthetic sigmoid"];
  const fit = fitModel("4pl", x, y);
  assert.equal(fit.invert(fit.params.top).reason, "above");
  assert.equal(fit.invert(fit.params.bottom - 0.01).reason, "below");
});

test("negative concentrations are not reported", () => {
  const fit = fitModel("linear", [0, 1, 2], [0.1, 1.1, 2.1]);
  assert.deepEqual(fit.invert(0), { conc: null, reason: "below" });
});

test("falls back and says why", () => {
  assert.equal(minPoints("4pl"), 5);
  const four = fitWithFallback("4pl", [0, 1, 2, 3], [0, 1, 1.9, 2.7]);
  assert.equal(four.fit.model, "quadratic");
  assert.match(four.notice, /at least 5/);
  const three = fitWithFallback("4pl", [0, 1, 2], [0, 1, 1.9]);
  assert.equal(three.fit.model, "linear");
  const two = fitWithFallback("linear", [0, 1], [0, 1]);
  assert.equal(two.fit, null);
  assert.match(two.notice, /at least 3/);
});

test("standards that fall or stay flat give no curve", () => {
  const x = [0, 1, 2, 3, 4, 5];
  assert.equal(fitWithFallback("4pl", x, x.map((v) => 5 - v)).fit, null);
  assert.equal(fitWithFallback("4pl", x, x.map(() => 1)).fit, null);
});
