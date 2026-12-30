import { test } from "node:test";
import assert from "node:assert/strict";
import { applyProposal, buildRequest, doubt, parseReply, readImage } from "../../js/ai.js";
import { ASSAYS } from "../../js/assays.js";
import { EXAMPLES } from "../../js/examples.js";
import { exampleState, newAssayState } from "../../js/state.js";

const gold = ASSAYS.find((a) => a.id === "rapid-gold");
const bca = ASSAYS.find((a) => a.id === "bca");
const REPLY = {
  standards: [
    { conc: 0, readings: [{ value: "0.420" }, { value: "0.424" }] },
    { conc: 10000, readings: [{ value: "5.34", unsure: true }, { value: "5.425", crossed_out: true }] },
  ],
  samples: [{ name: "WT 1", dilution: 5, unsure_label: true, readings: [{ value: "1.702" }] }, { name: "", dilution: null, readings: ["0.9", 1.1] }],
  sample_buffer_blank: null,
  comments: "Fine.",
};
const reply = (o = {}) => parseReply(JSON.stringify({ ...REPLY, ...o }));

test("a reply becomes rows, keeping digits, doubts and crossings-out", () => {
  const p = reply();
  assert.deepEqual(p.standards[0].r, ["0.420", "0.424", ""]);
  assert.deepEqual(p.standards[1].unsure, [true, false, false]);
  assert.deepEqual(p.standards[1].x, [false, true, false]);
  assert.equal(p.samples[0].df, "5");
  assert.equal(p.samples[0].unsureLabel, true);
  assert.deepEqual([p.samples[1].df, ...p.samples[1].r], ["1", "0.9", "1.1", ""]);
});

test("odd replies are survived or refused, never guessed at", () => {
  assert.throws(() => parseReply("Sorry, I cannot help"), /could not be read/);
  assert.throws(() => parseReply("   "), /could not be read/);
  assert.equal(parseReply("```json\n{\"samples\":[]}\n```").samples.length, 0);
  for (const odd of ["null", "[]", '"x"', '{"standards":5,"samples":[null,3]}']) {
    const p = parseReply(odd);
    assert.deepEqual([p.standards, p.samples, p.buffer], [[], [], null]);
  }
  const p = reply({ samples: [{ name: { a: 1 }, readings: [{ value: "1" }, { value: null }, { value: "3" }, { value: "4" }] }] });
  assert.deepEqual([p.samples[0].name, ...p.samples[0].r], ["", "1", "", "3"]);
  assert.match(p.problems[0], /has 4 readings/);
});

test("implausible, unreadable and unsure readings are flagged", () => {
  assert.match(doubt("493", false), /decimal/);
  assert.match(doubt("0.4x", false), /Not a number/);
  assert.match(doubt("0.493", true), /unsure/);
  assert.match(doubt("", true), /unsure/);
  assert.equal(doubt("0.493", false), null);
  assert.equal(doubt("", false), null);
});

test("accepting fills the tables and picks the standard series that fits", () => {
  const state = { ...newAssayState(gold), series: "standard" };
  const copy = structuredClone(state);
  const next = applyProposal(state, gold, reply());
  assert.deepEqual(state, copy); // the original is kept for Undo
  assert.equal(next.series, "dilution-free"); // 10,000 is only in that series
  assert.deepEqual(next.standards["dilution-free"].map((s) => s.conc), ["0", "10000"]);
  assert.deepEqual(next.standards.standard, state.standards.standard);
  assert.deepEqual([next.stdReps, next.sampleReps], [2, 2]);
  assert.deepEqual(next.samples.map((s) => s.name), ["WT 1", ""]);
  // A concentration in no series leaves the choice alone.
  const odd = applyProposal(newAssayState(bca), bca, reply({ standards: [{ conc: 333, readings: ["1"] }] }));
  assert.equal(odd.series, newAssayState(bca).series);
});

test("parts missing from the image are kept", () => {
  const state = exampleState(gold);
  state.buffer.r[0] = "0.5";
  const samplesOnly = applyProposal(state, gold, reply({ standards: [] }));
  assert.deepEqual(samplesOnly.standards, state.standards);
  assert.deepEqual(samplesOnly.buffer.r, ["", "", ""]); // belonged to the old samples
  const standardsOnly = applyProposal(state, gold, reply({ samples: [] }));
  assert.deepEqual(standardsOnly.samples, state.samples);
  assert.equal(standardsOnly.buffer.r[0], "0.5");
});

test("the prompt contains no real readings that could be copied", () => {
  const values = Object.values(EXAMPLES).flatMap((e) => [...Object.values(e.standards), ...e.samples]).flat()
    .filter((v) => v !== null && !Number.isInteger(v)).map(String);
  assert.ok(values.length > 30);
  for (const assay of ASSAYS) {
    const prompt = buildRequest({ assay, seriesId: assay.series[0].id, images: ["data:,x"], instruction: "" }).messages[0].content;
    assert.deepEqual(values.filter((v) => prompt.includes(v)), []);
  }
});

test("several images are sent numbered, with rules for combining them", () => {
  const base = { assay: gold, seriesId: "dilution-free", images: ["data:,one"], instruction: "" };
  const parts = (r) => r.messages[1].content.map((c) => c.image_url?.url ?? c.text);
  const one = buildRequest(base);
  assert.deepEqual(parts(one).slice(1), ["data:,one"]);
  assert.doesNotMatch(one.messages[0].content, /Several images/);
  const images = ["data:,one", "data:,two", "data:,three"];
  const many = buildRequest({ ...base, images });
  assert.deepEqual(parts(many).slice(1), ["Image 1:", "data:,one", "Image 2:", "data:,two", "Image 3:", "data:,three"]);
  assert.match(many.messages[0].content, /Never combine readings from different plates, runs or wavelengths/);
  // A correction still sends them all, and keeps the wells.
  const previous = reply({ samples: [{ name: "WT", wells: "A3, A4", readings: ["1.0", "1.1"] }] });
  assert.equal(previous.samples[0].wells, "A3, A4");
  const again = buildRequest({ ...base, images, previous, change: "x" });
  assert.equal(parts(again).filter((t) => t.startsWith("data:")).length, 3);
  assert.match(again.messages[2].content, /A3, A4/);
});

test("a correction sends the values as edited on screen", () => {
  const p = reply();
  p.samples[0].r[0] = "1.799";
  const r = buildRequest({ assay: gold, seriesId: "dilution-free", images: ["data:,x"], instruction: "", previous: p, change: "swap them" });
  assert.equal(r.messages.length, 4);
  assert.match(r.messages[2].content, /1\.799/);
  assert.match(r.messages[3].content, /swap them/);
  assert.deepEqual(parseReply(r.messages[2].content), p); // nothing lost on the way
  assert.match(r.messages[0].content, /json/); // DeepSeek requires the word
});

test("requests: blank replies are retried once and errors are explained", async () => {
  const ok = (content, finish_reason = "stop") => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason, message: { content } }] }) });
  const server = (...replies) => {
    const f = async (url, init) => {
      f.calls.push([url, init]);
      return replies.shift();
    };
    f.calls = [];
    return f;
  };
  const good = JSON.stringify(REPLY);
  const f = server(ok("  "), ok(good));
  assert.equal((await readImage("sk-test", {}, { fetch: f })).samples.length, 2);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0][1].headers.Authorization, "Bearer sk-test");

  const blank = server(ok(" "), ok(" "), ok(good));
  await assert.rejects(readImage("k", {}, { fetch: blank }), /could not be read/);
  assert.equal(blank.calls.length, 2);
  await assert.rejects(readImage("k", {}, { fetch: server(ok('{"a', "length")) }), /cut off/);
  for (const [status, message] of [[401, /did not accept the key/], [402, /out of credit/], [429, /too many/], [503, /having problems/], [400, /bad image/]]) {
    const refuse = server({ ok: false, status, json: async () => ({ error: { message: "bad image" } }) });
    await assert.rejects(readImage("k", {}, { fetch: refuse }), message);
  }
  await assert.rejects(readImage("k", {}, { fetch: async () => { throw new TypeError("x"); } }), /Could not reach/);
});
