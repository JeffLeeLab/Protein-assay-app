// Parsing of typed and pasted cells.

/** "0.49" or "0,49" -> 0.49; "" -> null; anything else -> NaN. */
export function parseNumber(text) {
  const t = String(text ?? "").trim();
  if (t === "") return null;
  if (/^[+-]?\d+,\d+$/.test(t)) return Number(t.replace(",", "."));
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
}

/** Split clipboard text into rows of cells. Excel and reader software use tabs. */
export function parseGrid(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const tabs = lines.some((l) => l.includes("\t"));
  return lines.map((l) => {
    if (tabs) return l.split("\t").map((c) => c.trim());
    // Space-separated numbers are split; text with spaces ("Sample 1") is one cell.
    const parts = l.trim().split(/\s+/);
    return parts.length > 1 && parts.every((c) => Number.isFinite(parseNumber(c))) ? parts : [l.trim()];
  });
}
