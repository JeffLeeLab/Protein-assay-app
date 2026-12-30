// Serves the app and drives it in Chromium. Needs Playwright (see README).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = new URL("../..", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

export const cell = (page, table, row, col) => page.locator(`input[data-table="${table}"][data-row="${row}"][data-col="${col}"]`);
export const results = (page) => page.locator("#results-table tbody tr").evaluateAll((rows) =>
  rows.map((r) => [...r.cells].map((c) => c.textContent)));

export async function startApp() {
  const errors = [];
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/repo\//, "/");
    try {
      const body = await readFile(join(root, path === "/" ? "index.html" : path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/html" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, r));
  // GitHub Pages serves a project site from a subfolder, so test from one.
  const base = `http://localhost:${server.address().port}/repo/`;
  const browser = await chromium.launch();

  async function open(tab, hash = "") {
    const page = await (await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 1000 } })).newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(base + hash);
    if (tab) await page.getByRole("button", { name: tab, exact: true }).click();
    return page;
  }
  const stop = async () => {
    await browser.close();
    server.close();
  };
  return { base, browser, errors, open, stop, cell, results };
}
