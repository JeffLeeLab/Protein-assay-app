// Standard-curve plot. buildChart() returns a list of simple shapes, which are
// drawn as SVG on screen (and in Excel, via PNG) or as vector graphics in a PDF.

export const COLOURS = {
  surface: "#faf9f5",
  text: "#3d3a2a",
  muted: "#6f6b5b",
  grid: "#e3e1d8",
  axis: "#b9b6a8",
  curve: "#3d3a2a",
  standard: "#bb5a38",
  sample: "#2a78d6",
};

const FONT = "Helvetica, Arial, sans-serif";
const M = { top: 78, right: 24, bottom: 54, left: 66 };

export function niceTicks(max, count = 6) {
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999);
  const ticks = [];
  for (let i = 0; i * step <= max * 1.0001; i++) ticks.push(Number((i * step).toPrecision(10)));
  return ticks;
}

export const formatNumber = (v) => {
  const [whole, dec] = String(v).split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (dec ? `.${dec}` : "");
};

/**
 * @param {{title, subtitle, yLabel, fit, standards, samples}} d
 *   standards: [{conc, net, readings: [net absorbance]}], samples: [{name, assayConc, net}]
 */
export function buildChart(d, { width = 600, height = 430 } = {}) {
  const plotW = width - M.left - M.right;
  const plotH = height - M.top - M.bottom;
  const stdMax = Math.max(...d.standards.map((s) => s.conc));
  const xMax = Math.max(stdMax, ...d.samples.map((s) => s.assayConc)) * 1.04;
  const yAll = [
    ...d.standards.flatMap((s) => [s.net, ...s.readings]),
    ...d.samples.map((s) => s.net),
    d.fit.predict(stdMax),
  ];
  const yMax = Math.max(...yAll) * 1.06;
  const yMin = Math.min(0, ...yAll);
  const X = (v) => M.left + (v / xMax) * plotW;
  const Y = (v) => M.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const items = [];
  const text = (x, y, value, o = {}) =>
    items.push({ type: "text", x, y, value, size: 12, colour: COLOURS.muted, anchor: "start", ...o });
  const line = (x1, y1, x2, y2, colour) =>
    items.push({ type: "path", points: [[x1, y1], [x2, y2]], colour, width: 1 });

  items.push({ type: "rect", x: 0, y: 0, w: width, h: height, fill: COLOURS.surface });
  text(20, 28, d.title, { size: 16, bold: true, colour: COLOURS.text });
  text(20, 48, d.subtitle, { size: 12, colour: COLOURS.text });

  for (const t of niceTicks(yMax)) {
    line(M.left, Y(t), width - M.right, Y(t), COLOURS.grid);
    text(M.left - 8, Y(t) + 4, formatNumber(t), { anchor: "end" });
  }
  for (const t of niceTicks(xMax)) text(X(t), M.top + plotH + 19, formatNumber(t), { anchor: "middle" });
  line(M.left, Y(0), width - M.right, Y(0), COLOURS.axis);
  text(M.left + plotW / 2, height - 12, "BSA concentration (µg/mL)", { anchor: "middle", colour: COLOURS.text });
  text(18, M.top + plotH / 2, d.yLabel, { anchor: "middle", colour: COLOURS.text, rotate: true });

  // Solid within the standards, dashed where the curve is extrapolated.
  const curve = (from, to) =>
    Array.from({ length: 161 }, (_, i) => from + ((to - from) * i) / 160)
      .map((v) => [v, d.fit.predict(v)])
      .filter(([, y]) => y >= yMin && y <= yMax)
      .map(([x, y]) => [X(x), Y(y)]);
  items.push({ type: "path", points: curve(0, stdMax), colour: COLOURS.curve, width: 2 });
  if (xMax > stdMax * 1.05) {
    items.push({ type: "path", points: curve(stdMax, xMax), colour: COLOURS.muted, width: 2, dash: true });
  }

  const points = [];
  const dot = (x, y, r, fill, o = {}) => items.push({ type: "circle", x, y, r, fill, ring: COLOURS.surface, ...o });
  for (const s of d.standards) {
    if (s.readings.length > 1) {
      for (const v of s.readings) dot(X(s.conc), Y(v), 2.5, COLOURS.standard, { opacity: 0.55, ring: null });
    }
  }
  for (const s of d.standards) {
    dot(X(s.conc), Y(s.net), 5, COLOURS.standard);
    points.push({ x: X(s.conc), y: Y(s.net), label: s.conc === 0 ? "Blank" : "Standard", conc: s.conc, net: s.net, colour: COLOURS.standard });
  }
  for (const s of d.samples) {
    items.push({ type: "diamond", x: X(s.assayConc), y: Y(s.net), r: 6, fill: COLOURS.sample, ring: COLOURS.surface });
    points.push({ x: X(s.assayConc), y: Y(s.net), label: s.name, conc: s.assayConc, net: s.net, colour: COLOURS.sample });
  }

  let lx = 25;
  const key = (item, label, w) => {
    items.push(item);
    text(lx + 10, 69, label);
    lx += w;
  };
  key({ type: "circle", x: lx, y: 65, r: 5, fill: COLOURS.standard }, "Standards (mean; small dots are replicates)", 285);
  if (d.samples.length) key({ type: "diamond", x: lx, y: 65, r: 6, fill: COLOURS.sample }, "Samples, before dilution factor", 0);

  return { width, height, items, points };
}

const diamond = ({ x, y, r }) => [[x, y - r], [x + r, y], [x, y + r], [x - r, y]];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const f = (v) => v.toFixed(2);

export function chartToSvg({ width, height, items }) {
  const body = items.map((i) => {
    const ring = i.ring ? ` stroke="${i.ring}" stroke-width="2" paint-order="stroke"` : "";
    const opacity = i.opacity ? ` opacity="${i.opacity}"` : "";
    switch (i.type) {
      case "rect":
        return `<rect x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" fill="${i.fill}"/>`;
      case "path":
        return `<polyline points="${i.points.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="none" stroke="${i.colour}" stroke-width="${i.width}" stroke-linejoin="round"${i.dash ? ' stroke-dasharray="6 5"' : ""}/>`;
      case "circle":
        return `<circle cx="${f(i.x)}" cy="${f(i.y)}" r="${i.r}" fill="${i.fill}"${ring}${opacity}/>`;
      case "diamond":
        return `<polygon points="${diamond(i).map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${i.fill}"${ring}/>`;
      case "text":
        return `<text x="${f(i.x)}" y="${f(i.y)}" font-size="${i.size}" fill="${i.colour}" text-anchor="${i.anchor}"${i.bold ? ' font-weight="600"' : ""}${i.rotate ? ` transform="rotate(-90 ${f(i.x)} ${f(i.y)})"` : ""}>${esc(i.value)}</text>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="${FONT}">${body.join("")}</svg>`;
}

/** Draw onto a jsPDF document that uses points as its unit. */
export function drawChartPdf(doc, { items }, { x: ox, y: oy, scale }) {
  const X = (v) => ox + v * scale;
  const Y = (v) => oy + v * scale;
  for (const i of items) {
    if (i.type === "rect") {
      doc.setFillColor(i.fill).rect(X(i.x), Y(i.y), i.w * scale, i.h * scale, "F");
    } else if (i.type === "path") {
      doc.setDrawColor(i.colour).setLineWidth(i.width * scale).setLineJoin("round");
      doc.setLineDashPattern(i.dash ? [6 * scale, 5 * scale] : [], 0);
      polygon(doc, i.points.map(([x, y]) => [X(x), Y(y)]), "S", false);
      doc.setLineDashPattern([], 0);
    } else if (i.type === "circle" || i.type === "diamond") {
      const shape = (r, fill) => {
        doc.setFillColor(fill);
        if (i.type === "circle") doc.circle(X(i.x), Y(i.y), r * scale, "F");
        else polygon(doc, diamond({ ...i, r }).map(([x, y]) => [X(x), Y(y)]), "F", true);
      };
      if (i.opacity) doc.setGState(new doc.GState({ opacity: i.opacity }));
      if (i.ring) shape(i.r + 1, i.ring);
      shape(i.r, i.fill);
      if (i.opacity) doc.setGState(new doc.GState({ opacity: 1 }));
    } else {
      doc.setFont("helvetica", i.bold ? "bold" : "normal").setFontSize(i.size * scale).setTextColor(i.colour);
      if (i.rotate) {
        const w = doc.getTextWidth(i.value);
        doc.text(i.value, X(i.x), Y(i.y) + w / 2, { angle: 90 });
      } else {
        doc.text(i.value, X(i.x), Y(i.y), { align: { start: "left", middle: "center", end: "right" }[i.anchor] });
      }
    }
  }
}

function polygon(doc, pts, style, closed) {
  const deltas = pts.slice(1).map(([x, y], k) => [x - pts[k][0], y - pts[k][1]]);
  if (deltas.length) doc.lines(deltas, pts[0][0], pts[0][1], [1, 1], style, closed);
}
