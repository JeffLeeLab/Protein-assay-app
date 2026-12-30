// Excel, CSV and PDF downloads. The two libraries load only when first needed.

import { equationText, LIMITS, STATUS_TEXT } from "./analysis.js";
import { chartToSvg, drawChartPdf } from "./chart.js";
import { MODELS } from "./fit.js";
import { APP_VERSION } from "./version.js";

const loaded = {};
function loadScript(path) {
  return (loaded[path] ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = new URL(`../vendor/${path}`, import.meta.url).href;
    s.onload = resolve;
    s.onerror = () => {
      delete loaded[path];
      reject(new Error(`Could not load ${path}`));
    };
    document.head.append(s);
  }));
}

const isoDate = (d = new Date()) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, "0")).join("-");

const fileName = (r, ext) => `${r.assay.id}_${isoDate()}.${ext}`;

/** Settings and fit details that every export carries. r is the report built in app.js. */
export function metadata(r) {
  const { fit } = r.result;
  return [
    ["Assay", r.assay.name],
    ["Wavelength (nm)", r.assay.wavelength],
    ["Standard series", `${r.series.label}: ${r.series.detail}`],
    ["Fit", MODELS[fit.model].label],
    ["Equation", equationText(fit)],
    ["R²", fit.r2],
    ["Blank subtracted from standards", r.result.blank ?? "None entered"],
    ["Blank subtracted from samples", r.result.bufferBlank ?? r.result.blank ?? "None entered"],
    ["Sample blank type", r.result.bufferBlank !== null ? "Sample buffer blank" : r.result.blank !== null ? "Same as standards" : "None"],
    ["Range of standards (µg/mL)", r.result.range.join(" to ")],
    ...(r.result.fitNotice ? [["Note", r.result.fitNotice]] : []),
    ...r.result.notes.map((n) => ["Note", n]),
    ...r.result.warnings.map((w) => ["Warning", w]),
    ["Exported", isoDate()],
    ["App version", APP_VERSION],
  ];
}

const filled = (r) => r.result.samples.map((s, i) => ({ s, i })).filter(({ s }) => s.status !== "empty");

const RESULT_COLUMNS = [
  ["Sample", (s) => s.name],
  ["Replicates used", (s) => s.n],
  ["Mean absorbance", (s) => s.mean, "0.000"],
  ["SD", (s) => s.sd, "0.000"],
  ["CV (%)", (s) => s.cv, "0.0"],
  ["Blank-corrected absorbance", (s) => s.net, "0.000"],
  ["Conc. in assay (µg/mL)", (s) => s.assayConc, "0.0"],
  ["Dilution factor", (s) => s.dilution],
  ["Final conc. (µg/mL)", (s) => s.conc, "0.0"],
  ["Final conc. (mg/mL)", (s) => (s.conc === null ? null : s.conc / 1000), "0.000"],
  ["Range check", (s) => STATUS_TEXT[s.status]],
];

export function toCsv(r) {
  const cell = (v) => {
    if (v === null || v === undefined) return "";
    let t = typeof v === "number" ? String(Number(v.toPrecision(10))) : String(v);
    // Stop spreadsheet programs from running a sample name as a formula.
    if (typeof v === "string" && /^[=+\-@\t]/.test(t)) t = `'${t}`;
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const oneLine = (v) => String(v).replace(/\s+/g, " ");
  return [
    ...metadata(r).map(([k, v]) => `# ${k}: ${oneLine(typeof v === "number" ? Number(v.toPrecision(6)) : v)}`),
    RESULT_COLUMNS.map(([h]) => cell(h)).join(","),
    ...filled(r).map(({ s }) => RESULT_COLUMNS.map(([, get]) => cell(get(s))).join(",")),
  ].join("\r\n") + "\r\n";
}

export function downloadCsv(r) {
  save(new Blob(["\ufeff", toCsv(r)], { type: "text/csv;charset=utf-8" }), fileName(r, "csv"));
}

export async function downloadPdf(r) {
  await loadScript("jspdf-4.2.1.min.js");
  const { jsPDF } = window.jspdf;
  const { width, height } = r.chart;
  const doc = new jsPDF({ unit: "pt", format: [width, height], orientation: "landscape" });
  doc.setProperties({ title: `${r.assay.name} standard curve`, creator: `Protein assay calculator ${APP_VERSION}` });
  const scale = doc.internal.pageSize.getWidth() / width;
  drawChartPdf(doc, r.chart, { x: 0, y: 0, scale });
  doc.setFont("helvetica", "normal").setFontSize(7 * scale).setTextColor("#6f6b5b");
  const { result } = r;
  doc.text(
    `${r.series.label} standards. ${result.blank === null ? "No blank subtracted" : "Blank subtracted"}. ${isoDate()}. v${APP_VERSION}`,
    doc.internal.pageSize.getWidth() - 12, doc.internal.pageSize.getHeight() - 6, { align: "right" },
  );
  save(doc.output("blob"), fileName(r, "pdf"));
}

export async function downloadXlsx(r) {
  await loadScript("exceljs-4.4.0.min.js");
  const png = await svgToPng(chartToSvg(r.chart), r.chart.width, r.chart.height, 3);
  const wb = new window.ExcelJS.Workbook();
  wb.creator = "Protein assay calculator";
  wb.created = new Date();

  const sheet = (name, widths) => {
    const ws = wb.addWorksheet(name, {
      pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    ws.columns = widths.map((width) => ({ width }));
    return ws;
  };
  const table = (ws, columns, rows) => {
    const head = ws.addRow(columns.map(([h]) => h));
    head.height = 32;
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFBB5A38" } };
      c.alignment = { wrapText: true, vertical: "middle" };
    });
    return rows.map((item) => {
      const row = ws.addRow(columns.map(([, get]) => get(item) ?? null));
      columns.forEach(([, , fmt], i) => {
        if (fmt) row.getCell(i + 1).numFmt = fmt;
      });
      return row;
    });
  };
  const title = (ws, text) => {
    ws.addRow([text]).font = { bold: true, size: 14 };
    ws.addRow([]);
  };

  const results = sheet("Results", [22, 11, 12, 9, 9, 16, 14, 10, 14, 14, 24]);
  title(results, r.assay.name);
  table(results, RESULT_COLUMNS, filled(r).map(({ s }) => s)).forEach((row, k) => {
    if (filled(r)[k].s.status !== "ok") row.getCell(11).font = { bold: true, color: { argb: "FF9A3412" } };
  });
  const image = wb.addImage({ buffer: png, extension: "png" });
  results.addImage(image, {
    tl: { col: 0, row: results.rowCount + 1 },
    ext: { width: r.chart.width, height: r.chart.height },
  });

  const curve = sheet("Standard curve", [30, 14, 11, 16, 16, 16]);
  title(curve, "Settings and fit");
  for (const [k, v] of metadata(r)) {
    const row = curve.addRow([k, v]);
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { horizontal: "left" };
  }
  for (const [k, v] of Object.entries(r.result.fit.params)) curve.addRow([`Fit parameter: ${k}`, v]);
  curve.addRow([]);
  table(curve, [
    ["Standard (µg/mL)", (s) => s.conc],
    ["Mean absorbance", (s) => s.mean, "0.000"],
    ["CV (%)", (s) => s.cv, "0.0"],
    ["Blank-corrected absorbance", (s) => s.net, "0.000"],
    ["Read back (µg/mL)", (s) => s.readBack, "0.0"],
    [`Read back (% of true; expect ${LIMITS.recovery.join(" to ")})`, (s) => s.recovery, "0"],
  ], r.result.standards.filter((s) => s.n > 0));

  const raw = sheet("Readings", [22, 12, 12, 12, 12, 24]);
  title(raw, "Readings as entered (struck through = excluded)");
  const reps = Math.max(r.reps.standards, r.reps.samples);
  const readings = [
    ...r.input.standards.map((s) => ({ ...s, label: s.conc === 0 ? "Blank" : `${s.conc} µg/mL standard`, dilution: null })),
    { ...r.input.sampleBlank, label: "Sample buffer blank", dilution: null },
    ...r.input.samples.map((s) => ({ ...s, label: s.name })),
  ].filter((s) => s.readings.some((v) => v !== null));
  table(raw, [
    ["Standard or sample", (s) => s.label],
    ...Array.from({ length: reps }, (_, k) => [`Replicate ${k + 1}`, (s) => s.readings[k]]),
    ["Dilution factor", (s) => s.dilution],
    ["Excluded", (s) => s.readings.map((v, k) => (v !== null && s.excluded[k] ? `Replicate ${k + 1}` : null)).filter(Boolean).join(", ")],
  ], readings).forEach((row, k) => {
    readings[k].excluded.forEach((x, j) => {
      if (x) row.getCell(j + 2).font = { strike: true, color: { argb: "FF8A8676" } };
    });
  });

  if (r.gel.rows.length) {
    const gel = sheet("Gel loading", [22, 14, 13, 16, ...(r.gel.dttMm > 0 ? [12] : []), 12, 14, 40]);
    title(gel, `${r.gel.targetUg} µg in ${r.gel.finalUl} µL with ${r.gel.strength}x loading buffer${r.gel.dttMm > 0 ? ` and ${r.gel.dttMm} mM DTT (from ${r.gel.dttStockM} M stock)` : ", no DTT added"}`);
    table(gel, [
      ["Sample", (g) => g.name],
      ["Final conc. (mg/mL)", (g) => (g.conc === null ? null : g.conc / 1000), "0.000"],
      ["Sample (µL)", (g) => g.volumes?.sample, "0.00"],
      ["Loading buffer (µL)", (g) => (g.volumes?.status === "ok" ? g.volumes.buffer : null), "0.00"],
      ...(r.gel.dttMm > 0 ? [["DTT stock (µL)", (g) => (g.volumes?.status === "ok" ? g.volumes.dtt : null), "0.00"]] : []),
      ["Water (µL)", (g) => g.volumes?.water, "0.00"],
      ["Most that fits (µg)", (g) => g.volumes?.maxUg, "0.0"],
      ["Note", (g) => g.note],
    ], r.gel.rows);
  }

  const buffer = await wb.xlsx.writeBuffer();
  save(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileName(r, "xlsx"));
}

async function svgToPng(svg, width, height, scale) {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob.arrayBuffer();
}

function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
