// "Fill from image" in Chromium, with DeepSeek's replies faked.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./helpers.js";

let app;
before(async () => (app = await startApp()));
after(() => app.stop());

const KEY = "sk-test0123456789abcdef";
const REPLY = {
  standards: [0, 125, 250, 500, 1000, 2000, 5000, 10000].map((conc, i) => ({
    conc,
    readings: [["0.424", "0.420"], ["0.493", "0.490"], ["0.586", "0.568"], ["0.702", "0.696"], ["0.992", "0.972"], ["1.564", "1.549"], ["3.000", "2.915"], ["5.425", "5.340"]][i]
      .map((value) => ({ value, unsure: value === "0.568" })),
  })),
  samples: [
    { name: "<img src=x onerror=alert(1)>", dilution: 5, readings: [{ value: "1.702" }, { value: "1812" }] },
    { name: "KO", dilution: null, readings: [{ value: "1.058" }, { value: "2.9", crossed_out: true }] },
  ],
  sample_buffer_blank: null,
  comments: "The second 250 reading is smudged.",
};

/** Fakes DeepSeek; returns the list of requests it received. */
async function fake(page, respond = () => ({ body: REPLY })) {
  const requests = [];
  await page.route("https://api.deepseek.com/**", async (route) => {
    const req = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    requests.push({ headers: req.headers(), body: req.postDataJSON() });
    const { status = 200, body } = respond(requests.length);
    const json = status === 200 ? { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(body) } }] } : { error: { message: "no" } };
    return route.fulfill({ status, headers: cors, json });
  });
  return requests;
}

const picture = (page) => page.evaluate(() => {
  const c = Object.assign(document.createElement("canvas"), { width: 3000, height: 2000 });
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 3000, 2000);
  ctx.fillStyle = "#00f"; ctx.font = "120px sans-serif"; ctx.fillText("A1 0.424  0.420", 300, 400);
  return c.toDataURL("image/png").split(",")[1];
});
async function choosePicture(page) {
  await page.getByRole("button", { name: "Fill from image" }).click();
  await page.locator("#ai-file").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: Buffer.from(await picture(page), "base64") });
}
const sentSize = (page, url) => page.evaluate(async (u) => {
  const img = new Image();
  img.src = u;
  await img.decode();
  return [img.width, img.height];
}, url);

test("setup link saves the key once and hides it from the address bar", async () => {
  const page = await app.open("", `#key=${KEY}`);
  await page.getByText("Setup complete").waitFor();
  assert.equal(new URL(page.url()).hash, "");
  await page.reload();
  await page.getByRole("button", { name: "Fill from image" }).click();
  await page.getByText("Choose or take a photo").first().waitFor(); // no key box
  await page.getByRole("button", { name: "Key and lab link" }).click();
  await page.getByRole("button", { name: "Copy setup link" }).click();
  assert.equal(await page.getByLabel("Lab setup link").inputValue(), `${app.base}#key=${KEY}`);
  await page.getByRole("button", { name: "Remove key from this browser" }).click();
  await page.getByLabel("DeepSeek key", { exact: true }).waitFor();
  await page.context().close();

  const bad = await app.open("", "#key=sk-short");
  await bad.getByText("setup link is incomplete").waitFor();
  assert.equal(new URL(bad.url()).hash, "");
  await bad.context().close();
});

test("a setup link does not silently replace another key", async () => {
  const page = await app.open("", `#key=${KEY}`);
  page.once("dialog", (d) => d.dismiss());
  await page.evaluate(() => (location.hash = "key=sk-another0123456789"));
  await page.getByText("Kept the DeepSeek key").waitFor();
  assert.ok((await page.evaluate(() => JSON.stringify(localStorage))).includes(KEY));
  await page.context().close();
});

test("image to checked values to filled tables, with Undo", async () => {
  const page = await app.open("Rapid Gold BCA", `#key=${KEY}`);
  const requests = await fake(page);
  await choosePicture(page);
  await page.getByLabel("Instructions (optional)").fill("S1 was diluted 1 in 5");
  await page.getByRole("button", { name: "Read image" }).click();
  await page.getByText("The second 250 reading is smudged.").waitFor();

  const { headers, body } = requests[0];
  assert.equal(headers.authorization, `Bearer ${KEY}`);
  assert.equal(headers.referer, undefined);
  assert.match(body.messages[1].content[0].text, /diluted 1 in 5/);
  const [w, h] = await sentSize(page, body.messages[1].content[1].image_url.url);
  assert.ok(w * h <= 1300 * 1300 * 1.01 && Math.abs(w / h - 1.5) < 0.01);

  // One unsure reading and one lost decimal point.
  await page.getByText("2 highlighted cells need checking").waitFor();
  assert.equal(await app.cell(page, "standards", 1, "r0").inputValue(), ""); // nothing filled in yet
  await page.locator("dialog").getByLabel("Sample 1, replicate 2").fill("1.812");
  await page.getByText("1 highlighted cell needs checking").waitFor();
  await page.getByRole("button", { name: "Use these values" }).click();

  assert.equal(await page.locator("dialog").count(), 0);
  assert.equal(await app.cell(page, "standards", 1, "r0").inputValue(), "0.493");
  assert.equal(await app.cell(page, "samples", 0, "r1").inputValue(), "1.812");
  assert.equal(await app.cell(page, "samples", 0, "df").inputValue(), "5");
  const rows = await app.results(page);
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], "<img src=x onerror=alert(1)>");
  assert.match(rows[1][5], /^1,19\d$/); // the crossed-out 2.9 is left out

  await page.getByRole("button", { name: "Undo" }).click();
  assert.equal(await app.cell(page, "standards", 1, "r0").inputValue(), "");
  await page.context().close();
});

test("cropping, rotating and asking again", async () => {
  const page = await app.open("Rapid Gold BCA", `#key=${KEY}`);
  const requests = await fake(page, (n) => ({ body: n === 1 ? REPLY : { ...REPLY, samples: [] } }));
  await choosePicture(page);
  const box = await page.locator(".cropper canvas").boundingBox();
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.35, { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Read image" }).click();
  await page.getByText("smudged").waitFor();
  const image = requests[0].body.messages[1].content[1].image_url.url;
  const [w, h] = await sentSize(page, image);
  assert.ok(Math.abs(w - 1500) < 15 && Math.abs(h - 500) < 15, `${w} x ${h}`); // cropped, not shrunk

  await page.getByLabel("Standard 2, replicate 1").fill("0.499");
  await page.getByLabel(/Something wrong/).fill("leave out the samples");
  await page.getByRole("button", { name: "Ask again" }).click();
  await page.getByText("Samples", { exact: true }).last().waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Sample 1, name"]'));
  const second = requests[1].body.messages;
  assert.equal(second[1].content[1].image_url.url, image);
  assert.match(second[2].content, /0\.499/);
  assert.match(second[3].content, /leave out the samples/);

  await page.getByRole("button", { name: "Back to image" }).click();
  await page.getByRole("button", { name: "Rotate" }).click();
  const turned = await page.locator(".cropper canvas").evaluate((c) => [c.width, c.height]);
  assert.deepEqual(turned, [2000, 3000]);
  await page.context().close();
});

test("readings and plate layout as two images", async () => {
  const page = await app.open("Rapid Gold BCA", `#key=${KEY}`);
  const withWells = { ...REPLY, samples: [{ name: "WT", wells: "A3, A4", dilution: 5, readings: [{ value: "1.702" }, { value: "1.812" }] }] };
  const requests = await fake(page, () => ({ body: withWells }));
  await page.getByRole("button", { name: "Fill from image" }).click();
  const solid = (w, h) => page.evaluate(([w, h]) => {
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    c.getContext("2d").fillRect(0, 0, w, h);
    return c.toDataURL("image/png").split(",")[1];
  }, [w, h]);
  const pasteImage = async (w, h) => page.locator("dialog").evaluate((el, b64) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "p.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, await solid(w, h));
  // Pasting fills the readings first, then the layout, then refuses.
  await pasteImage(400, 300);
  await page.locator(".cropper").nth(0).waitFor();
  await pasteImage(500, 200);
  await page.locator(".cropper").nth(1).waitFor();
  await pasteImage(100, 100);
  await page.getByText("Both images are already chosen").waitFor();
  await page.getByRole("button", { name: "Swap the two images" }).click();
  await page.getByRole("button", { name: "Rotate: Plate layout" }).click();
  await page.getByRole("button", { name: "Read images" }).click();
  await page.getByText("A3, A4").waitFor();
  const images = requests[0].body.messages[1].content.filter((c) => c.type === "image_url").map((c) => c.image_url.url);
  assert.deepEqual([await sentSize(page, images[0]), await sentSize(page, images[1])], [[500, 200], [300, 400]]);
  assert.equal(await page.locator(".ai-image").count(), 2);
  await page.getByRole("button", { name: "Use these values" }).click();
  assert.equal(await app.cell(page, "samples", 0, "name").inputValue(), "WT");
  await page.context().close();
});

test("a layout alone cannot be read", async () => {
  const page = await app.open("Rapid Gold BCA", `#key=${KEY}`);
  await page.getByRole("button", { name: "Fill from image" }).click();
  await page.locator("#ai-layout").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: Buffer.from(await picture(page), "base64") });
  await page.locator(".cropper").waitFor();
  assert.ok(await page.getByRole("button", { name: "Read images" }).isDisabled());
  await page.getByRole("button", { name: "Remove: Plate layout" }).click();
  assert.equal(await page.locator(".cropper").count(), 0);
  await page.context().close();
});

test("failures are explained and leave the tables alone", async () => {
  const page = await app.open("Rapid Gold BCA", `#key=${KEY}`);
  await page.getByRole("button", { name: "Load example" }).click();
  const before = await app.results(page);
  await fake(page, (n) => (n === 1 ? { status: 402 } : { body: { standards: [], samples: [], comments: "It is a cat." } }));
  await choosePicture(page);
  await page.getByRole("button", { name: "Read image" }).click();
  await page.getByText("run out of credit").waitFor();
  await page.getByRole("button", { name: "Read image" }).click();
  await page.getByText("No readings were found. It is a cat.").waitFor();
  await page.getByRole("button", { name: "Close" }).click();
  assert.deepEqual(await app.results(page), before);
  await page.context().close();
});

test("only DeepSeek can be contacted", async () => {
  const page = await app.open();
  const blocked = await page.evaluate(() => fetch("https://example.com/").then(() => false, () => true));
  assert.ok(blocked);
  await page.context().close();
  app.errors.length = 0; // the browser logs the block, and the 402 above
});
