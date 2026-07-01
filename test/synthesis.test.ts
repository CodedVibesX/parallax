import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyAgreement, synthesize, PARTIAL_FOLLOW_THRESHOLD } from "../src/engine/synthesis.ts";
import { snap, read } from "./helpers.ts";

test("agreement matrix", () => {
  assert.equal(classifyAgreement(read(), read({ vendor: "grok" })), "agree");
  assert.equal(classifyAgreement(read(), read({ vendor: "grok", direction: "short" })), "disagree");
  assert.equal(classifyAgreement(read(), read({ vendor: "grok", direction: "no_trade" })), "partial");
  assert.equal(classifyAgreement(read(), read({ vendor: "grok", ok: false })), "single_vendor");
  assert.equal(classifyAgreement(read({ ok: false }), read({ vendor: "grok", ok: false })), "none");
  assert.equal(classifyAgreement(null, read({ vendor: "grok" })), "single_vendor");
});

test("agree: direction follows both vendors, not abstained", () => {
  const { signal } = synthesize(snap(), read(), read({ vendor: "grok", conviction: 0.6 }));
  assert.equal(signal.direction, "long");
  assert.equal(signal.abstained, false);
  assert.equal(signal.agreement, "agree");
});

test("disagree: forced abstention, surfaced as information", () => {
  const { signal } = synthesize(snap(), read(), read({ vendor: "grok", direction: "short" }));
  assert.equal(signal.direction, "no_trade");
  assert.equal(signal.abstained, true);
  assert.match(signal.reasons[0], /disagree/i);
});

test("partial: follows a confident directional vendor", () => {
  const { signal } = synthesize(
    snap(),
    read({ conviction: PARTIAL_FOLLOW_THRESHOLD + 0.1 }),
    read({ vendor: "grok", direction: "no_trade" }),
  );
  assert.equal(signal.direction, "long");
  assert.equal(signal.abstained, false);
});

test("partial: abstains on a timid directional vendor", () => {
  const { signal } = synthesize(
    snap(),
    read({ conviction: PARTIAL_FOLLOW_THRESHOLD - 0.1 }),
    read({ vendor: "grok", direction: "no_trade" }),
  );
  assert.equal(signal.direction, "no_trade");
  assert.equal(signal.abstained, true);
});

test("both no_trade: an agreed no trade call, NOT an abstention", () => {
  const { signal } = synthesize(
    snap(),
    read({ direction: "no_trade" }),
    read({ vendor: "grok", direction: "no_trade" }),
  );
  assert.equal(signal.direction, "no_trade");
  assert.equal(signal.abstained, false);
  assert.equal(signal.agreement, "agree");
});

test("no vendors: abstains, never invents", () => {
  const { signal } = synthesize(snap(), read({ ok: false }), read({ vendor: "grok", ok: false }));
  assert.equal(signal.direction, "no_trade");
  assert.equal(signal.abstained, true);
  assert.equal(signal.agreement, "none");
});

test("reasons carry vendor tags and cap at 3", () => {
  const { signal } = synthesize(snap(), read(), read({ vendor: "grok" }));
  assert.ok(signal.reasons.length <= 3);
  assert.ok(signal.reasons.every((r) => /^\[(claude|grok)\]/.test(r)));
});
