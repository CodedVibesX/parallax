import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJson, toVendorRead } from "../src/vendors/parse.ts";

test("extractJson: clean object", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
});

test("extractJson: fenced + prose around it", () => {
  const txt = 'Here is my read:\n```json\n{"direction":"long","conviction":0.6}\n```\nGood luck!';
  assert.deepEqual(extractJson(txt), { direction: "long", conviction: 0.6 });
});

test("extractJson: braces inside strings do not break balance", () => {
  const txt = '{"reason":"range {60k to 61k} holds","n":2}';
  assert.equal((extractJson(txt) as { n: number }).n, 2);
});

test("extractJson: garbage returns null", () => {
  assert.equal(extractJson("no json here"), null);
  assert.equal(extractJson('{"broken": '), null);
});

test("toVendorRead: valid read parses and clamps conviction", () => {
  const raw = '{"direction":"short","conviction":1.7,"reasons":["r1"],"risks":[],"invalidation":"x","horizonHours":24}';
  const r = toVendorRead("grok", "m", raw, 5);
  assert.equal(r.ok, true);
  assert.equal(r.direction, "short");
  assert.equal(r.conviction, 1); // clamped
});

test("toVendorRead: invalid direction rejected", () => {
  const r = toVendorRead("claude", "m", '{"direction":"moon","conviction":0.5}', 5);
  assert.equal(r.ok, false);
});

test("toVendorRead: directional read with zero reasons rejected", () => {
  const r = toVendorRead("claude", "m", '{"direction":"long","conviction":0.8,"reasons":[]}', 5);
  assert.equal(r.ok, false);
  assert.match(r.error ?? "", /zero cited reasons/);
});

test("toVendorRead: no_trade with zero reasons is fine", () => {
  const r = toVendorRead("claude", "m", '{"direction":"no_trade","conviction":0.4,"reasons":[]}', 5);
  assert.equal(r.ok, true);
});
