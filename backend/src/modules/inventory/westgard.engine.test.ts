import assert from "node:assert/strict";
import { evaluateWestgard, type ControlPoint } from "./westgard.engine";

const point = (observedValue: number, runDate: string): ControlPoint => ({
  observedValue,
  targetMean: 100,
  targetSd: 2,
  controlLevel: "LEVEL_1_NORMAL",
  runDate
});

const inControl = evaluateWestgard(point(100.5, "2026-12-23"), []);
assert.equal(inControl.status, "PASSED");
assert.equal(inControl.isReject, false);

const oneThreeS = evaluateWestgard(point(107, "2026-12-23"), [point(100, "2026-12-22")]);
assert.equal(oneThreeS.status, "REJECTED");
assert.ok(oneThreeS.rejectRules.includes("1-3s"));

const twoTwoS = evaluateWestgard(point(105, "2026-12-23"), [point(105.2, "2026-12-22")]);
assert.equal(twoTwoS.status, "REJECTED");
assert.ok(twoTwoS.rejectRules.includes("2-2s"));

const rFourS = evaluateWestgard(point(105, "2026-12-23"), [point(95, "2026-12-22")]);
assert.equal(rFourS.status, "REJECTED");
assert.ok(rFourS.rejectRules.includes("R-4s"));

console.log("westgard.engine tests passed");
