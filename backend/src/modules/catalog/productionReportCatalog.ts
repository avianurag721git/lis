import { randomUUID } from "crypto";
import { db, type DbClient } from "../../database/postgres";
import { aliasFromParameterName } from "../lab-results/formula.engine";
import { applyDefaultMethodologies } from "./methodologyDefaults";

type Gender = "ALL" | "MALE" | "FEMALE" | "OTHER";
type InputType = "NUMERIC" | "DROPDOWN" | "TEXT" | "FORMULA";

export type CatalogRange = {
  gender: Gender;
  ageMin: number | null;
  ageMax: number | null;
  normalMin: number | null;
  normalMax: number | null;
};

export type CatalogParameterSpec = {
  name: string;
  aliases: string[];
  unit: string | null;
  inputType?: InputType;
  formulaAlias?: string;
  formula?: string;
  formulaFrom?: Record<string, string[]>;
  dropdownOptions?: string[];
  methodology?: string;
  referenceText?: string;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  ranges?: CatalogRange[];
};

export type CatalogTestSpec = {
  department: string;
  departmentAliases: string[];
  name: string;
  nameAliases: string[];
  code: string;
  codeAliases: string[];
  sampleType: string;
  tubeColor: string;
  priceMinor: number;
  interpretation: string;
  parameters: CatalogParameterSpec[];
};

const range = (
  gender: Gender,
  ageMin: number | null,
  ageMax: number | null,
  normalMin: number | null,
  normalMax: number | null
): CatalogRange => ({ gender, ageMin, ageMax, normalMin, normalMax });

const allAges = (min: number | null, max: number | null): CatalogRange[] => [range("ALL", 0, 120, min, max)];
const bySexAdult = (
  male: [number | null, number | null],
  female: [number | null, number | null]
): CatalogRange[] => [
  range("MALE", 18, 120, male[0], male[1]),
  range("FEMALE", 18, 120, female[0], female[1]),
  range("OTHER", 18, 120, female[0], female[1])
];

const CBC_INTERPRETATION =
  "Complete blood count (CBC) is used to assess overall health and to look for conditions such as anaemia, infection and leukaemia. It measures red blood cells, white blood cells, haemoglobin, haematocrit and platelets.";

const LFT_INTERPRETATION =
  "Total and direct bilirubin help diagnose and follow jaundice. Raised SGPT/SGOT can reflect liver injury. Alkaline phosphatase may rise in biliary obstruction and bone disease. Low albumin can occur with liver impairment, nephrosis, malnutrition and pregnancy.";

const KFT_INTERPRETATION =
  "The kidney panel assesses excretion of urea, creatinine and uric acid, fluid and electrolyte balance, and related proteins. Results help identify renal disease, monitor treatment and follow progression, and should be interpreted with the clinical picture.";

const RBS_INTERPRETATION =
  "Random blood sugar may be collected at any time of day. A raised value can indicate hyperglycaemia and should be correlated with symptoms, fasting glucose or HbA1c as advised by the treating doctor.";

const WIDAL_INTERPRETATION =
  'Titres of 1:80 and above for "O" antigen and 1:160 and above for "H" antigen are generally considered significant. Interpret with clinical findings; a single titre is not diagnostic on its own.';

const BLOOD_GROUP_INTERPRETATION =
  "Slide grouping has limitations. Reverse typing or a confirmatory ABO/D method is suggested when the result is unexpected or required for transfusion.";

const LIPID_INTERPRETATION =
  "Lipid values are classified using standard adult risk bands. Desirable total cholesterol is below 200 mg/dL. Interpret with cardiovascular risk factors and fasting status.";

const THYROID_INTERPRETATION =
  "Thyroid results use non-pregnant adult intervals by default. Pregnancy trimester ranges are printed for reference and should be selected in Test Studio when reporting antenatal patients.";

/**
 * Master catalog derived from the lab's live report formats: CBC, LFT, KFT, lipid, thyroid,
 * random sugar, electrolytes, blood group and Widal. Labs can edit every field after install.
 */
export const PRODUCTION_REPORT_CATALOG: readonly CatalogTestSpec[] = [
  {
    department: "Hematology",
    departmentAliases: ["hematology", "haematology", "haematology examination"],
    name: "Complete Blood Count (CBC)",
    nameAliases: ["complete blood count (cbc)", "complete blood count", "cbc", "haemogram", "hemogram"],
    code: "CBC001",
    codeAliases: ["CBC001", "CBC"],
    sampleType: "EDTA Blood",
    tubeColor: "PURPLE",
    priceMinor: 35000,
    interpretation: CBC_INTERPRETATION,
    parameters: [
      {
        name: "Hemoglobin",
        aliases: ["hemoglobin", "haemoglobin", "haemoglobin (hb%)", "hb", "hb%"],
        unit: "g/dL",
        formulaAlias: "Hemoglobin",
        methodology: "Automated (SLS method)",
        criticalLow: 7,
        ranges: [
          range("ALL", 0, 12, 11.0, 15.0),
          range("MALE", 12, 120, 11.0, 15.0),
          range("FEMALE", 12, 120, 11.0, 15.0),
          range("OTHER", 12, 120, 11.0, 15.0)
        ]
      },
      {
        name: "WBC Total Count",
        aliases: ["wbc total count", "wbc", "total leucocyte count (wbc)", "tlc", "total leukocyte count"],
        unit: "/cumm",
        formulaAlias: "WBC",
        methodology: "Microscopy & Automated (Impedance)",
        criticalLow: 2000,
        criticalHigh: 30000,
        ranges: allAges(4000, 11000)
      },
      {
        name: "Neutrophils %",
        aliases: ["neutrophils %", "neutrophils", "neutrophil"],
        unit: "%",
        formulaAlias: "Neutrophils",
        methodology: "Microscopy & Automated",
        ranges: [range("ALL", 0, 12, 38, 68), range("ALL", 12, 120, 40, 80)]
      },
      {
        name: "Lymphocytes %",
        aliases: ["lymphocytes %", "lymphocytes", "lymphocyte"],
        unit: "%",
        formulaAlias: "Lymphocytes",
        methodology: "Microscopy & Automated",
        ranges: [range("ALL", 0, 12, 25, 54), range("ALL", 12, 120, 20, 40)]
      },
      {
        name: "Eosinophils %",
        aliases: ["eosinophils %", "eosinophils", "eosinophil"],
        unit: "%",
        formulaAlias: "Eosinophils",
        methodology: "Microscopy & Automated",
        ranges: allAges(1, 6)
      },
      {
        name: "Monocytes %",
        aliases: ["monocytes %", "monocytes", "monocyte"],
        unit: "%",
        formulaAlias: "Monocytes",
        methodology: "Microscopy & Automated",
        ranges: allAges(1, 7)
      },
      {
        name: "Basophils %",
        aliases: ["basophils %", "basophils", "basophil"],
        unit: "%",
        formulaAlias: "Basophils",
        methodology: "Microscopy & Automated",
        ranges: allAges(0, 2)
      },
      {
        name: "Absolute Neutrophil",
        aliases: ["absolute neutrophil", "absolute neutrophils", "neutrophils absolute", "neutrophil absolute", "anc"],
        unit: "/cumm",
        inputType: "FORMULA",
        formulaAlias: "Absolute_Neutrophil",
        formulaFrom: { wbc: ["wbc total count", "wbc"], neut: ["neutrophils %", "neutrophils"] },
        methodology: "Calculated",
        ranges: allAges(2000, 7000)
      },
      {
        name: "Absolute Lymphocyte",
        aliases: ["absolute lymphocyte", "absolute lymphocytes", "lymphocytes absolute", "lymphocyte absolute", "alc"],
        unit: "/cumm",
        inputType: "FORMULA",
        formulaAlias: "Absolute_Lymphocyte",
        formulaFrom: { wbc: ["wbc total count", "wbc"], lymph: ["lymphocytes %", "lymphocytes"] },
        methodology: "Calculated",
        ranges: allAges(1000, 3000)
      },
      {
        name: "Absolute Eosinophil",
        aliases: ["absolute eosinophil", "absolute eosinophils", "eosinophils absolute", "aec"],
        unit: "/cumm",
        inputType: "FORMULA",
        formulaAlias: "Absolute_Eosinophil",
        formulaFrom: { wbc: ["wbc total count", "wbc"], eos: ["eosinophils %", "eosinophils"] },
        methodology: "Calculated",
        ranges: allAges(20, 500)
      },
      {
        name: "Absolute Monocyte",
        aliases: ["absolute monocyte", "absolute monocytes", "monocytes absolute"],
        unit: "/cumm",
        inputType: "FORMULA",
        formulaAlias: "Absolute_Monocyte",
        formulaFrom: { wbc: ["wbc total count", "wbc"], mono: ["monocytes %", "monocytes"] },
        methodology: "Calculated",
        ranges: allAges(20, 1000)
      },
      {
        name: "PCV (Packed Cell Volume)",
        aliases: ["pcv (packed cell volume)", "pcv", "hematocrit (hct)", "haematocrit", "hct"],
        unit: "%",
        formulaAlias: "PCV",
        methodology: "Calculated",
        ranges: [
          range("ALL", 0, 12, 33, 45),
          range("MALE", 12, 120, 38, 50),
          range("FEMALE", 12, 120, 33, 45),
          range("OTHER", 12, 120, 33, 45)
        ]
      },
      {
        name: "MCV",
        aliases: ["mcv", "mcv (mean corpuscular volume)"],
        unit: "fL",
        formulaAlias: "MCV",
        methodology: "Calculated",
        ranges: allAges(82, 100)
      },
      {
        name: "MCH",
        aliases: ["mch", "mch (mean corpuscular hb)"],
        unit: "pg",
        formulaAlias: "MCH",
        methodology: "Calculated",
        ranges: allAges(27, 34)
      },
      {
        name: "MCHC",
        aliases: ["mchc", "mchc (mean corp. hb conc.)"],
        unit: "g/dL",
        formulaAlias: "MCHC",
        methodology: "Calculated",
        ranges: allAges(30, 36)
      },
      {
        name: "RDW-CV",
        aliases: ["rdw-cv", "rdw", "rdw cv"],
        unit: "%",
        formulaAlias: "RDW_CV",
        methodology: "Calculated",
        ranges: allAges(11.5, 14.5)
      },
      {
        name: "RBC Count",
        aliases: ["rbc count", "rbc"],
        unit: "million/cumm",
        formulaAlias: "RBC",
        methodology: "DC Detection Method",
        ranges: [
          range("ALL", 0, 12, 4.1, 5.3),
          range("MALE", 12, 120, 4.2, 6.1),
          range("FEMALE", 12, 120, 4.1, 5.3),
          range("OTHER", 12, 120, 4.1, 5.3)
        ]
      },
      {
        name: "Platelet Count",
        aliases: ["platelet count", "platelet", "platelets"],
        unit: "lakhs/cumm",
        formulaAlias: "Platelet",
        methodology: "Microscopy & Automated (DC detection method)",
        criticalLow: 0.5,
        ranges: allAges(1.5, 4.5)
      },
      {
        name: "P-LCR",
        aliases: ["p-lcr", "p lcr", "plcr"],
        unit: "%",
        formulaAlias: "P_LCR",
        methodology: "Calculated",
        ranges: allAges(12, 42)
      }
    ]
  },
  {
    department: "Hematology",
    departmentAliases: ["hematology", "haematology"],
    name: "Blood Group (ABO & Rh)",
    nameAliases: ["blood group (abo & rh)", "blood group", "abo blood group", "blood grouping"],
    code: "BG001",
    codeAliases: ["BG001", "BG", "ABO"],
    sampleType: "EDTA Blood",
    tubeColor: "PURPLE",
    priceMinor: 15000,
    interpretation: BLOOD_GROUP_INTERPRETATION,
    parameters: [
      {
        name: "ABO Blood Group",
        aliases: ["abo blood group", "abo", "blood group"],
        unit: null,
        inputType: "DROPDOWN",
        dropdownOptions: ["A", "B", "AB", "O"],
        methodology: "Slide method"
      },
      {
        name: "Rh(D) Factor",
        aliases: ["rh(d) factor", "rh factor", "rh(d)", "rh"],
        unit: null,
        inputType: "DROPDOWN",
        dropdownOptions: ["Positive", "Negative"],
        methodology: "Slide method"
      }
    ]
  },
  {
    department: "Diabetic Profile",
    departmentAliases: ["diabetic profile", "diabetes"],
    name: "Blood Sugar Random",
    nameAliases: ["blood sugar random", "random blood sugar", "glucose random", "rbs"],
    code: "RBS001",
    codeAliases: ["RBS001", "RBS", "GLU_R"],
    sampleType: "Fluoride Plasma",
    tubeColor: "GREY",
    priceMinor: 12000,
    interpretation: RBS_INTERPRETATION,
    parameters: [
      {
        name: "Blood Sugar Random",
        aliases: ["blood sugar random", "random blood sugar", "glucose random", "rbs"],
        unit: "mg/dL",
        formulaAlias: "RBS",
        methodology: "Glucose oxidase peroxidase",
        criticalLow: 40,
        criticalHigh: 400,
        ranges: allAges(70, 150)
      }
    ]
  },
  {
    department: "Biochemistry",
    departmentAliases: ["biochemistry", "bio-chemistry", "bio chemistry"],
    name: "Glucose (Fasting)",
    nameAliases: ["glucose (fasting)", "fasting blood sugar", "fbs", "glucose fasting"],
    code: "GLU_F",
    codeAliases: ["GLU_F", "FBS", "FBS001"],
    sampleType: "Fluoride Plasma",
    tubeColor: "GREY",
    priceMinor: 12000,
    interpretation: "Fasting glucose is collected after 8–10 hours of fasting. Interpret with HbA1c and clinical findings.",
    parameters: [
      {
        name: "Glucose (Fasting)",
        aliases: ["glucose (fasting)", "fasting blood sugar", "fbs"],
        unit: "mg/dL",
        formulaAlias: "FBS",
        methodology: "GOD-POD",
        criticalLow: 40,
        criticalHigh: 400,
        ranges: allAges(70, 99)
      }
    ]
  },
  {
    department: "Biochemistry",
    departmentAliases: ["biochemistry", "bio-chemistry"],
    name: "Liver Function Test (LFT)",
    nameAliases: ["liver function test (lft)", "liver function test", "lft panel", "lft"],
    code: "LFT001",
    codeAliases: ["LFT001", "LFT"],
    sampleType: "Serum",
    tubeColor: "GOLD",
    priceMinor: 90000,
    interpretation: LFT_INTERPRETATION,
    parameters: [
      {
        name: "Bilirubin Total",
        aliases: ["bilirubin total", "total bilirubin"],
        unit: "mg/dL",
        formulaAlias: "Bilirubin_Total",
        methodology: "Diazo Reaction",
        ranges: [range("ALL", 0, 18, 0.2, 1.2), range("ALL", 18, 120, 0.2, 1.4)]
      },
      {
        name: "Bilirubin Direct",
        aliases: ["bilirubin direct", "direct bilirubin"],
        unit: "mg/dL",
        formulaAlias: "Bilirubin_Direct",
        methodology: "Diazo Reaction",
        ranges: allAges(0.2, 0.4)
      },
      {
        name: "Bilirubin Indirect",
        aliases: ["bilirubin indirect", "serum bilirubin (indirect)", "indirect bilirubin"],
        unit: "mg/dL",
        inputType: "FORMULA",
        formulaAlias: "Bilirubin_Indirect",
        formulaFrom: { total: ["bilirubin total", "total bilirubin"], direct: ["bilirubin direct", "direct bilirubin"] },
        methodology: "Calculated",
        ranges: allAges(0.2, 0.8)
      },
      {
        name: "SGPT/ALT",
        aliases: ["sgpt/alt", "sgpt", "sgpt (alt)", "alt (sgpt)", "alt", "s.g.p.t."],
        unit: "IU/L",
        formulaAlias: "SGPT",
        methodology: "Modified UV-IFCC",
        ranges: allAges(0, 45)
      },
      {
        name: "SGOT/AST",
        aliases: ["sgot/ast", "sgot", "sgot (ast)", "ast (sgot)", "ast", "s.g.o.t."],
        unit: "IU/L",
        formulaAlias: "SGOT",
        methodology: "Modified UV-IFCC",
        ranges: allAges(0, 40)
      },
      {
        name: "Alkaline Phosphatase",
        aliases: ["alkaline phosphatase", "alp"],
        unit: "IU/L",
        formulaAlias: "ALP",
        methodology: "IFCC",
        ranges: [range("ALL", 0, 18, 51, 332), range("ALL", 18, 120, 52, 171)]
      },
      {
        name: "Total Protein",
        aliases: ["total protein", "serum protein (total)", "serum protein"],
        unit: "g/dL",
        formulaAlias: "Total_Protein",
        methodology: "Biuret",
        ranges: allAges(6.2, 8.3)
      },
      {
        name: "Albumin",
        aliases: ["albumin", "serum albumin"],
        unit: "g/dL",
        formulaAlias: "Albumin",
        methodology: "BCG dye method",
        ranges: allAges(3.5, 5.5)
      },
      {
        name: "Globulin",
        aliases: ["globulin", "serum globulin"],
        unit: "g/dL",
        inputType: "FORMULA",
        formulaAlias: "Globulin",
        formulaFrom: { protein: ["total protein", "serum protein (total)"], albumin: ["albumin", "serum albumin"] },
        methodology: "Calculated",
        ranges: allAges(2.0, 3.5)
      },
      {
        name: "A/G Ratio",
        aliases: ["a/g ratio", "ag ratio", "serum a/g ratio"],
        unit: "ratio",
        inputType: "FORMULA",
        formulaAlias: "AG_Ratio",
        formulaFrom: { albumin: ["albumin", "serum albumin"], globulin: ["globulin", "serum globulin"] },
        methodology: "Calculated",
        ranges: allAges(0.9, 2.0)
      }
    ]
  },
  {
    department: "Biochemistry",
    departmentAliases: ["biochemistry", "bio-chemistry"],
    name: "Kidney Function Test (KFT)",
    nameAliases: ["kidney function test (kft)", "kidney function test", "kft panel", "kft", "kidney panel, kft, serum"],
    code: "KFT001",
    codeAliases: ["KFT001", "KFT"],
    sampleType: "Serum",
    tubeColor: "GOLD",
    priceMinor: 80000,
    interpretation: KFT_INTERPRETATION,
    parameters: [
      {
        name: "Blood Urea",
        aliases: ["blood urea", "urea", "serum urea"],
        unit: "mg/dL",
        formulaAlias: "Urea",
        methodology: "Diacetyl monoxime",
        ranges: allAges(13, 45)
      },
      {
        name: "Serum Creatinine",
        aliases: ["serum creatinine", "creatinine", "creatnine"],
        unit: "mg/dL",
        formulaAlias: "Creatinine",
        methodology: "Jaffe method",
        ranges: [range("ALL", 0, 12, 0.3, 0.7), range("ALL", 12, 120, 0.6, 1.4)]
      },
      {
        name: "BUN",
        aliases: ["bun", "blood urea nitrogen"],
        unit: "mg/dL",
        inputType: "FORMULA",
        formulaAlias: "BUN",
        formulaFrom: { urea: ["blood urea", "urea"] },
        methodology: "Calculated (Urea / 2.14)",
        ranges: allAges(6, 23)
      },
      {
        name: "Uric Acid",
        aliases: ["uric acid"],
        unit: "mg/dL",
        formulaAlias: "Uric_Acid",
        methodology: "Uricase",
        ranges: allAges(3.5, 7.2)
      },
      {
        name: "Total Protein",
        aliases: ["total protein", "serum protein (total)"],
        unit: "g/dL",
        formulaAlias: "Total_Protein",
        methodology: "Biuret",
        ranges: allAges(6.2, 8.3)
      },
      {
        name: "Albumin",
        aliases: ["albumin", "serum albumin"],
        unit: "g/dL",
        formulaAlias: "Albumin",
        methodology: "BCG dye method",
        ranges: allAges(3.5, 5.5)
      },
      {
        name: "Globulin",
        aliases: ["globulin", "serum globulin"],
        unit: "g/dL",
        inputType: "FORMULA",
        formulaAlias: "Globulin",
        formulaFrom: { protein: ["total protein"], albumin: ["albumin"] },
        methodology: "Calculated",
        ranges: allAges(2.0, 3.5)
      },
      {
        name: "A/G Ratio",
        aliases: ["a/g ratio", "ag ratio"],
        unit: "ratio",
        inputType: "FORMULA",
        formulaAlias: "AG_Ratio",
        formulaFrom: { albumin: ["albumin"], globulin: ["globulin"] },
        methodology: "Calculated",
        ranges: allAges(0.9, 2.0)
      },
      {
        name: "Calcium Total",
        aliases: ["calcium total", "calcium", "serum calcium"],
        unit: "mg/dL",
        formulaAlias: "Calcium",
        methodology: "Arsenazo III",
        ranges: allAges(8.0, 11.0)
      },
      {
        name: "Phosphorus",
        aliases: ["phosphorus", "phosphate", "serum phosphorus"],
        unit: "mg/dL",
        formulaAlias: "Phosphorus",
        methodology: "Phosphomolybdate",
        ranges: allAges(2.5, 5.5)
      },
      {
        name: "Serum Sodium",
        aliases: ["serum sodium", "sodium", "sodium (na)"],
        unit: "mEq/L",
        formulaAlias: "Sodium",
        methodology: "Ion Selective Electrode",
        criticalLow: 120,
        criticalHigh: 160,
        ranges: allAges(135, 148)
      },
      {
        name: "Serum Potassium",
        aliases: ["serum potassium", "potassium", "potassium (k)"],
        unit: "mEq/L",
        formulaAlias: "Potassium",
        methodology: "Ion Selective Electrode",
        criticalLow: 2.8,
        criticalHigh: 6.2,
        ranges: allAges(3.5, 5.1)
      },
      {
        name: "Chloride",
        aliases: ["chloride", "chloride (cl)", "serum chloride"],
        unit: "mEq/L",
        formulaAlias: "Chloride",
        methodology: "Ion Selective Electrode",
        ranges: allAges(98, 107)
      }
    ]
  },
  {
    department: "Biochemistry",
    departmentAliases: ["biochemistry", "bio-chemistry"],
    name: "Electrolytes, Serum",
    nameAliases: ["electrolytes, serum", "electrolytes", "serum electrolytes"],
    code: "EL001",
    codeAliases: ["EL001", "EL", "LYTE"],
    sampleType: "Serum",
    tubeColor: "GOLD",
    priceMinor: 40000,
    interpretation: "Serum electrolytes support assessment of fluid, acid-base and renal status. Correlate with clinical findings.",
    parameters: [
      {
        name: "Sodium",
        aliases: ["sodium", "sodium (na)", "serum sodium"],
        unit: "mEq/L",
        formulaAlias: "Sodium",
        methodology: "Ion Selective Electrode",
        criticalLow: 120,
        criticalHigh: 160,
        ranges: allAges(135, 148)
      },
      {
        name: "Potassium",
        aliases: ["potassium", "potassium (k)", "serum potassium"],
        unit: "mEq/L",
        formulaAlias: "Potassium",
        methodology: "Ion Selective Electrode",
        criticalLow: 2.8,
        criticalHigh: 6.2,
        ranges: allAges(3.5, 5.1)
      },
      {
        name: "Chloride",
        aliases: ["chloride", "chloride (cl)"],
        unit: "mEq/L",
        formulaAlias: "Chloride",
        methodology: "Ion Selective Electrode",
        ranges: allAges(98, 107)
      }
    ]
  },
  {
    department: "Biochemistry",
    departmentAliases: ["biochemistry", "bio-chemistry"],
    name: "Lipid Profile",
    nameAliases: ["lipid profile", "lipid profile, serum", "lipids"],
    code: "LIPID001",
    codeAliases: ["LIPID001", "LIPID"],
    sampleType: "Serum",
    tubeColor: "GOLD",
    priceMinor: 70000,
    interpretation: LIPID_INTERPRETATION,
    parameters: [
      {
        name: "Total Cholesterol",
        aliases: ["total cholesterol", "cholesterol, total", "cholesterol total"],
        unit: "mg/dL",
        formulaAlias: "Total_Cholesterol",
        methodology: "Cholesterol oxidase, esterase, peroxidase",
        referenceText: "< 200 Desirable\n200 - 239 Borderline\n> or = 240 High",
        ranges: allAges(0, 200)
      },
      {
        name: "Triglycerides",
        aliases: ["triglycerides"],
        unit: "mg/dL",
        formulaAlias: "Triglycerides",
        methodology: "Enzymatic, end point",
        referenceText: "< 161 Normal\n161 - 199 High\n200 - 499 Hypertriglyceridemia\n> or = 500 Very High",
        ranges: allAges(0, 161)
      },
      {
        name: "HDL Cholesterol",
        aliases: ["hdl cholesterol", "hdl"],
        unit: "mg/dL",
        formulaAlias: "HDL",
        methodology: "Direct measure - PEG",
        ranges: [range("MALE", 0, 120, 40, 88), range("FEMALE", 0, 120, 42, 88), range("OTHER", 0, 120, 42, 88)]
      },
      {
        name: "LDL",
        aliases: ["ldl", "ldl cholesterol", "ldl cholesterol, direct"],
        unit: "mg/dL",
        inputType: "FORMULA",
        formulaAlias: "LDL",
        formulaFrom: {
          tc: ["total cholesterol"],
          hdl: ["hdl cholesterol", "hdl"],
          tg: ["triglycerides"]
        },
        methodology: "Calculated (Friedewald)",
        referenceText:
          "< 100 Optimal\n100 - 129 Near or above optimal\n130 - 159 Borderline High\n160 - 189 High\n>/= 190 Very High",
        ranges: allAges(0, 100)
      },
      {
        name: "VLDL",
        aliases: ["vldl", "very low density lipoprotein"],
        unit: "mg/dL",
        inputType: "FORMULA",
        formulaAlias: "VLDL",
        formulaFrom: { tg: ["triglycerides"] },
        methodology: "Calculated (Triglycerides / 5)",
        ranges: allAges(0, 30)
      },
      {
        name: "Non HDL Cholesterol",
        aliases: ["non hdl cholesterol", "non-hdl cholesterol", "non hdl"],
        unit: "mg/dL",
        inputType: "FORMULA",
        formulaAlias: "Non_HDL",
        formulaFrom: { tc: ["total cholesterol"], hdl: ["hdl cholesterol", "hdl"] },
        methodology: "Calculated",
        referenceText:
          "Desirable: Less than 130\nAbove Desirable: 130 - 159\nBorderline High: 160 - 189\nHigh: 190 - 219\nVery high: > or = 220",
        ranges: allAges(0, 130)
      },
      {
        name: "Chol/HDL Ratio",
        aliases: ["chol/hdl ratio", "chol/hdl", "tc/hdl"],
        unit: "ratio",
        inputType: "FORMULA",
        formulaAlias: "Chol_HDL",
        formulaFrom: { tc: ["total cholesterol"], hdl: ["hdl cholesterol", "hdl"] },
        methodology: "Calculated",
        referenceText: "3.3 - 4.4 Low Risk\n4.5 - 7.0 Average Risk\n7.1 - 11.0 Moderate Risk\n> 11.0 High Risk",
        ranges: allAges(3.3, 4.4)
      },
      {
        name: "LDL/HDL Ratio",
        aliases: ["ldl/hdl ratio", "ldl/hdl"],
        unit: "ratio",
        inputType: "FORMULA",
        formulaAlias: "LDL_HDL",
        formulaFrom: { ldl: ["ldl"], hdl: ["hdl cholesterol", "hdl"] },
        methodology: "Calculated",
        referenceText: "0.5 - 3.0 Desirable/Low Risk\n3.1 - 6.0 Borderline/Moderate Risk\n> 6.0 High Risk",
        ranges: allAges(0.5, 3.0)
      }
    ]
  },
  {
    department: "Hormone",
    departmentAliases: ["hormone", "specialised chemistry - hormone", "specialized chemistry - hormone"],
    name: "Thyroid Panel (T3, T4, TSH)",
    nameAliases: ["thyroid panel (t3, t4, tsh)", "thyroid panel", "thyroid profile", "thyroid"],
    code: "THYROID001",
    codeAliases: ["THYROID001", "THY", "TFT"],
    sampleType: "Serum",
    tubeColor: "RED",
    priceMinor: 60000,
    interpretation: THYROID_INTERPRETATION,
    parameters: [
      {
        name: "T3",
        aliases: ["t3", "total t3"],
        unit: "ng/dL",
        formulaAlias: "T3",
        methodology: "Chemiluminescent immunoassay (CLIA)",
        referenceText:
          "Non-Pregnant Women\n80.0 - 200.0\nPregnant Women\n1st Trimester: 105.0 - 230.0\n2nd Trimester: 129.0 - 262.0\n3rd Trimester: 135.0 - 262.0",
        ranges: allAges(80, 200)
      },
      {
        name: "T4",
        aliases: ["t4", "total t4"],
        unit: "ug/dL",
        formulaAlias: "T4",
        methodology: "Chemiluminescent immunoassay (CLIA)",
        referenceText:
          "Non-Pregnant Women\n5.10 - 14.10\nPregnant Women\n1st Trimester: 7.33 - 14.80\n2nd Trimester: 7.93 - 16.10\n3rd Trimester: 6.95 - 15.70",
        ranges: allAges(5.1, 14.1)
      },
      {
        name: "TSH",
        aliases: ["tsh", "tsh (ultrasensitive)"],
        unit: "uIU/mL",
        formulaAlias: "TSH",
        methodology: "Chemiluminescent immunoassay (CLIA)",
        referenceText:
          "Non Pregnant Women\n0.27 - 4.20\nPregnant Women (As per American Thyroid Association)\n1st Trimester 0.100 - 2.500\n2nd Trimester 0.200 - 3.000\n3rd Trimester 0.300 - 3.000",
        ranges: allAges(0.27, 4.2)
      }
    ]
  },
  {
    department: "Biochemistry",
    departmentAliases: ["biochemistry", "bio-chemistry"],
    name: "HbA1c Glycated Hemoglobin",
    nameAliases: ["hba1c glycated hemoglobin", "hba1c", "glycated hemoglobin"],
    code: "HBA1C001",
    codeAliases: ["HBA1C001", "HBA1C"],
    sampleType: "EDTA Blood",
    tubeColor: "PURPLE",
    priceMinor: 50000,
    interpretation: "HbA1c reflects average glucose over about 3 months. Values of 6.5% and above are in the diabetes range and need clinical confirmation.",
    parameters: [
      {
        name: "HbA1c",
        aliases: ["hba1c"],
        unit: "%",
        formulaAlias: "HbA1c",
        methodology: "HPLC",
        ranges: allAges(4, 5.6)
      }
    ]
  },
  {
    department: "Serology",
    departmentAliases: ["serology", "serology examination"],
    name: "Widal",
    nameAliases: ["widal", "widal test", "typhi dot"],
    code: "WIDAL001",
    codeAliases: ["WIDAL001", "WIDAL"],
    sampleType: "Serum",
    tubeColor: "RED",
    priceMinor: 25000,
    interpretation: WIDAL_INTERPRETATION,
    parameters: [
      {
        name: "S. Typhi (O)",
        aliases: ["s. typhi (o)", "typhi o", "s typhi o"],
        unit: "titre",
        inputType: "DROPDOWN",
        dropdownOptions: ["Negative", "1:20", "1:40", "1:80", "1:160", "1:320"],
        methodology: "Agglutination",
        referenceText: "Upto 1:160"
      },
      {
        name: "S. Typhi (H)",
        aliases: ["s. typhi (h)", "typhi h", "s typhi h"],
        unit: "titre",
        inputType: "DROPDOWN",
        dropdownOptions: ["Negative", "1:20", "1:40", "1:80", "1:160", "1:320"],
        methodology: "Agglutination",
        referenceText: "Upto 1:160"
      },
      {
        name: "S. Paratyphi (AH)",
        aliases: ["s. paratyphi (ah)", "paratyphi ah"],
        unit: "titre",
        inputType: "DROPDOWN",
        dropdownOptions: ["Negative", "1:20", "1:40", "1:80", "1:160", "1:320"],
        methodology: "Agglutination",
        referenceText: "Upto 1:20"
      },
      {
        name: "S. Paratyphi (BH)",
        aliases: ["s. paratyphi (bh)", "paratyphi bh"],
        unit: "titre",
        inputType: "DROPDOWN",
        dropdownOptions: ["Negative", "1:20", "1:40", "1:80", "1:160", "1:320"],
        methodology: "Agglutination",
        referenceText: "Upto 1:20"
      },
      {
        name: "Widal Result",
        aliases: ["widal result", "result"],
        unit: null,
        inputType: "DROPDOWN",
        dropdownOptions: ["Positive", "Negative"],
        methodology: "Agglutination"
      }
    ]
  }
];

export type ProductionCatalogInstallResult = {
  testsCreated: number;
  testsSkipped: number;
  testsUpdated: number;
  parametersCreated: number;
  parametersUpdated: number;
};

const DAYS_PER_YEAR = 365.25;

const norm = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const matchesAny = (value: string, aliases: string[]): boolean => {
  const n = norm(value);
  return aliases.some((alias) => norm(alias) === n);
};

const yearsToDays = (years: number | null): number | null =>
  years == null ? null : Math.round(years * DAYS_PER_YEAR);

type AssignedParam = { id: string; name: string; formulaAlias: string | null; formula: string | null };

const findAssigned = (rows: AssignedParam[], aliases: string[], preferredName?: string): AssignedParam | undefined => {
  if (preferredName) {
    const exact = rows.find((row) => norm(row.name) === norm(preferredName));
    if (exact) return exact;
  }
  return rows.find((row) => matchesAny(row.name, aliases));
};

const aliasOf = (rows: AssignedParam[], aliases: string[]): string | null => {
  const row = findAssigned(rows, aliases);
  if (!row) return null;
  return row.formulaAlias?.trim() || aliasFromParameterName(row.name);
};

const buildFormula = (spec: CatalogParameterSpec, assigned: AssignedParam[]): string | null => {
  if (spec.formula) return spec.formula;
  if (!spec.formulaFrom) return null;
  const a = (key: string): string | null => aliasOf(assigned, spec.formulaFrom?.[key] ?? []);
  switch (spec.name) {
    case "Absolute Neutrophil": {
      const wbc = a("wbc");
      const neut = a("neut");
      return wbc && neut ? `${wbc} * ${neut} / 100` : null;
    }
    case "Absolute Lymphocyte": {
      const wbc = a("wbc");
      const lymph = a("lymph");
      return wbc && lymph ? `${wbc} * ${lymph} / 100` : null;
    }
    case "Absolute Eosinophil": {
      const wbc = a("wbc");
      const eos = a("eos");
      return wbc && eos ? `${wbc} * ${eos} / 100` : null;
    }
    case "Absolute Monocyte": {
      const wbc = a("wbc");
      const mono = a("mono");
      return wbc && mono ? `${wbc} * ${mono} / 100` : null;
    }
    case "Bilirubin Indirect": {
      const total = a("total");
      const direct = a("direct");
      return total && direct ? `if(${total} < ${direct}, null, ${total} - ${direct})` : null;
    }
    case "Globulin": {
      const protein = a("protein");
      const albumin = a("albumin");
      return protein && albumin ? `if(${protein} < ${albumin}, null, ${protein} - ${albumin})` : null;
    }
    case "A/G Ratio": {
      const albumin = a("albumin");
      const globulin = a("globulin");
      return albumin && globulin ? `${albumin} / ${globulin}` : null;
    }
    case "BUN": {
      const urea = a("urea");
      return urea ? `${urea} / 2.14` : null;
    }
    case "VLDL": {
      const tg = a("tg");
      return tg ? `${tg} / 5` : null;
    }
    case "LDL": {
      const tc = a("tc");
      const hdl = a("hdl");
      const tg = a("tg");
      return tc && hdl && tg ? `if(${tg} > 400 || ${tg} < 0, null, ${tc} - ${hdl} - (${tg} / 5))` : null;
    }
    case "Non HDL Cholesterol": {
      const tc = a("tc");
      const hdl = a("hdl");
      return tc && hdl ? `${tc} - ${hdl}` : null;
    }
    case "Chol/HDL Ratio": {
      const tc = a("tc");
      const hdl = a("hdl");
      return tc && hdl ? `${tc} / ${hdl}` : null;
    }
    case "LDL/HDL Ratio": {
      const ldl = a("ldl");
      const hdl = a("hdl");
      return ldl && hdl ? `${ldl} / ${hdl}` : null;
    }
    default:
      return spec.formula ?? null;
  }
};

const ensureDepartment = async (client: DbClient, tenantId: string, spec: CatalogTestSpec): Promise<string> => {
  const existing = (
    await client.query(`SELECT id, name FROM departments WHERE tenant_id = $1`, [tenantId])
  ).rows as Array<{ id: string; name: string }>;
  const found = existing.find(
    (d) => matchesAny(d.name, [spec.department, ...spec.departmentAliases]) || norm(d.name) === norm(spec.department)
  );
  if (found) return found.id;
  const id = randomUUID();
  await client.query(`INSERT INTO departments (id, tenant_id, name) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, name) DO NOTHING`, [
    id,
    tenantId,
    spec.department
  ]);
  const row = (
    await client.query(`SELECT id FROM departments WHERE tenant_id = $1 AND name = $2 LIMIT 1`, [tenantId, spec.department])
  ).rows[0] as { id: string };
  return row.id;
};

const findExistingTest = async (
  client: DbClient,
  tenantId: string,
  spec: CatalogTestSpec
): Promise<{ id: string; price_minor: number; interpretation: string | null } | null> => {
  const rows = (
    await client.query(
      `SELECT t.id, t.name, t.code, t.price_minor, t.interpretation, d.name AS department_name
       FROM tests t
       JOIN departments d ON d.id = t.department_id AND d.tenant_id = t.tenant_id
       WHERE t.tenant_id = $1`,
      [tenantId]
    )
  ).rows as Array<{
    id: string;
    name: string;
    code: string | null;
    price_minor: number;
    interpretation: string | null;
    department_name: string;
  }>;
  const byExactCode = rows.find((t) => t.code && t.code.toUpperCase() === spec.code.toUpperCase());
  if (byExactCode) return byExactCode;
  const byCode = rows.find((t) => t.code && spec.codeAliases.some((c) => c.toUpperCase() === t.code!.toUpperCase()));
  if (byCode) return byCode;
  return (
    rows.find(
      (t) =>
        matchesAny(t.name, [spec.name, ...spec.nameAliases]) &&
        matchesAny(t.department_name, [spec.department, ...spec.departmentAliases])
    ) ??
    rows.find((t) => matchesAny(t.name, [spec.name, ...spec.nameAliases])) ??
    null
  );
};

const listAssigned = async (client: DbClient, tenantId: string, testId: string): Promise<AssignedParam[]> => {
  const rows = (
    await client.query(
      `SELECT p.id, p.name, p.formula_alias, p.formula
       FROM test_parameter_assignments a
       JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1 AND a.test_id = $2
       ORDER BY a.sort_index ASC`,
      [tenantId, testId]
    )
  ).rows as Array<{ id: string; name: string; formula_alias: string | null; formula: string | null }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    formulaAlias: r.formula_alias,
    formula: r.formula
  }));
};

const replaceCatalogRanges = async (
  client: DbClient,
  tenantId: string,
  parameterId: string,
  ranges: CatalogRange[] | undefined
): Promise<void> => {
  if (!ranges?.length) return;
  await client.query(`DELETE FROM parameter_normal_ranges WHERE tenant_id = $1 AND parameter_id = $2`, [
    tenantId,
    parameterId
  ]);
  const cols = 10;
  const values: unknown[] = [];
  const tuples = ranges.map((item, idx) => {
    const base = idx * cols;
    values.push(
      randomUUID(),
      tenantId,
      parameterId,
      item.gender,
      item.ageMin,
      item.ageMax,
      yearsToDays(item.ageMin),
      yearsToDays(item.ageMax),
      item.normalMin,
      item.normalMax
    );
    return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10})`;
  });
  await client.query(
    `INSERT INTO parameter_normal_ranges
       (id, tenant_id, parameter_id, gender, age_min, age_max, age_min_days, age_max_days, normal_min, normal_max)
     VALUES ${tuples.join(",")}`,
    values
  );
};

const parameterAssignmentCount = async (client: DbClient, tenantId: string, parameterId: string): Promise<number> => {
  const row = (
    await client.query(
      `SELECT COUNT(*)::int AS n FROM test_parameter_assignments WHERE tenant_id = $1 AND parameter_id = $2`,
      [tenantId, parameterId]
    )
  ).rows[0] as { n: number };
  return row?.n ?? 0;
};

/**
 * Installs or aligns the sample-report catalog for one lab.
 * Prices already set by the lab are kept. Units, methods, ranges, sample types and
 * report interpretations are aligned to the live report formats so CBC, LFT, KFT,
 * lipid, thyroid, Widal and blood-group reports can be issued as printed.
 */
export const installProductionReportCatalog = async (tenantId: string): Promise<ProductionCatalogInstallResult> =>
  db.transaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('production_report_catalog:' || $1))`, [tenantId]);
    const result: ProductionCatalogInstallResult = {
      testsCreated: 0,
      testsSkipped: 0,
      testsUpdated: 0,
      parametersCreated: 0,
      parametersUpdated: 0
    };

    for (const spec of PRODUCTION_REPORT_CATALOG) {
      const departmentId = await ensureDepartment(client, tenantId, spec);
      let test = await findExistingTest(client, tenantId, spec);
      if (!test) {
        const testId = randomUUID();
        await client.query(
          `INSERT INTO tests
             (id, tenant_id, department_id, name, code, price_minor, sample_type, tube_color, is_active, interpretation)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,$9)`,
          [
            testId,
            tenantId,
            departmentId,
            spec.name,
            spec.code,
            spec.priceMinor,
            spec.sampleType,
            spec.tubeColor,
            spec.interpretation
          ]
        );
        test = { id: testId, price_minor: spec.priceMinor, interpretation: spec.interpretation };
        result.testsCreated += 1;
      } else {
        const patchPrice = Number(test.price_minor) <= 0;
        await client.query(
          `UPDATE tests SET
             department_id = $3,
             interpretation = COALESCE(NULLIF(TRIM(interpretation), ''), $4),
             price_minor = CASE WHEN price_minor <= 0 THEN $5 ELSE price_minor END,
             sample_type = $6,
             tube_color = $7,
             is_active = TRUE,
             updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, test.id, departmentId, spec.interpretation, spec.priceMinor, spec.sampleType, spec.tubeColor]
        );
        if (!test.interpretation?.trim() || patchPrice) result.testsUpdated += 1;
        else result.testsSkipped += 1;
      }

      let assigned = await listAssigned(client, tenantId, test.id);
      let sort = assigned.length * 10;

      for (const param of spec.parameters) {
        const existing = findAssigned(assigned, [param.name, ...param.aliases], param.name);
        if (!existing) {
          const parameterId = randomUUID();
          const inputType = param.inputType ?? "NUMERIC";
          const valueType = inputType === "TEXT" || inputType === "DROPDOWN" ? "TEXT" : "NUMERIC";
          sort += 10;
          await client.query(
            `INSERT INTO parameters
               (id, tenant_id, name, unit, value_type, input_type, formula, formula_alias,
                dropdown_options, critical_low, critical_high, methodology, reference_text)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13)`,
            [
              parameterId,
              tenantId,
              param.name,
              param.unit,
              valueType,
              inputType,
              param.formula ?? null,
              param.formulaAlias ?? aliasFromParameterName(param.name),
              JSON.stringify(param.dropdownOptions ?? []),
              param.criticalLow ?? null,
              param.criticalHigh ?? null,
              param.methodology ?? null,
              param.referenceText ?? null
            ]
          );
          await client.query(
            `INSERT INTO test_parameter_assignments (id, tenant_id, test_id, parameter_id, sort_index)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (tenant_id, test_id, parameter_id) DO NOTHING`,
            [randomUUID(), tenantId, test.id, parameterId, sort]
          );
          await replaceCatalogRanges(client, tenantId, parameterId, param.ranges);
          result.parametersCreated += 1;
          assigned.push({
            id: parameterId,
            name: param.name,
            formulaAlias: param.formulaAlias ?? aliasFromParameterName(param.name),
            formula: param.formula ?? null
          });
        } else {
          const inputType = param.inputType ?? "NUMERIC";
          const valueType = inputType === "TEXT" || inputType === "DROPDOWN" ? "TEXT" : "NUMERIC";
          const exclusive = (await parameterAssignmentCount(client, tenantId, existing.id)) <= 1;
          await client.query(
            `UPDATE parameters SET
               name = CASE WHEN $3::boolean THEN $4 ELSE name END,
               unit = $5,
               value_type = $6,
               input_type = $7,
               dropdown_options = $8::jsonb,
               methodology = COALESCE($9, methodology),
               reference_text = $10,
               formula_alias = COALESCE(NULLIF(TRIM(formula_alias), ''), $11),
               critical_low = $12,
               critical_high = $13,
               updated_at = NOW()
             WHERE tenant_id = $1 AND id = $2`,
            [
              tenantId,
              existing.id,
              exclusive,
              param.name,
              param.unit,
              valueType,
              inputType,
              JSON.stringify(param.dropdownOptions ?? []),
              param.methodology ?? null,
              param.referenceText ?? null,
              param.formulaAlias ?? aliasFromParameterName(param.name),
              param.criticalLow ?? null,
              param.criticalHigh ?? null
            ]
          );
          result.parametersUpdated += 1;
          await replaceCatalogRanges(client, tenantId, existing.id, param.ranges);
        }
      }

      assigned = await listAssigned(client, tenantId, test.id);
      for (const param of spec.parameters) {
        const matches = assigned.filter((row) => matchesAny(row.name, [param.name, ...param.aliases]));
        if (matches.length < 2) continue;
        for (const extra of matches.slice(1)) {
          await client.query(
            `DELETE FROM test_parameter_assignments
             WHERE tenant_id = $1 AND test_id = $2 AND parameter_id = $3`,
            [tenantId, test.id, extra.id]
          );
        }
      }

      assigned = await listAssigned(client, tenantId, test.id);
      const keepIds = new Set<string>();
      let order = 0;
      for (const param of spec.parameters) {
        const match = findAssigned(assigned, [param.name, ...param.aliases], param.name);
        if (!match) continue;
        keepIds.add(match.id);
        order += 10;
        await client.query(
          `UPDATE test_parameter_assignments SET sort_index = $4, updated_at = NOW()
           WHERE tenant_id = $1 AND test_id = $2 AND parameter_id = $3`,
          [tenantId, test.id, match.id, order]
        );
      }
      for (const row of assigned) {
        if (keepIds.has(row.id)) continue;
        await client.query(
          `DELETE FROM test_parameter_assignments
           WHERE tenant_id = $1 AND test_id = $2 AND parameter_id = $3`,
          [tenantId, test.id, row.id]
        );
      }

      assigned = await listAssigned(client, tenantId, test.id);
      const assignedAliases = new Set(
        assigned.map((row) => (row.formulaAlias?.trim() || aliasFromParameterName(row.name)).toLowerCase())
      );
      for (const param of spec.parameters) {
        if (!param.formulaFrom && !param.formula) continue;
        const existing = findAssigned(assigned, [param.name, ...param.aliases], param.name);
        if (!existing) continue;
        const formula = buildFormula(param, assigned);
        if (!formula) continue;
        const current = existing.formula?.trim() ?? "";
        const identifiers = current.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
        const broken = identifiers.some(
          (id) =>
            !["if", "null", "min", "max", "pow", "abs", "AGE", "SEX"].includes(id) &&
            !assignedAliases.has(id.toLowerCase())
        );
        if (current && !broken) continue;
        await client.query(
          `UPDATE parameters SET formula = $3, input_type = 'FORMULA', updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, existing.id, formula]
        );
      }
    }

    const canonicalIds = new Set<string>();
    for (const spec of PRODUCTION_REPORT_CATALOG) {
      const canonical = await findExistingTest(client, tenantId, spec);
      if (canonical) canonicalIds.add(canonical.id);
    }
    const allTests = (
      await client.query(`SELECT id, name, code FROM tests WHERE tenant_id = $1`, [tenantId])
    ).rows as Array<{ id: string; name: string; code: string | null }>;
    for (const spec of PRODUCTION_REPORT_CATALOG) {
      const canonical = await findExistingTest(client, tenantId, spec);
      for (const row of allTests) {
        if (canonicalIds.has(row.id)) continue;
        const codeHit = Boolean(row.code && spec.codeAliases.some((code) => code.toUpperCase() === row.code!.toUpperCase()));
        const nameHit = matchesAny(row.name, [spec.name, ...spec.nameAliases]);
        if (!codeHit && !nameHit) continue;
        const legacyName = row.name.includes("(Legacy)") ? row.name : `${row.name} (Legacy)`;
        await client.query(
          `UPDATE tests SET is_active = FALSE, name = $3, updated_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, row.id, legacyName]
        );
        if (!canonical) continue;
        const packageRows = (
          await client.query(
            `SELECT package_id FROM test_package_items WHERE tenant_id = $1 AND test_id = $2`,
            [tenantId, row.id]
          )
        ).rows as Array<{ package_id: string }>;
        for (const pkgRow of packageRows) {
          await client.query(
            `INSERT INTO test_package_items (id, tenant_id, package_id, test_id)
             VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, package_id, test_id) DO NOTHING`,
            [randomUUID(), tenantId, pkgRow.package_id, canonical.id]
          );
        }
      }
    }

    await client.query(
      `UPDATE tests SET is_active = FALSE, updated_at = NOW()
       WHERE tenant_id = $1 AND name ILIKE '%(Legacy)%' AND is_active = TRUE`,
      [tenantId]
    );
    await client.query(
      `DELETE FROM test_package_items i
       USING tests t
       WHERE i.tenant_id = $1 AND t.tenant_id = i.tenant_id AND t.id = i.test_id AND t.is_active = FALSE`,
      [tenantId]
    );

    const packageTests = ["CBC001", "LFT001", "KFT001", "LIPID001", "THYROID001", "RBS001", "BG001", "WIDAL001"];
    const pkg = (
      await client.query(`SELECT id FROM test_packages WHERE tenant_id = $1 AND code = 'RPTPKG' LIMIT 1`, [tenantId])
    ).rows[0] as { id: string } | undefined;
    const packageId = pkg?.id ?? randomUUID();
    if (!pkg) {
      await client.query(
        `INSERT INTO test_packages (id, tenant_id, name, code, price_minor)
         VALUES ($1,$2,$3,$4,$5)`,
        [packageId, tenantId, "Routine Report Panel", "RPTPKG", 280000]
      );
    }
    for (const code of packageTests) {
      const spec = PRODUCTION_REPORT_CATALOG.find((item) => item.code === code);
      const testRow = spec ? await findExistingTest(client, tenantId, spec) : null;
      if (!testRow) continue;
      await client.query(
        `INSERT INTO test_package_items (id, tenant_id, package_id, test_id)
         VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, package_id, test_id) DO NOTHING`,
        [randomUUID(), tenantId, packageId, testRow.id]
      );
    }

    await applyDefaultMethodologies(client, tenantId);
    return result;
  });

/** True when a lab is missing a sample-report test or still has an outdated parameter panel. */
export const reportCatalogNeedsAlign = async (tenantId: string): Promise<boolean> => {
  const [testRes, assignedRes] = await Promise.all([
    db.query(
      `SELECT t.id, t.name, t.code, t.is_active
       FROM tests t
       WHERE t.tenant_id = $1`,
      [tenantId]
    ),
    db.query(
      `SELECT a.test_id, p.name, a.sort_index
       FROM test_parameter_assignments a
       JOIN parameters p ON p.id = a.parameter_id AND p.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1
       ORDER BY a.sort_index ASC, p.name ASC`,
      [tenantId]
    )
  ]);
  const tests = testRes.rows as Array<{ id: string; name: string; code: string | null; is_active: boolean }>;
  const assignments = assignedRes.rows as Array<{ test_id: string; name: string; sort_index: number }>;

  for (const spec of PRODUCTION_REPORT_CATALOG) {
    const match =
      tests.find((t) => t.code && t.code.toUpperCase() === spec.code.toUpperCase()) ??
      tests.find((t) => t.code && spec.codeAliases.some((code) => code.toUpperCase() === t.code!.toUpperCase())) ??
      tests.find((t) => matchesAny(t.name, [spec.name, ...spec.nameAliases]));
    if (!match || !match.is_active) return true;
    const assigned = assignments.filter((row) => row.test_id === match.id);
    if (assigned.length !== spec.parameters.length) return true;
    const sorts = assigned.map((row) => Number(row.sort_index));
    if (new Set(sorts).size !== sorts.length) return true;
    for (let i = 0; i < spec.parameters.length; i++) {
      if (norm(assigned[i]!.name) !== norm(spec.parameters[i]!.name)) return true;
    }
  }
  return false;
};
