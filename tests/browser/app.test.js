// Drives the real page in Chromium. Needs Playwright (see README).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { cell, results, startApp } from "./helpers.js";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { execFileSync } from "node:child_process";

let app, base, browser, errors;
const open = (...args) => app.open(...args);

before(async () => {
  app = await startApp();
  ({ base, browser, errors } = app);
});
after(() => app?.stop());

const paste = (locator, text) =>
  locator.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test("example gives a curve, results and saved entries", async () => {
  const page = await open("Rapid Gold BCA");
  await page.getByRole("button", { name: "Load example" }).click();
  const rows = await results(page);
  assert.equal(rows.length, 9); // Sample 5 is empty
  assert.equal(rows[0][0], "Sample 1");
  assert.equal(rows[0][5], "2,609"); // linear is the Rapid Gold default
  assert.doesNotMatch(await page.locator("#content").innerText(), /\b(false|undefined|null|NaN)\b/);
  await cell(page, "samples", 0, "name").fill("WT <b>brain</b>");
  assert.equal((await results(page))[0][0], "WT <b>brain</b>");
  await page.reload();
  assert.equal((await results(page))[0][0], "WT <b>brain</b>");
  await page.context().close();
});

test("excluding a reading changes the result and can be undone", async () => {
  const page = await open("Rapid Gold BCA");
  await page.getByRole("button", { name: "Load example" }).click();
  const before = (await results(page))[1][5];
  await cell(page, "samples", 1, "r1").press("Alt+x");
  assert.notEqual((await results(page))[1][5], before);
  assert.equal(await page.locator("td.excluded").count(), 1);
  await page.locator("td.excluded .toggle").click();
  assert.equal((await results(page))[1][5], before);
  await page.context().close();
});

test("paste fills blocks, adds rows, and never spills into dilution", async () => {
  const page = await open("Pierce 660");
  await paste(cell(page, "standards", 0, "r0"), "0.141\t0.141\r\n0.197\t0.208\r\n0.274\t0.256\r\n0.453\t0.382\r\n0.479\t0.371\r\n0.574\t0.457\r\n0.591\t0.58\r\n0.663\t0.59\r\n");
  await paste(cell(page, "samples", 8, "name"), "KO 1\t0.40\t0.41\nKO 2\t0.30\t0.31\nKO 3\t0.35\t0.36");
  assert.deepEqual((await results(page)).map((r) => r[0]), ["KO 1", "KO 2", "KO 3"]);
  assert.equal(await cell(page, "samples", 10, "r1").inputValue(), "0.36");
  await paste(cell(page, "samples", 0, "r0"), "0.4\t0.5\t0.6");
  assert.equal(await cell(page, "samples", 0, "df").inputValue(), "1");
  assert.equal(await cell(page, "samples", 0, "r0").inputValue(), "");
  assert.match(await page.getByRole("status").textContent(), /Nothing was pasted/);
  await page.getByRole("group", { name: "Replicates: samples" }).getByLabel("3").check();
  await paste(cell(page, "samples", 0, "r0"), "0.4\t0.5\t0.6");
  assert.equal(await cell(page, "samples", 0, "r2").inputValue(), "0.6");
  await page.context().close();
});

test("sample buffer blank changes samples only, and is saved", async () => {
  const page = await open("Rapid Gold BCA");
  await page.getByRole("button", { name: "Load example" }).click();
  const readBack = () => page.locator('[data-out="readBack-4"]').textContent();
  const [before, standard] = [(await results(page))[0][5], await readBack()];
  await paste(cell(page, "buffer", 0, "r0"), "0.52\t0.524");
  const after = (await results(page))[0][5];
  assert.ok(Number(after.replace(",", "")) < Number(before.replace(",", "")) - 150);
  assert.equal(await readBack(), standard);
  await page.reload();
  assert.equal((await results(page))[0][5], after);
  await paste(cell(page, "buffer", 0, "r0"), "0.5\n0.6");
  assert.equal(await cell(page, "buffer", 0, "r0").inputValue(), "0.52");
  await cell(page, "buffer", 0, "r0").fill("");
  await cell(page, "buffer", 0, "r1").fill("");
  assert.equal((await results(page))[0][5], before);
  await page.context().close();
});

test("DTT volumes follow the stock and final concentrations", async () => {
  const page = await open("Rapid Gold BCA");
  await page.getByRole("button", { name: "Load example" }).click();
  const heads = () => page.locator("#gel-table thead th").allTextContents();
  const first = () => page.locator("#gel-table tbody tr").first().locator("td").allTextContents();
  assert.equal((await heads())[4], "1 M DTT (µL)");
  const row = await first();
  assert.equal(row[4], "2.0");
  assert.ok(Math.abs(row.slice(2, 6).reduce((a, v) => a + Number(v), 0) - 20) < 0.11);
  await page.getByLabel("DTT stock (M)").fill("0.5");
  await page.getByLabel("Final DTT (mM)").fill("10");
  assert.equal((await first())[4], "0.40");
  await page.getByLabel("DTT stock (M)").fill("");
  await page.getByText("Enter a DTT stock concentration above 0").waitFor();
  await page.getByLabel("Final DTT (mM)").fill("0");
  assert.ok(!(await heads()).some((t) => t.includes("DTT")));
  await page.reload();
  assert.equal(await page.getByLabel("Final DTT (mM)").inputValue(), "0");
  // Settings saved before DTT existed get the defaults and keep the rest.
  await page.getByLabel("Final volume (µL)").fill("30");
  await page.evaluate(() => {
    const key = "protein-assay-app:v1";
    const s = JSON.parse(localStorage.getItem(key));
    for (const a of Object.values(s.assays)) { delete a.gel.dttMm; delete a.gel.dttStockM; }
    localStorage.setItem(key, JSON.stringify(s));
  });
  await page.reload();
  assert.equal(await page.getByLabel("Final volume (µL)").inputValue(), "30");
  assert.equal((await first())[4], "3.0");
  await page.context().close();
});

test("entries saved by version 0.1.0 still load", async () => {
  const page = await open("Rapid Gold BCA");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.evaluate(() => {
    const key = "protein-assay-app:v1";
    const s = JSON.parse(localStorage.getItem(key));
    for (const a of Object.values(s.assays)) delete a.buffer;
    localStorage.setItem(key, JSON.stringify(s));
  });
  await page.reload();
  assert.equal((await results(page)).length, 9);
  await page.context().close();
});

test("Rapid Gold opens on Dilution-Free standards, also after an update", async () => {
  const page = await open("Rapid Gold BCA");
  const isDefault = async () =>
    (await page.getByLabel("Dilution-Free").isChecked()) &&
    (await cell(page, "standards", 7, "conc").inputValue()) === "10000";
  assert.ok(await isDefault());
  // A choice is remembered...
  await page.getByLabel("Standard range").check();
  await page.reload();
  assert.ok(!(await isDefault()));
  // ...but an empty tab saved by an older version takes the new default,
  const age = () => page.evaluate(() => {
    const key = "protein-assay-app:v1";
    const s = JSON.parse(localStorage.getItem(key));
    delete s.version;
    localStorage.setItem(key, JSON.stringify(s));
  });
  await age();
  await page.reload();
  assert.ok(await isDefault());
  // while one with readings is left alone.
  await page.getByLabel("Standard range").check();
  await cell(page, "standards", 0, "r0").fill("0.4");
  await age();
  await page.reload();
  assert.ok(!(await isDefault()));
  assert.equal(await cell(page, "standards", 0, "r0").inputValue(), "0.4");
  await page.context().close();
});

test("readings in the wrong order are explained and can be fixed", async () => {
  const page = await open();
  await page.getByLabel("Dilution-Free").check();
  await paste(cell(page, "standards", 0, "r0"), "2.1\n1.7\n1.2\n0.95\n0.68\n0.4\n0.26\n0.1");
  await page.getByText("do not rise with concentration").waitFor();
  await page.getByRole("button", { name: "Clear this assay" }).evaluate((b) => { window.confirm = () => true; b.click(); });
  await page.getByLabel("Dilution-Free").check();
  await page.getByRole("button", { name: "Reverse row order" }).click();
  await paste(cell(page, "standards", 0, "r0"), "2.1\n1.7\n1.2\n0.95\n0.68\n0.4\n0.26\n0.1");
  await page.locator(".plot svg").waitFor();
  await page.context().close();
});

test("text that is not a number is flagged and ignored", async () => {
  const page = await open("Rapid Gold BCA");
  await page.getByRole("button", { name: "Load example" }).click();
  await cell(page, "samples", 0, "r0").fill("OVRFLW");
  await page.getByText("1 cell is not a number").waitFor();
  assert.equal(await page.locator("td.invalid").count(), 1);
  await page.context().close();
});

test("downloads open and hold the same numbers as the screen", async () => {
  const page = await open("Pierce 660");
  await page.getByRole("button", { name: "Load example" }).click();
  await cell(page, "samples", 0, "name").fill("=1+1");
  await cell(page, "samples", 2, "r1").press("Alt+x");
  const dir = process.env.DOWNLOAD_DIR ?? (await mkdtemp(join(tmpdir(), "assay-")));
  const files = {};
  for (const [name, label] of [["xlsx", "Download Excel"], ["csv", "Download CSV"], ["pdf", "Download plot (PDF)"]]) {
    const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: label }).click()]);
    assert.match(d.suggestedFilename(), new RegExp(`^pierce-660_\\d{4}-\\d\\d-\\d\\d\\.${name}$`));
    files[name] = join(dir, d.suggestedFilename());
    await d.saveAs(files[name]);
  }
  const csv = await readFile(files.csv, "utf8");
  assert.match(csv, /# Fit: 4PL/);
  assert.match(csv, /^'=1\+1,/m);
  const shown = await results(page);
  const lines = csv.trim().split("\r\n").filter((l) => !l.startsWith("#") && !l.startsWith("\ufeff#")).slice(1);
  assert.equal(lines.length, shown.length);
  lines.forEach((l, i) => {
    const conc = Number(l.split(",")[8]);
    assert.ok(Math.abs(conc - Number(shown[i][5].replace(",", ""))) <= 0.51);
  });
  const pdf = await readFile(files.pdf);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const listing = execFileSync("unzip", ["-l", files.xlsx]).toString();
  assert.match(listing, /xl\/media\/image1\.png/);
  assert.equal(listing.match(/worksheets\/sheet\d/g).length, 4);
  await page.context().close();
});

test("the page works on a phone without sideways scrolling", async () => {
  const page = await open("Rapid Gold BCA");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Load example" }).click();
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(scroll <= client, `${scroll} > ${client}`);
  await page.context().close();
});

test("no script errors or blocked resources", () => assert.deepEqual(errors, []));
