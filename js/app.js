// User interface. State holds the typed text; refresh() recalculates everything
// from it after each change. Tables are rebuilt only when their shape changes,
// so typing never loses focus.

import { readSetupLink } from "./ai-key.js";
import { openImagePanel } from "./ai-panel.js";
import { analyse, equationText, LIMITS, STATUS_TEXT } from "./analysis.js";
import { ASSAYS, assayById } from "./assays.js";
import { buildChart, chartToSvg, formatNumber } from "./chart.js";
import { h } from "./dom.js";
import { EXAMPLES } from "./examples.js";
import { downloadCsv, downloadPdf, downloadXlsx } from "./export.js";
import { MODELS } from "./fit.js";
import { BUFFER_STRENGTHS, gelLoading, gelProblem } from "./gel.js";
import { parseGrid, parseNumber } from "./paste.js";
import {
  exampleState, hasReadings, load, MAX_REPLICATES, newAssayState, newSample, newStandard,
  sampleName, save, toInput,
} from "./state.js";
import { APP_VERSION } from "./version.js";

const state = load();
let report = null; // everything the exports need; null when there is no curve
let ui = {}; // elements that refresh() updates

const assay = () => assayById(state.tab);
const current = () => state.assays[state.tab];
const series = () => assay().series.find((s) => s.id === current().series);
// "buffer" is the single optional row at the top of the samples table.
const rowsOf = (table) => {
  if (table === "standards") return current().standards[current().series];
  return table === "buffer" ? [current().buffer] : current().samples;
};
const repsOf = (table) => (table === "standards" ? current().stdReps : current().sampleReps);

const fmt = (v, digits) => (v === null || v === undefined ? "" : formatNumber(v.toFixed(digits)));
const fmtConc = (v) => (v === null ? "" : fmt(v, v >= 100 ? 0 : 1));

// ---- Layout ----

function render() {
  document.title = `${assay().tab} | Protein Assay Calculator`;
  document.getElementById("tabs").replaceChildren(
    ...ASSAYS.map((a) =>
      h("button", {
        className: `btn${a.id === state.tab ? " primary" : ""}`,
        "aria-current": a.id === state.tab ? "page" : null,
        onclick: () => {
          state.tab = a.id;
          render();
        },
      }, a.tab)),
  );
  document.getElementById("sidebar").replaceChildren(sidebar());

  ui = {
    message: h("p", { className: "note", role: "status", hidden: true }),
    standards: h("div", { className: "scroll" }),
    samples: h("div", { className: "scroll" }),
    curve: h("section", { "aria-label": "Standard curve" }),
    results: h("div"),
    gel: h("div"),
    downloads: [],
  };
  const button = (label, run, primary) => {
    const b = h("button", { className: `btn${primary ? " primary" : ""}`, onclick: () => download(b, run) }, label);
    ui.downloads.push(b);
    return b;
  };

  document.getElementById("content").replaceChildren(
    h("div", { className: "head" },
      h("h1", {}, assay().name),
      h("p", { className: "muted" }, `Read at ${assay().wavelength} nm. Enter raw absorbances; the blank is subtracted for you.`),
      h("div", { className: "row" },
        h("button", { className: "btn", onclick: fillFromImage }, "Fill from image"),
        EXAMPLES[assay().id] && h("button", { className: "btn", onclick: loadExample }, "Load example"),
        h("button", { className: "btn", onclick: clearAll }, "Clear this assay")),
      ui.message),
    h("div", { className: "pair" },
      h("section", {},
        h("h2", {}, "Standards"),
        h("p", { className: "muted small" },
          "Type or paste from Excel. A concentration of 0 is the blank: the diluent with no protein."),
        ui.standards,
        h("div", { className: "row" },
          h("button", { className: "btn", onclick: () => addRow("standards") }, "Add standard"),
          h("button", {
            className: "btn",
            title: "Use this if your readings run from the highest standard to the lowest",
            onclick: flipStandards,
          }, "Reverse row order"))),
      ui.curve),
    h("section", {},
      h("h2", {}, "Samples"),
      h("p", { className: "muted small" },
        "Dilution factor: enter 5 if the sample was diluted 1 in 5 before the assay. Use × on a reading, or Alt+X, to leave it out; use it again to bring it back."),
      h("p", { className: "muted small" },
        "Sample buffer blank: fill this in only if your sample buffer differs from the standards' diluent. It is subtracted from samples in place of the standards' blank. Dilute the buffer the same way as the samples."),
      ui.samples,
      h("div", { className: "row" },
        h("button", { className: "btn", onclick: () => addRow("samples") }, "Add sample"),
        h("button", { className: "btn", onclick: () => addRow("samples", 10) }, "Add 10"))),
    h("section", {},
      h("h2", {}, "Results"),
      ui.results,
      h("div", { className: "row" },
        button("Download Excel", downloadXlsx, true),
        button("Download CSV", downloadCsv),
        button("Download plot (PDF)", downloadPdf))),
    h("section", {},
      h("h2", {}, "Gel loading"),
      ...gelInputs(),
      ui.gel),
  );
  drawTable("standards");
  drawTable("samples");
  refresh();
}

function sidebar() {
  const s = current();
  const a = assay();
  const radios = (legend, name, options, value, set, stacked) =>
    h("fieldset", {},
      h("legend", {}, legend),
      h("div", { className: stacked ? "stack radios" : "radios" },
        options.map(([v, label]) =>
          h("label", {}, h("input", { type: "radio", name, checked: v === value, onchange: () => set(v) }), label))));
  const reps = [1, 2, 3].map((n) => [n, String(n)]);

  return h("div", {},
    h("div", {}, h("h2", {}, a.tab), h("p", { className: "muted small" }, `Protein Assay Calculator v${APP_VERSION}`)),
    h("div", {},
      radios("Standard series", "series", a.series.map((x) => [x.id, x.label]), s.series, (v) => {
        s.series = v;
        render();
      }, true),
      h("p", { className: "muted small" }, series().detail)),
    radios("Replicates: standards", "stdReps", reps, s.stdReps, (v) => {
      s.stdReps = v;
      drawTable("standards");
      refresh();
    }),
    radios("Replicates: samples", "sampleReps", reps, s.sampleReps, (v) => {
      s.sampleReps = v;
      drawTable("samples");
      refresh();
    }),
    h("div", {},
      h("label", { className: "label", htmlFor: "model" }, "Curve fit"),
      h("select", {
        id: "model",
        onchange: (e) => {
          s.model = e.target.value;
          refresh();
        },
      }, Object.entries(MODELS).map(([id, m]) =>
        h("option", { value: id, selected: id === s.model }, m.label + (id === a.defaultModel ? " (default)" : "")))),
      h("p", { className: "muted small" }, a.fitNote)),
    h("hr"),
    h("div", {}, "Manufacturer's guides",
      h("ul", { className: "small" }, a.docs.map((d) =>
        h("li", {}, h("a", { href: d.url, target: "_blank", rel: "noopener" }, `${d.label} (PDF)`))))),
    h("p", { className: "muted small" },
      "Readings stay in this browser and are remembered until you clear them. The one exception is Fill from image, which sends the images you choose to DeepSeek. On a shared computer, clear your readings when you finish."));
}

// ---- Entry tables ----

const HEADERS = { conc: "BSA (µg/mL)", name: "Sample", df: "Dilution factor" };

function columnsOf(table) {
  const reps = Array.from({ length: repsOf(table) }, (_, i) => `r${i}`);
  if (table === "buffer") return reps;
  return table === "standards" ? ["conc", ...reps] : ["name", ...reps, "df"];
}

function drawTable(table) {
  const cols = columnsOf(table);
  const calc = table === "standards"
    ? [["Mean minus blank", "net"], ["CV %", "cv"], ["Reads back as", "readBack"], ["% of true", "recovery"]]
    : [];
  // Three replicates need more room before the plot can sit alongside.
  if (table === "standards") ui[table].closest(".pair").classList.toggle("roomy", repsOf(table) === 3);
  ui[table].replaceChildren(
    h("table", {},
      h("thead", {}, h("tr", {},
        cols.map((c) => h("th", { scope: "col" }, HEADERS[c] ?? `Rep ${Number(c[1]) + 1}`)),
        calc.map(([label]) => h("th", { scope: "col", className: "num" }, label)),
        h("th", { className: "tight", "aria-label": "Remove" }))),
      h("tbody", {}, table === "samples" && bufferRow(), rowsOf(table).map((row, i) =>
        h("tr", {},
          cols.map((c) => inputCell(table, row, i, c)),
          calc.map(([, key]) => h("td", { className: "num calc", dataset: { out: `${key}-${i}` } })),
          h("td", { className: "tight" },
            h("button", {
              className: "remove", tabIndex: -1, title: "Remove row",
              "aria-label": `Remove ${table === "standards" ? `standard ${row.conc}` : sampleName(row, i)}`,
              onclick: () => {
                rowsOf(table).splice(i, 1);
                drawTable(table);
                refresh();
              },
            }, "✕")))))),
  );
}

const bufferRow = () =>
  h("tr", { className: "buffer" },
    h("th", { scope: "row" }, "Sample buffer blank (optional)"),
    columnsOf("buffer").map((c) => inputCell("buffer", current().buffer, 0, c)),
    h("td", { colSpan: 2 }));

const getCell = (row, col) => (col[0] === "r" && col.length === 2 ? row.r[col[1]] : row[col]);
function setCell(row, col, value) {
  if (col[0] === "r" && col.length === 2) row.r[col[1]] = value;
  else row[col] = value;
}

function inputCell(table, row, i, col) {
  const reading = col[0] === "r" && col.length === 2;
  const what = {
    standards: () => `Standard ${row.conc || i + 1}`,
    samples: () => sampleName(row, i),
    buffer: () => "Sample buffer blank",
  }[table]();
  const td = h("td", { className: `cell${reading ? " reading" : ""}${col === "name" ? " name" : ""}` });
  const input = h("input", {
    type: "text",
    inputMode: col === "name" ? "text" : "decimal",
    autocomplete: "off",
    spellcheck: false,
    value: getCell(row, col),
    placeholder: col === "name" ? `Sample ${i + 1}` : "",
    "aria-label": `${what}, ${reading ? `replicate ${Number(col[1]) + 1}` : (HEADERS[col] ?? col)}`,
    dataset: { table, row: i, col },
    oninput: () => {
      setCell(row, col, input.value);
      mark();
      refresh();
    },
    onkeydown: onCellKey,
    onpaste: onCellPaste,
  });
  td.append(input);

  let toggle = null;
  if (reading) {
    toggle = h("button", {
      className: "toggle", tabIndex: -1, type: "button",
      onclick: () => {
        row.x[col[1]] = !row.x[col[1]];
        mark();
        refresh();
      },
    });
    td.append(toggle);
  }
  const tag = col === "conc" ? td.appendChild(h("span", { className: "tag" }, "blank")) : null;

  // Appearance that depends only on this cell.
  function mark() {
    const value = col === "name" ? 0 : parseNumber(input.value);
    td.classList.toggle("invalid", Number.isNaN(value));
    if (tag) tag.hidden = value !== 0;
    if (!toggle) return;
    const excluded = !!row.x[col[1]];
    td.classList.toggle("excluded", excluded);
    toggle.hidden = input.value.trim() === "" && !excluded;
    toggle.textContent = excluded ? "↺" : "×";
    toggle.title = excluded ? "Include this reading" : "Exclude this reading";
    toggle.setAttribute("aria-label", `${toggle.title}: ${input.getAttribute("aria-label")}`);
  }
  mark();
  return td;
}

const cellAt = (table, row, col) =>
  document.querySelector(`input[data-table="${table}"][data-row="${row}"][data-col="${col}"]`);

function onCellKey(e) {
  const { table, row, col } = e.target.dataset;
  if (e.altKey && e.code === "KeyX") {
    e.preventDefault();
    e.target.parentElement.querySelector(".toggle:not([hidden])")?.click();
    return;
  }
  const step = { Enter: e.shiftKey ? -1 : 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  let next = cellAt(table, Number(row) + step, col);
  if (!next && table === "buffer" && step > 0) next = cellAt("samples", 0, col);
  if (!next && table === "samples" && step < 0) next = cellAt("buffer", 0, col);
  next?.focus();
  next?.select();
}

function onCellPaste(e) {
  const grid = parseGrid(e.clipboardData.getData("text/plain"));
  if (grid.length === 1 && grid[0].length === 1) return; // one value: paste as normal
  e.preventDefault();
  const { table, row, col } = e.target.dataset;
  if (table === "buffer" && grid.length > 1) {
    say("Nothing was pasted: the sample buffer blank is a single row. Paste samples into the rows below it.");
    return;
  }
  const cols = columnsOf(table);
  const start = cols.indexOf(col);
  // Readings must never spill into the dilution column, so it is pasted on its own.
  const target = col === "df" ? ["df"] : cols.slice(start).filter((c) => c !== "df");
  const width = Math.max(...grid.map((r) => r.length));
  if (width > target.length) {
    const canGrow = col !== "df" && width - target.length <= MAX_REPLICATES - repsOf(table);
    say(
      `Nothing was pasted: the block is ${width} columns wide, but only ${target.length} fit from that cell. ` +
        (canGrow ? "Set more replicates in the sidebar, then paste again." : "Paste names and readings only; paste dilution factors separately into their own column."),
    );
    return;
  }
  const rows = rowsOf(table);
  grid.forEach((values, i) => {
    const at = Number(row) + i;
    if (!rows[at]) rows[at] = table === "standards" ? newStandard() : newSample();
    values.forEach((v, j) => {
      setCell(rows[at], target[j], v);
      if (target[j][0] === "r") rows[at].x[target[j][1]] = false;
    });
  });
  say(null);
  drawTable(table === "buffer" ? "samples" : table);
  refresh();
  cellAt(table, row, col)?.focus();
}

function addRow(table, n = 1) {
  const rows = rowsOf(table);
  const first = rows.length;
  for (let i = 0; i < n; i++) rows.push(table === "standards" ? newStandard() : newSample());
  drawTable(table);
  refresh();
  cellAt(table, first, columnsOf(table)[0])?.focus();
}

function flipStandards() {
  rowsOf("standards").reverse();
  drawTable("standards");
  refresh();
}

function fillFromImage() {
  const id = state.tab;
  const before = current();
  openImagePanel({
    assay: assay(),
    state: before,
    onAccept: (next, summary) => {
      state.assays[id] = next;
      render();
      say(`${summary} `, h("button", {
        className: "btn",
        onclick: () => {
          state.assays[id] = before;
          render();
        },
      }, "Undo"));
    },
  });
}

function loadExample() {
  if (hasReadings(current()) && !confirm(`Replace your ${assay().tab} readings with the example?`)) return;
  state.assays[state.tab] = exampleState(assay());
  render();
}

function clearAll() {
  if (hasReadings(current()) && !confirm(`Clear all ${assay().tab} readings, names and settings? This cannot be undone.`)) return;
  state.assays[state.tab] = newAssayState(assay());
  render();
}

function gelInputs() {
  const g = current().gel;
  const field = (label, key) =>
    h("div", {},
      h("label", { className: "label", htmlFor: `gel-${key}` }, label),
      h("input", {
        id: `gel-${key}`, className: "field", type: "text", inputMode: "decimal", value: g[key],
        oninput: (e) => {
          g[key] = e.target.value;
          refresh();
        },
      }));
  return [h("div", { className: "gel-inputs" },
    field("Protein per lane (µg)", "targetUg"),
    field("Final volume (µL)", "finalUl"),
    h("div", {},
      h("label", { className: "label", htmlFor: "gel-strength" }, "Loading buffer"),
      h("select", {
        id: "gel-strength",
        onchange: (e) => {
          g.strength = Number(e.target.value);
          refresh();
        },
      }, BUFFER_STRENGTHS.map((b) => h("option", { value: b, selected: b === g.strength }, `${b}x`)))),
    field("DTT stock (M)", "dttStockM"),
    field("Final DTT (mM)", "dttMm")),
  h("p", { className: "muted small" },
    "Final DTT is the concentration in the lane. Set it to 0 if you do not add DTT, or if your loading buffer already contains it.")];
}

function say(text, ...extra) {
  ui.message.hidden = !text;
  ui.message.replaceChildren(text ?? "", ...extra);
}

async function download(button, run) {
  if (!report) return;
  button.disabled = true;
  try {
    await run(report);
  } catch (err) {
    console.error(err);
    say(`The download failed: ${err.message}`);
  } finally {
    button.disabled = !report;
  }
}

// ---- Recalculate and update outputs ----

function refresh() {
  save(state);
  const { input, invalid } = toInput(current());
  const result = analyse(input);
  const { fit } = result;

  const out = (key, i, text, flag) => {
    const td = ui.standards.querySelector(`[data-out="${key}-${i}"]`);
    td.textContent = text;
    td.classList.toggle("flag", !!flag);
  };
  result.standards.forEach((s, i) => {
    out("net", i, fmt(s.net, 3));
    out("cv", i, fmt(s.cv, 1), s.cv > LIMITS.cv);
    const usable = fit && s.n > 0 && s.conc > 0;
    out("readBack", i, usable ? (s.readBack === null ? "no value" : fmtConc(s.readBack)) : "", usable && s.readBack === null);
    out("recovery", i, fmt(s.recovery, 0), s.recovery !== null && (s.recovery < LIMITS.recovery[0] || s.recovery > LIMITS.recovery[1]));
  });

  const measured = result.samples.filter((s) => s.status !== "empty");
  const chart = fit && drawCurve(input, result);
  const gel = gelRows(result);
  report = fit
    ? {
        assay: assay(), series: series(), input, result, chart, gel,
        reps: { standards: current().stdReps, samples: current().sampleReps },
      }
    : null;
  for (const b of ui.downloads) b.disabled = !report;

  drawCurveSection(result, chart, invalid);
  drawResults(measured, fit);
  drawGel(gel, measured.length > 0 && fit);
}

function drawCurve(input, result) {
  const { fit } = result;
  const blank = result.blank ?? 0;
  return buildChart({
    title: `${assay().name}: standard curve`,
    subtitle: `${MODELS[fit.model].label}: ${equationText(fit)}    R² = ${fit.r2.toFixed(4)}`,
    yLabel: `${result.blank === null ? "Absorbance" : "Blank-corrected absorbance"} (${assay().wavelength} nm)`,
    fit,
    standards: result.standards
      .map((s, i) => ({
        conc: s.conc, net: s.net,
        readings: input.standards[i].readings
          .filter((v, k) => v !== null && !input.standards[i].excluded[k])
          .map((v) => v - blank),
      }))
      .filter((s) => s.net !== null && s.conc !== null && s.conc >= 0),
    samples: result.samples.filter((s) => s.assayConc !== null),
  });
}

function drawCurveSection(result, chart, invalid) {
  const warnings = [
    invalid > 0 && `${invalid} ${invalid === 1 ? "cell is" : "cells are"} not a number and ${invalid === 1 ? "is" : "are"} ignored (highlighted).`,
    result.fitNotice,
    ...result.warnings,
  ].filter(Boolean);
  const notes = result.notes;
  const started = result.standards.some((s) => s.n > 0);

  let body;
  if (chart) {
    const tip = h("div", { className: "tip", hidden: true });
    const plot = h("div", { className: "plot" });
    // chartToSvg escapes every piece of text it is given.
    plot.append(document.importNode(new DOMParser().parseFromString(chartToSvg(chart), "image/svg+xml").documentElement, true), tip);
    const svg = plot.firstChild;
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Standard curve, ${MODELS[result.fit.model].label} fit, R squared ${result.fit.r2.toFixed(4)}. Values are in the tables.`);
    plot.addEventListener("pointermove", (e) => showTip(e, plot, tip, chart));
    plot.addEventListener("pointerleave", () => (tip.hidden = true));
    body = plot;
  } else {
    body = h("p", { className: "info" }, started ? "No curve yet." : "The curve appears here once at least three standards have readings.");
  }
  ui.curve.replaceChildren(
    h("h2", {}, "Standard curve"),
    body,
    ...(warnings.length && (started || invalid) ? [h("ul", { className: "note" }, warnings.map((n) => h("li", {}, n)))] : []),
    ...notes.map((n) => h("p", { className: "info small" }, n)),
  );
}

function showTip(e, plot, tip, chart) {
  const box = plot.firstChild.getBoundingClientRect(); // the plot scrolls on narrow screens
  const k = box.width / chart.width;
  const x = e.clientX - box.left;
  const y = e.clientY - box.top;
  const near = chart.points
    .map((p) => ({ p, d: Math.hypot(p.x * k - x, p.y * k - y) }))
    .reduce((a, b) => (b.d < a.d ? b : a), { d: Infinity });
  tip.hidden = near.d > 28;
  if (tip.hidden) return;
  tip.replaceChildren(h("b", {}, `${fmtConc(near.p.conc)} µg/mL`), `${near.p.label}, absorbance ${near.p.net.toFixed(3)}`);
  const px = near.p.x * k;
  tip.style.left = `${Math.max(4, Math.min(px + 12, box.width - tip.offsetWidth - 4))}px`;
  tip.style.top = `${Math.max(4, near.p.y * k - tip.offsetHeight - 10)}px`;
}

const STATUS_ICON = { ok: "✓", below: "▼", above: "▲" };

function drawResults(measured, fit) {
  if (!measured.length || !fit) {
    ui.results.replaceChildren(h("p", { className: "info" },
      measured.length ? "Concentrations appear once the standards give a curve." : "Concentrations appear once samples have readings."));
    return;
  }
  const flagged = measured.filter((s) => ["below", "above", "below-curve", "above-curve"].includes(s.status));
  const high = flagged.some((s) => s.status.startsWith("above"));
  const low = flagged.some((s) => s.status.startsWith("below"));
  ui.results.replaceChildren(
    h("div", { className: "scroll" }, h("table", { id: "results-table" },
      h("thead", {}, h("tr", {},
        ["Sample", "Mean minus blank", "CV %", "In assay (µg/mL)", "Dilution", "Final (µg/mL)", "Final (mg/mL)", "Range check"]
          .map((t, i) => h("th", { scope: "col", className: i > 0 && i < 7 ? "num" : "" }, t)))),
      h("tbody", {}, measured.map((s) =>
        h("tr", {},
          h("td", {}, s.name),
          h("td", { className: "num" }, fmt(s.net, 3)),
          h("td", { className: `num${s.cv > LIMITS.cv ? " flag" : ""}` }, fmt(s.cv, 1)),
          h("td", { className: "num" }, fmtConc(s.assayConc)),
          h("td", { className: "num" }, s.dilution === null ? "" : String(s.dilution)),
          h("td", { className: "num strong" }, fmtConc(s.conc)),
          h("td", { className: "num strong" }, s.conc === null ? "" : fmt(s.conc / 1000, 3)),
          h("td", { className: s.status === "ok" ? "" : "flag" }, `${STATUS_ICON[s.status] ?? "⚠"} ${STATUS_TEXT[s.status]}`)))))),
    flagged.length > 0 ? h("p", { className: "muted small" },
      "Values outside the standards are extrapolated. ",
      high && "Dilute samples above the range and repeat. ",
      low && "Concentrate samples below the range, or dilute them less.") : "",
  );
}

function gelRows(result) {
  const g = current().gel;
  const o = {
    targetUg: parseNumber(g.targetUg), finalUl: parseNumber(g.finalUl), strength: g.strength,
    dttMm: parseNumber(g.dttMm) ?? 0, dttStockM: parseNumber(g.dttStockM),
  };
  const problem = gelProblem(o);
  const rows = problem || !result.fit ? [] : result.samples.filter((s) => s.status !== "empty").map((s) => {
    const volumes = gelLoading(s.conc, o);
    const notes = [];
    if (!volumes) notes.push("No concentration");
    else if (volumes.status === "too-dilute") notes.push(`Too dilute: at most ${volumes.maxUg.toFixed(1)} µg fits`);
    if (volumes && s.status !== "ok") notes.push("Concentration is extrapolated");
    return { name: s.name, conc: s.conc, volumes, note: notes.join(". ") };
  });
  return { ...o, problem, rows };
}

function drawGel(gel, hasResults) {
  if (!hasResults || gel.problem) {
    ui.gel.replaceChildren(h("p", { className: "info" },
      gel.problem ?? "Loading volumes appear once there are sample concentrations."));
    return;
  }
  const v = (n, digits = 1) => h("td", { className: "num" }, fmt(n, digits));
  const heads = ["Sample", "Final (mg/mL)", "Sample (µL)", `${gel.strength}x buffer (µL)`,
    ...(gel.dttMm > 0 ? [`${gel.dttStockM} M DTT (µL)`] : []), "Water (µL)", "Note"];
  ui.gel.replaceChildren(h("div", { className: "scroll" }, h("table", { id: "gel-table" },
    h("thead", {}, h("tr", {},
      heads.map((t, i) => h("th", { scope: "col", className: i > 0 && i < heads.length - 1 ? "num" : "" }, t)))),
    h("tbody", {}, gel.rows.map((r) => {
      const fits = r.volumes?.status === "ok";
      return h("tr", {},
        h("td", {}, r.name),
        h("td", { className: "num" }, r.conc === null ? "" : fmt(r.conc / 1000, 3)),
        v(fits ? r.volumes.sample : null), v(fits ? r.volumes.buffer : null),
        // Small volumes need the second decimal.
        gel.dttMm > 0 && v(fits ? r.volumes.dtt : null, r.volumes?.dtt < 1 ? 2 : 1),
        v(fits ? r.volumes.water : null),
        h("td", { className: `wrap${r.note ? " flag" : ""}` }, r.note));
    })))));
}

render();

const setup = () => {
  const message = readSetupLink();
  if (message) say(message);
};
setup();
window.addEventListener("hashchange", setup);
