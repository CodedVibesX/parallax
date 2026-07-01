import { test } from "node:test";
import assert from "node:assert/strict";
import { computeConfidence, HARD_CAP, SINGLE_VENDOR_CAP, BASE } from "../src/engine/confidence.ts";
import { snap, read } from "./helpers.ts";

test("hard cap: maxed everything never exceeds 0.95", () => {
  const s = snap({ flow: { takerImbalance: 0.9 } } as never);
  const { confidence } = computeConfidence(
    "agree", "long",
    read({ conviction: 1 }),
    read({ vendor: "grok", conviction: 1 }),
    s,
  );
  assert.ok(confidence <= HARD_CAP, `confidence ${confidence} exceeds cap`);
  assert.ok(confidence > 0.6, "agreement at full conviction should be strong");
});

test("never 1.00 by construction", () => {
  const { confidence } = computeConfidence("agree", "long", read({ conviction: 1 }), read({ vendor: "grok", conviction: 1 }), snap());
  assert.notEqual(confidence, 1);
});

test("agreement is weighted by the WEAKER conviction", () => {
  const strong = computeConfidence("agree", "long", read({ conviction: 0.9 }), read({ vendor: "grok", conviction: 0.9 }), snap());
  const dragged = computeConfidence("agree", "long", read({ conviction: 0.9 }), read({ vendor: "grok", conviction: 0.2 }), snap());
  assert.ok(strong.confidence > dragged.confidence);
});

test("single vendor is capped at 0.70", () => {
  const { confidence } = computeConfidence("single_vendor", "long", read({ conviction: 1 }), null, snap({ flow: { takerImbalance: 0.9 } } as never));
  assert.ok(confidence <= SINGLE_VENDOR_CAP);
});

test("disagreement lands below base", () => {
  const { confidence } = computeConfidence("disagree", "no_trade", read(), read({ vendor: "grok", direction: "short" }), snap());
  assert.ok(confidence < BASE);
});

test("flow fighting the call costs more than alignment gains", () => {
  const aligned = computeConfidence("agree", "long", read(), read({ vendor: "grok" }), snap({ flow: { takerImbalance: 0.5 } } as never));
  const fighting = computeConfidence("agree", "long", read(), read({ vendor: "grok" }), snap({ flow: { takerImbalance: -0.5 } } as never));
  assert.ok(aligned.confidence > fighting.confidence);
});

test("degraded streams cost confidence", () => {
  const healthy = computeConfidence("agree", "long", read(), read({ vendor: "grok" }), snap());
  const degraded = computeConfidence("agree", "long", read(), read({ vendor: "grok" }),
    snap({ streamHealth: { hyperliquid: true, price: true, news: false, notes: [] } }));
  assert.ok(healthy.confidence > degraded.confidence);
});

test("every adjustment is a named auditable part", () => {
  const { parts } = computeConfidence("agree", "long", read(), read({ vendor: "grok" }), snap());
  assert.ok(parts.length >= 2);
  assert.equal(parts[0].rule, "base");
  assert.ok(parts.every((p) => typeof p.rule === "string" && typeof p.delta === "number"));
});
