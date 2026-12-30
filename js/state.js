// App state: exactly what the user typed, kept as text, one entry per assay.
// Saved in localStorage only; nothing is sent anywhere.

import { ASSAYS } from "./assays.js";
import { EXAMPLES } from "./examples.js";
import { parseNumber } from "./paste.js";
import { APP_VERSION } from "./version.js";

const KEY = "protein-assay-app:v1";
export const MAX_REPLICATES = 3;
const DEFAULT_SAMPLES = 10;

const three = (v) => Array.from({ length: MAX_REPLICATES }, (_, i) => (Array.isArray(v) ? v[i] : v));

export const newStandard = (conc = "") => ({ conc: String(conc), r: three(""), x: three(false) });
export const newSample = () => ({ name: "", r: three(""), x: three(false), df: "1" });

/** Optional blank in the samples' own buffer. */
export const newBuffer = () => ({ r: three(""), x: three(false) });

export function newAssayState(assay) {
  const standards = {};
  for (const s of assay.series) {
    standards[s.id] = [0, ...[...s.concentrations].sort((a, b) => a - b)].map(newStandard);
  }
  return {
    series: assay.defaultSeries ?? assay.series[0].id,
    model: assay.defaultModel,
    stdReps: 2,
    sampleReps: 2,
    standards,
    samples: Array.from({ length: DEFAULT_SAMPLES }, newSample),
    buffer: newBuffer(),
    gel: { targetUg: "20", finalUl: "20", strength: 4, dttStockM: "1", dttMm: "100" },
  };
}

export function exampleState(assay) {
  const e = EXAMPLES[assay.id];
  const s = newAssayState(assay);
  const text = (values) => three(values.map((v) => String(v))).map((v) => v ?? "");
  s.series = e.series;
  s.stdReps = s.sampleReps = e.replicates;
  s.standards[e.series] = Object.entries(e.standards).map(([c, v]) => ({ ...newStandard(c), r: text(v) }));
  s.samples = e.samples.map((v) => ({ ...newSample(), r: text(v), df: String(e.dilution) }));
  return s;
}

export function load() {
  const state = { version: APP_VERSION, tab: ASSAYS[0].id, assays: {} };
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY));
  } catch {
    // Storage blocked or damaged: start fresh.
  }
  for (const a of ASSAYS) {
    const fresh = newAssayState(a);
    const old = saved?.assays?.[a.id] && {
      ...fresh, ...saved.assays[a.id],
      gel: { ...fresh.gel, ...saved.assays[a.id].gel },
    };
    // After an update, assays with nothing entered pick up the new defaults.
    const outdated = saved?.version !== APP_VERSION;
    state.assays[a.id] = isUsable(old, fresh) && (hasReadings(old) || !outdated) ? old : fresh;
  }
  if (ASSAYS.some((a) => a.id === saved?.tab)) state.tab = saved.tab;
  return state;
}

function isUsable(s, fresh) {
  const row = (r) => Array.isArray(r?.r) && r.r.length === MAX_REPLICATES && Array.isArray(r.x);
  return !!s && ["linear", "quadratic", "4pl"].includes(s.model) &&
    [1, 2, 3].includes(s.stdReps) && [1, 2, 3].includes(s.sampleReps) && !!s.gel &&
    Object.keys(fresh.standards).every((k) => Array.isArray(s.standards?.[k]) && s.standards[k].every(row)) &&
    s.series in fresh.standards && Array.isArray(s.samples) && s.samples.every(row) && row(s.buffer);
}

/** Returns false when the browser refuses storage. */
export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export const sampleName = (sample, i) => sample.name.trim() || `Sample ${i + 1}`;

export const hasReadings = (s) =>
  [...Object.values(s.standards).flat(), ...s.samples, s.buffer].some((row) => row.r.some((v) => v.trim() !== ""));

/** Convert typed text to the numbers analyse() expects. Unreadable cells count as missing. */
export function toInput(s) {
  let invalid = 0;
  const number = (t) => {
    const v = parseNumber(t);
    if (Number.isNaN(v)) invalid++;
    return Number.isFinite(v) ? v : null;
  };
  const standards = s.standards[s.series].map((row) => ({
    conc: number(row.conc),
    readings: row.r.slice(0, s.stdReps).map(number),
    excluded: row.x.slice(0, s.stdReps),
  }));
  const samples = s.samples.map((row, i) => ({
    name: sampleName(row, i),
    readings: row.r.slice(0, s.sampleReps).map(number),
    excluded: row.x.slice(0, s.sampleReps),
    dilution: number(row.df),
  }));
  const sampleBlank = {
    readings: s.buffer.r.slice(0, s.sampleReps).map(number),
    excluded: s.buffer.x.slice(0, s.sampleReps),
  };
  return { input: { model: s.model, standards, samples, sampleBlank }, invalid };
}
