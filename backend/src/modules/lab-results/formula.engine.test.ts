import assert from "node:assert/strict";
import {
  CKD_EPI_2021_EGFR_FORMULA,
  FRIEDEWALD_LDL_FORMULA,
  GLOBULIN_FORMULA,
  INDIRECT_BILIRUBIN_FORMULA,
  evaluateFormula,
  topologicalSortParameters,
  validateFormulaSyntax
} from "./formula.engine";

// 1. Basic arithmetic & scientific notation (L5)
assert.equal(evaluateFormula("2 + 3 * 4", {}), 14);
assert.equal(evaluateFormula("(2 + 3) * 4", {}), 20);
assert.equal(evaluateFormula("1e-7 * 1e7", {}), 1);
assert.equal(evaluateFormula("LDL = Total_Cholesterol - HDL - (Triglycerides / 5)", {
  Total_Cholesterol: 200,
  HDL: 50,
  Triglycerides: 150
}), 120);

// 2. CKD-EPI 2021 eGFR (C2)
// Male, age 45, Scr 1.0 mg/dL:
// 142 * min(1/0.9, 1)^(-0.302) * max(1/0.9, 1)^(-1.200) * 0.9938^45 * 1
// = 142 * 1 * (1/0.9)^(-1.2) * 0.9938^45
const expectedMale45 = 142 * Math.pow(1 / 0.9, -1.2) * Math.pow(0.9938, 45);
const actualMale45 = evaluateFormula(CKD_EPI_2021_EGFR_FORMULA, { Creatinine: 1.0, AGE: 45, SEX: "M" });
assert.ok(actualMale45 != null);
assert.ok(Math.abs(actualMale45 - expectedMale45) < 1e-9, `Expected ${expectedMale45}, got ${actualMale45}`);

// Female, age 30, Scr 0.6 mg/dL:
const expectedFemale30 = 142 * Math.pow(0.6 / 0.7, -0.241) * 1 * Math.pow(0.9938, 30) * 1.012;
const actualFemale30 = evaluateFormula(CKD_EPI_2021_EGFR_FORMULA, { Creatinine: 0.6, AGE: 30, SEX: "F" });
assert.ok(actualFemale30 != null);
assert.ok(Math.abs(actualFemale30 - expectedFemale30) < 1e-9, `Expected ${expectedFemale30}, got ${actualFemale30}`);

// Pediatric (<18) or unknown sex must return null
assert.equal(evaluateFormula(CKD_EPI_2021_EGFR_FORMULA, { Creatinine: 0.8, AGE: 17.9, SEX: "M" }), null);
assert.equal(evaluateFormula(CKD_EPI_2021_EGFR_FORMULA, { Creatinine: 0.8, AGE: 40, SEX: null }), null);
assert.equal(evaluateFormula(CKD_EPI_2021_EGFR_FORMULA, { Creatinine: 0.8, AGE: 40, SEX: "OTHER" }), null);

// 3. Formula guards (M2)
assert.equal(evaluateFormula(FRIEDEWALD_LDL_FORMULA, { Total_Cholesterol: 250, HDL: 40, Triglycerides: 401 }), null);
assert.equal(evaluateFormula(FRIEDEWALD_LDL_FORMULA, { Total_Cholesterol: 250, HDL: 40, Triglycerides: 400 }), 130);
assert.equal(evaluateFormula(INDIRECT_BILIRUBIN_FORMULA, { Total_Bilirubin: 0.8, Direct_Bilirubin: 1.0 }), null);
const indir = evaluateFormula(INDIRECT_BILIRUBIN_FORMULA, { Total_Bilirubin: 1.2, Direct_Bilirubin: 0.4 });
assert.ok(indir != null && Math.abs(indir - 0.8) < 1e-9);
assert.equal(evaluateFormula(GLOBULIN_FORMULA, { Total_Protein: 5.0, Albumin: 5.5 }), null);

// 4. Topological sort & cycle detection (H6)
const outOfOrder = [
  { id: "1", formulaAlias: "AG_Ratio", formula: "Albumin / Globulin" },
  { id: "2", formulaAlias: "Globulin", formula: "Total_Protein - Albumin" },
  { id: "3", formulaAlias: "Albumin", formula: null },
  { id: "4", formulaAlias: "Total_Protein", formula: null }
];
const topo = topologicalSortParameters(outOfOrder);
assert.equal(topo.cycleError, undefined);
const idxGlob = topo.sorted.findIndex((p) => p.formulaAlias === "Globulin");
const idxAg = topo.sorted.findIndex((p) => p.formulaAlias === "AG_Ratio");
assert.ok(idxGlob < idxAg, "Globulin must be evaluated before AG_Ratio");

const cyclic = [
  { id: "1", formulaAlias: "A", formula: "B + 1" },
  { id: "2", formulaAlias: "B", formula: "A + 1" }
];
const cyclicRes = topologicalSortParameters(cyclic);
assert.ok(cyclicRes.cycleError?.includes("Circular"));

// 5. Syntax validation
assert.equal(validateFormulaSyntax("pow(2, 3) + abs(-1)").valid, true);
assert.equal(validateFormulaSyntax("process.exit(1)").valid, false);
assert.equal(validateFormulaSyntax("unknownFn(1)").valid, false);

console.log("formula.engine.test.ts: all assertions passed!");
