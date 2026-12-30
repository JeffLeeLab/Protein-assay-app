// Turns raw readings into a standard curve and sample concentrations.
// Rules: docs/plans/v1.md, "Calculation rules".

import { fitWithFallback, MODELS } from "./fit.js";

export const LIMITS = { r2: 0.99, recovery: [80, 120], cv: 10 };

/** Mean, sample SD and CV of the readings that are present and not excluded. */
export function summarise(readings, excluded = []) {
  const used = readings.filter((v, i) => Number.isFinite(v) && !excluded[i]);
  const n = used.length;
  if (n === 0) return { n, mean: null, sd: null, cv: null };
  const mean = used.reduce((s, v) => s + v, 0) / n;
  if (n === 1) return { n, mean, sd: null, cv: null };
  const sd = Math.sqrt(used.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  return { n, mean, sd, cv: mean > 0 ? (sd / mean) * 100 : null };
}

/**
 * @param {object} input
 * @param {string} input.model            "linear" | "quadratic" | "4pl"
 * @param {{conc:number|null, readings:(number|null)[], excluded?:boolean[]}[]} input.standards
 *        A concentration of 0 is the blank.
 * @param {{name:string, readings:(number|null)[], excluded?:boolean[], dilution:number|null}[]} input.samples
 * @param {{readings:(number|null)[], excluded?:boolean[]}} [input.sampleBlank]
 *        Optional blank in the samples' own buffer. Subtracted from samples only,
 *        in place of the standards' blank.
 */
export function analyse({ model, standards, samples, sampleBlank }) {
  const rows = standards.map((s) => ({ conc: s.conc, ...summarise(s.readings, s.excluded) }));

  const blankRow = summarise(
    standards.filter((s) => s.conc === 0).flatMap((s) => s.readings),
    standards.filter((s) => s.conc === 0).flatMap((s) => s.readings.map((_, i) => !!s.excluded?.[i])),
  );
  const blank = blankRow.mean;
  const net = (mean) => (mean === null ? null : mean - (blank ?? 0));

  // Without a standards blank the curve still contains the reagent's own colour,
  // so removing it from the samples alone would make them read far too low.
  const bufferRow = summarise(sampleBlank?.readings ?? [], sampleBlank?.excluded);
  const bufferIgnored = bufferRow.n > 0 && blank === null;
  const bufferBlank = bufferIgnored ? null : bufferRow.mean;
  const sampleNet = (mean) => (mean === null ? null : mean - (bufferBlank ?? blank ?? 0));

  const used = rows.filter((r) => r.n > 0 && Number.isFinite(r.conc) && r.conc >= 0);
  const { fit, notice } = fitWithFallback(
    model,
    used.map((r) => r.conc),
    used.map((r) => net(r.mean)),
  );

  const nonZero = used.map((r) => r.conc).filter((c) => c > 0);
  const range = nonZero.length ? [Math.min(...nonZero), Math.max(...nonZero)] : null;

  const standardResults = rows.map((r) => {
    const out = { ...r, net: net(r.mean), readBack: null, recovery: null };
    if (fit && r.n > 0 && r.conc > 0) {
      out.readBack = fit.invert(out.net).conc;
      out.recovery = out.readBack === null ? null : (out.readBack / r.conc) * 100;
    }
    return out;
  });

  const sampleResults = samples.map((s) => {
    const stats = summarise(s.readings, s.excluded);
    const out = {
      name: s.name, dilution: s.dilution, ...stats,
      net: sampleNet(stats.mean), assayConc: null, conc: null, status: "empty",
    };
    if (stats.n === 0) return out;
    if (!fit) return { ...out, status: "no-curve" };
    const { conc, reason } = fit.invert(out.net);
    if (conc === null) return { ...out, status: reason === "above" ? "above-curve" : "below-curve" };
    out.assayConc = conc;
    out.status = conc < range[0] ? "below" : conc > range[1] ? "above" : "ok";
    if (s.dilution > 0) out.conc = conc * s.dilution;
    else out.status = "bad-dilution";
    return out;
  });

  return {
    fit, blank, bufferBlank, range,
    requestedModel: model,
    fitNotice: notice && (fit ? `${notice} Using ${MODELS[fit.model].label.toLowerCase()} instead.` : notice),
    standards: standardResults,
    samples: sampleResults,
    notes: fit ? curveNotes(fit, blankRow, bufferBlank) : [],
    warnings: fit ? [...bufferWarnings(bufferRow, bufferIgnored), ...curveWarnings(fit, standardResults, range)] : [],
  };
}

// Worth knowing, but nothing is wrong.
function curveNotes(fit, blankRow, bufferBlank) {
  const out = [];
  if (bufferBlank !== null) {
    out.push(
      `Samples have the sample buffer blank (${bufferBlank.toFixed(3)}) subtracted; standards have their own blank (${blankRow.mean.toFixed(3)}) subtracted.`,
    );
  }
  if (fit.plateauUndefined) {
    out.push(
      "These standards do not level off, so the 4PL plateau and EC50 are not measured values. Concentrations within the standard range are unaffected.",
    );
  }
  if (blankRow.n === 0) {
    out.push(
      "No blank readings, so nothing was subtracted. Concentrations are still valid as long as standards and samples were read the same way.",
    );
  }
  return out;
}

function bufferWarnings(row, ignored) {
  const out = [];
  if (ignored) {
    out.push("The sample buffer blank is not being used: it also needs a blank (0 µg/mL) among the standards.");
  }
  if (row.cv > LIMITS.cv) out.push(`Sample buffer blank replicates differ by more than ${LIMITS.cv}% CV.`);
  return out;
}

function curveWarnings(fit, standards, range) {
  const out = [];
  if (fit.r2 < LIMITS.r2) out.push(`R² is ${fit.r2.toFixed(4)}, below ${LIMITS.r2}. Check the standards.`);
  if (fit.peak && fit.peak < range[1]) {
    out.push(
      `The quadratic peaks at ${Math.round(fit.peak)} µg/mL, below your highest standard, so readings near the top cannot be converted. Try 4PL.`,
    );
  }
  const bad = standards.filter(
    (s) => s.n > 0 && s.conc > 0 && !(s.recovery >= LIMITS.recovery[0] && s.recovery <= LIMITS.recovery[1]),
  );
  if (bad.length) {
    out.push(
      `Read back more than 20% from the true value: ${bad.map((s) => s.conc).join(", ")} µg/mL. Samples near ${bad.length > 1 ? "these concentrations" : "this concentration"} are less reliable.`,
    );
  }
  const noisy = standards.filter((s) => s.cv > LIMITS.cv);
  if (noisy.length) {
    out.push(`Replicates differ by more than ${LIMITS.cv}% CV: ${noisy.map((s) => (s.conc === 0 ? "blank" : s.conc)).join(", ")}${noisy.some((s) => s.conc) ? " µg/mL" : ""}.`);
  }
  return out;
}

export const STATUS_TEXT = {
  ok: "In range",
  below: "Below range",
  above: "Above range",
  "below-curve": "Below curve, no value",
  "above-curve": "Above curve, no value",
  "no-curve": "No standard curve",
  "bad-dilution": "Check dilution factor",
  empty: "",
};

export function equationText({ model, params: p }) {
  const n = (v) => {
    const a = Math.abs(v);
    return a !== 0 && (a < 1e-3 || a >= 1e5) ? v.toExponential(3) : String(Number(v.toPrecision(4)));
  };
  const plus = (v) => (v < 0 ? `- ${n(-v)}` : `+ ${n(v)}`);
  if (model === "linear") return `y = ${n(p.slope)}x ${plus(p.intercept)}`;
  if (model === "quadratic") return `y = ${n(p.a)}x² ${plus(p.b)}x ${plus(p.c)}`;
  return `y = ${n(p.bottom)} + ${n(p.top - p.bottom)} / (1 + (${n(p.ec50)} / x)^${n(p.hill)})`;
}
