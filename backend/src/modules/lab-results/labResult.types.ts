export type LabResultStatus =
  | "PENDING"
  | "PROCESSING"
  | "DRAFT"
  | "TECHNICIAN_APPROVED"
  | "PATHOLOGIST_APPROVED"
  | "PATHOLOGIST_VERIFIED"
  | "RERUN_REQUESTED"
  | "REJECTED";

export type DeltaCheck = {
  previousValue: number;
  changePercentage: number;
  flag: "HIGH_VARIANCE";
};

export type LabResultEntryDto = {
  id: string;
  parameterId: string;
  parameterName: string;
  unit: string | null;
  inputType: "NUMERIC" | "DROPDOWN" | "TEXT" | "FORMULA";
  dropdownOptions: string[];
  formulaAlias: string;
  formula: string | null;
  methodology: string | null;
  value: number | null;
  valueText: string | null;
  isCalculated: boolean;
  isAbnormal: boolean;
  isCritical: boolean;
  criticalDirection: "LOW" | "HIGH" | null;
  flag: "H" | "L" | "CRITICAL" | null;
  referenceMin: number | null;
  referenceMax: number | null;
  referenceRange: string;
  criticalLow: number | null;
  criticalHigh: number | null;
  deltaCheck: DeltaCheck | null;
  criticalAckNote: string | null;
};

export type PendingLabResultRow = {
  labResultId: string;
  orderId: string;
  orderNumber: string;
  patientId: string;
  patientName: string;
  patientUhid: string;
  patientPhone: string | null;
  patientGender: "MALE" | "FEMALE" | "OTHER" | null;
  /** Completed whole years (never fractional). */
  patientAgeYears: number | null;
  /** Clinical display, e.g. "41Y", "8M", "12D". */
  patientAgeCompact: string | null;
  patientDob: string | null;
  testId: string;
  testName: string;
  testInterpretation: string | null;
  testSampleType: string | null;
  departmentId: string;
  departmentName: string;
  status: LabResultStatus;
  technicianNote: string | null;
  referredDoctor: string | null;
  sampleCollectedAt: string | null;
  sampleReceivedAt: string | null;
  sampleType: string | null;
  sampleQuality: string | null;
  verifiedAt: string | null;
  pathologistName: string | null;
  pathologistLicense: string | null;
  pathologistSignatureUrl: string | null;
  /** Pathologist who verified (signed) this result; the only identity a report may print as signer. */
  pathologistUserId: string | null;
  approvedByUserId: string | null;
  entries: LabResultEntryDto[];
};

export type SaveDraftInput = {
  labResultId: string;
  technicianNote?: string | null;
  entries: Array<{
    parameterId: string;
    value?: number | null;
    valueText?: string | null;
    criticalAckNote?: string | null;
  }>;
};

export type PathologistProfile = {
  userId: string;
  fullName: string;
  medicalLicenseNumber: string;
  digitalSignatureUrl: string | null;
};

export type BatchVerifyInput = {
  labResultIds: string[];
};

export type RerunInput = {
  labResultId: string;
  instructions: string;
};
