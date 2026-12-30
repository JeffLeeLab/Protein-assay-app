import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, equationText, summarise } from "../../js/analysis.js";
import { ASSAYS } from "../../js/assays.js";
import { EXAMPLES } from "../../js/examples.js";
import { gelLoading, gelProblem } from "../../js/gel.js";
import { parseGrid, parseNumber } from "../../js/paste.js";

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

function fromExample(id, model, { blank = true } = {}) {
  const e = EXAMPLES[id];
  return {
    model,
    standards: Object.entries(e.standards)
      .map(([c, readings]) => ({ conc: Number(c), readings }))
      .filter((s) => blank || s.conc !== 0),
    samples: e.samples.map((readings, i) => ({
      name: `Sample ${i + 1}`, readings, dilution: e.dilution,
    })),
  };
}

// The workbooks leave the blank out of the fit. With a free intercept,
// subtracting it or not makes no difference to concentrations.
test("reproduces the Rapid Gold workbook (linear, blank not fitted)", () => {
  const r = analyse(fromExample("rapid-gold", "linear", { blank: false }));
  near(r.fit.params.slope, 0.0004930398471, 1e-12);
  near(r.fit.params.intercept - 0.422, 0.05512469791, 1e-9);
  near(r.fit.r2, 0.999322658, 1e-8);
  const expected = [2595.886133, 3796.600443, 2228.775845, 1223.786081, null,
    379.0267727, 792.7864337, 746.1370602, 911.4381012, 1298.830725];
  expected.forEach((v, i) =>
    v === null ? assert.equal(r.samples[i].conc, null) : near(r.samples[i].conc, v, 1e-5));
});

test("reproduces the Pierce 660 workbook (quadratic, blank not fitted)", () => {
  const r = analyse(fromExample("pierce-660", "quadratic", { blank: false }));
  near(r.fit.params.a, -1.2510578754747906e-7, 1e-16);
  near(r.fit.params.b, 0.0004802394910929724, 1e-13);
  near(r.fit.params.c, 0.1592103455441772, 1e-11);
  near(r.fit.r2, 0.9765751028919496, 1e-10);
  const expected = [1231.5969125, null, 1366.9477048, 667.2234557, null,
    345.7826543, 707.8091869, 843.5085327, 464.5106444, 307.0935500];
  expected.forEach((v, i) => {
    if (v !== null) near(r.samples[i].conc, v, 1e-5);
  });
  // The workbook reports 3838.67 here, which is just the peak of the parabola x 2.
  assert.equal(r.samples[1].conc, null);
  assert.equal(r.samples[1].status, "above-curve");
});

test("subtracting the blank does not change concentrations", () => {
  for (const id of ["rapid-gold", "pierce-660"]) {
    for (const model of ["linear", "quadratic", "4pl"]) {
      const input = fromExample(id, model);
      const shifted = structuredClone(input);
      for (const row of [...shifted.standards, ...shifted.samples]) {
        row.readings = row.readings.map((v) => v + 0.25);
      }
      const a = analyse(input).samples;
      const b = analyse(shifted).samples;
      a.forEach((s, i) =>
        s.conc === null ? assert.equal(b[i].conc, null) : near(b[i].conc / s.conc, 1, 1e-5));
    }
  }
});

test("a sample buffer blank corrects colour from the sample buffer", () => {
  for (const [id, model] of [["rapid-gold", "linear"], ["pierce-660", "4pl"]]) {
    const plain = fromExample(id, model);
    const coloured = structuredClone(plain);
    const blank = EXAMPLES[id].standards[0];
    for (const s of coloured.samples) s.readings = s.readings.map((v) => v + 0.1);
    coloured.sampleBlank = { readings: blank.map((v) => v + 0.1) };
    const a = analyse(plain);
    const b = analyse(coloured);
    a.samples.forEach((s, i) =>
      s.conc === null ? assert.equal(b.samples[i].conc, null) : near(b.samples[i].conc, s.conc, 1e-6));
    assert.deepEqual(b.standards, a.standards); // standards are untouched
    assert.deepEqual(b.fit.params, a.fit.params);
    assert.match(b.notes.join(), /sample buffer blank/);
  }
});

test("a sample buffer blank is refused without a standards blank", () => {
  const input = fromExample("rapid-gold", "linear", { blank: false });
  const without = analyse(input).samples;
  const r = analyse({ ...input, sampleBlank: { readings: [0.5, 0.5] } });
  assert.deepEqual(r.samples, without);
  assert.equal(r.bufferBlank, null);
  assert.match(r.warnings.join(), /not being used/);
});

test("an empty or excluded sample buffer blank changes nothing", () => {
  const input = fromExample("rapid-gold", "linear");
  const plain = analyse(input).samples;
  for (const sampleBlank of [{ readings: [null, null] }, { readings: [0.9, null], excluded: [true, false] }]) {
    assert.deepEqual(analyse({ ...input, sampleBlank }).samples, plain);
  }
});

test("4PL reads the lowest Rapid Gold standard back better than a straight line", () => {
  const low = (model) =>
    analyse(fromExample("rapid-gold", model)).standards.find((s) => s.conc === 125).recovery;
  assert.ok(low("linear") < 50);
  assert.ok(low("4pl") > 80 && low("4pl") < 120);
});

test("empty and excluded readings are missing, not zero", () => {
  assert.deepEqual(summarise([null, null]), { n: 0, mean: null, sd: null, cv: null });
  assert.equal(summarise([1, null, 3]).mean, 2);
  assert.equal(summarise([1, 100, 3], [false, true, false]).mean, 2);
  assert.equal(summarise([2]).sd, null);
  const input = fromExample("rapid-gold", "4pl");
  input.samples[0].excluded = [true, true];
  assert.equal(analyse(input).samples[0].status, "empty");
});

test("range is judged before the dilution factor is applied", () => {
  const input = fromExample("rapid-gold", "4pl");
  input.samples[5].dilution = 100;
  const s = analyse(input).samples[5];
  assert.equal(s.status, "ok");
  assert.ok(s.conc > 10000);
  near(s.conc, s.assayConc * 100, 1e-9);
});

test("a missing dilution factor gives no final concentration", () => {
  const input = fromExample("rapid-gold", "4pl");
  input.samples[0].dilution = null;
  const s = analyse(input).samples[0];
  assert.equal(s.conc, null);
  assert.equal(s.status, "bad-dilution");
});

test("extrapolated samples keep their value and are flagged", () => {
  const input = fromExample("pierce-660", "4pl");
  input.samples = [
    { name: "low", readings: [0.16], dilution: 1 },
    { name: "high", readings: [0.65], dilution: 1 },
  ];
  const [low, high] = analyse(input).samples;
  assert.equal(low.status, "below");
  assert.ok(low.conc > 0 && low.conc < 125);
  assert.equal(high.status, "above");
  assert.ok(high.conc > 2000);
});

test("warns about poor standards, missing blank and an undefined plateau", () => {
  const p660 = analyse(fromExample("pierce-660", "quadratic")).warnings.join("\n");
  assert.match(p660, /R² is 0\.98/);
  assert.match(p660, /peaks at/);
  assert.match(p660, /CV: .*750/);
  const noBlank = analyse(fromExample("rapid-gold", "linear", { blank: false })).notes.join("\n");
  assert.match(noBlank, /No blank/);
  assert.match(analyse(fromExample("rapid-gold", "4pl")).notes.join("\n"), /do not level off/);
});

test("nothing entered gives no curve and no errors", () => {
  const r = analyse({ model: "4pl", standards: [], samples: [{ name: "a", readings: [1], dilution: 1 }] });
  assert.equal(r.fit, null);
  assert.equal(r.samples[0].status, "no-curve");
});

test("equations are readable", () => {
  assert.equal(equationText({ model: "linear", params: { slope: 0.5, intercept: -0.1 } }), "y = 0.5x - 0.1");
  assert.equal(
    equationText({ model: "quadratic", params: { a: -1.25e-7, b: 0.00048, c: 0.0182 } }),
    "y = -1.250e-7x² + 4.800e-4x + 0.0182",
  );
});

test("the 4PL equation gives the fitted value", () => {
  const { fit } = analyse(fromExample("pierce-660", "4pl"));
  const text = equationText(fit);
  assert.doesNotMatch(text, /- -/);
  const x = 1000;
  const [, bottom, span, ec50, hill] = text.match(/^y = (\S+) \+ (\S+) \/ \(1 \+ \((\S+) \/ x\)\^(\S+)\)$/).map(Number);
  near(bottom + span / (1 + (ec50 / x) ** hill), fit.predict(x), 1e-3);
});

test("gel loading volumes add up", () => {
  const o = { targetUg: 20, finalUl: 20, strength: 4 };
  const v = gelLoading(4000, o);
  near(v.sample, 5, 1e-12);
  near(v.buffer, 5, 1e-12);
  near(v.water, 10, 1e-12);
  const dilute = gelLoading(1000, o);
  assert.equal(dilute.status, "too-dilute");
  assert.equal(dilute.sample, null);
  near(dilute.maxUg, 15, 1e-12);
  assert.equal(gelLoading(4000 / 3, o).status, "ok"); // exactly fills the lane
  assert.equal(gelLoading(null, o), null);
});

test("DTT takes up room in the lane", () => {
  const o = { targetUg: 20, finalUl: 20, strength: 4, dttStockM: 1, dttMm: 100 };
  const v = gelLoading(4000, o);
  near(v.dtt, 2, 1e-12);
  near(v.water, 8, 1e-12);
  near(v.sample + v.buffer + v.dtt + v.water, 20, 1e-12);
  near(gelLoading(4000, { ...o, dttStockM: 0.5, dttMm: 50 }).dtt, 2, 1e-12);
  // 14 µL of sample fits without DTT, but not with it.
  const conc = 20000 / 14;
  assert.equal(gelLoading(conc, { ...o, dttMm: 0 }).status, "ok");
  assert.equal(gelLoading(conc, o).status, "too-dilute");
  near(gelLoading(1000, o).maxUg, 13, 1e-12);
  assert.equal(gelLoading(4000, { ...o, dttMm: 0, dttStockM: null }).dtt, 0); // stock not needed
});

test("unusable gel settings are explained", () => {
  const o = { targetUg: 20, finalUl: 20, strength: 4, dttStockM: 1, dttMm: 100 };
  assert.equal(gelProblem(o), null);
  for (const [bad, message] of [
    [{ targetUg: null }, /protein amount/], [{ dttMm: NaN }, /or 0 for no DTT/], [{ dttMm: -5 }, /or 0 for no DTT/],
    [{ dttStockM: 0 }, /stock concentration/], [{ dttStockM: null }, /stock concentration/],
    [{ dttMm: 750 }, /no room/], [{ dttMm: 900 }, /no room/],
  ]) {
    assert.match(gelProblem({ ...o, ...bad }), message);
    assert.equal(gelLoading(4000, { ...o, ...bad }), null);
  }
});

test("cells and pasted blocks are parsed", () => {
  assert.equal(parseNumber(" 0.493 "), 0.493);
  assert.equal(parseNumber("0,493"), 0.493);
  assert.equal(parseNumber(""), null);
  assert.ok(Number.isNaN(parseNumber("OVRFLW")));
  assert.ok(Number.isNaN(parseNumber("1.2.3")));
  assert.deepEqual(parseGrid("0.1\t0.2\r\n\t0.4\r\n"), [["0.1", "0.2"], ["", "0.4"]]);
  assert.deepEqual(parseGrid("Sample 1\nWT brain"), [["Sample 1"], ["WT brain"]]);
  assert.deepEqual(parseGrid("0.1 0.2"), [["0.1", "0.2"]]);
});

test("assay definitions are complete", () => {
  for (const a of ASSAYS) {
    assert.deepEqual(a.series.map((s) => s.id), ["standard", "dilution-free"]);
    for (const s of a.series) assert.ok(s.concentrations.every((c) => c > 0));
    for (const d of a.docs) assert.match(d.url, /^https:\/\/assets\.thermofisher\.com\//);
    const e = EXAMPLES[a.id];
    if (e) {
      const series = a.series.find((s) => s.id === e.series);
      const concs = Object.keys(e.standards).map(Number).filter(Boolean);
      assert.deepEqual([...series.concentrations].sort((x, y) => x - y), concs);
    }
  }
});
