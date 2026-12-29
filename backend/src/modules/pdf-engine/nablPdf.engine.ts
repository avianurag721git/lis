import fs from "fs";
import path from "path";
import crypto from "crypto";
import PDFDocument from "pdfkit";
import { formatDateTime } from "../../common/date/dateFormat";
import { fetchSafeImage } from "../../common/security/safeFetch";
import QRCode from "qrcode";
import bwipjs from "bwip-js/node";
import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { tenantService } from "../tenant/tenant.service";
import { labResultService } from "../lab-results/labResult.service";
import { PendingLabResultRow } from "../lab-results/labResult.types";
import { reportObjectStore } from "./reportObjectStore";
import { reportLayoutTemplatesService } from "../report-templates/reportTemplates.service";
import { ensureReportSecuritySchema } from "./reportSecurity.schema";
import { aiPathologistService, flattenVerifiedResults } from "../ai-pathologist/aiPathologist.service";
import { PatientSummaryOutput } from "../ai-pathologist/aiPathologist.types";
import { TenantBranding, TenantConfiguration } from "../tenant/tenant.types";
import { defaultBranding } from "../saas/saas.types";
import {
  ReportLayoutConfig,
  ReportPatientFieldId,
  isFieldEnabled,
  parseReportLayout,
  sortedEnabled
} from "../saas/reportLayout.types";
import { formatIsoDateDisplay, resolvePatientAge } from "../../common/age/patientAge";
import { LabResultEntryDto } from "../lab-results/labResult.types";

const reportsDir = path.resolve(process.cwd(), "storage", "nabl-reports");

const PAGE = {
  left: 40,
  right: 555,
  width: 515,
  contentTop: 168,
  contentBottom: 760,
  footerY: 768
};

const ensureDir = async (): Promise<void> => {
  await fs.promises.mkdir(reportsDir, { recursive: true });
};

const encryptBuffer = (plain: Buffer): Buffer => {
  const key = crypto.createHash("sha256").update(env.reportEncryptionKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]);
};

export const decryptReportBuffer = (payload: Buffer): Buffer => {
  const key = crypto.createHash("sha256").update(env.reportEncryptionKey).digest();
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const data = payload.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
};

const formatDt = (iso: string | null | undefined): string => formatDateTime(iso);

const formatDob = (dob: string | null | undefined): string => formatIsoDateDisplay(dob);

const ageYearsForReport = (row: PendingLabResultRow): number | null => {
  try {
    const resolved = resolvePatientAge({
      dateOfBirth: row.patientDob,
      ageYears: row.patientAgeYears
    });
    return resolved.ageYears;
  } catch {
    return row.patientAgeYears != null ? Math.floor(row.patientAgeYears) : null;
  }
};

const hasReportableValue = (e: LabResultEntryDto): boolean => {
  if (e.id.startsWith("draft:")) return false;
  if (e.value != null && Number.isFinite(e.value)) return true;
  const text = e.valueText?.trim();
  return Boolean(text && text !== "—" && text !== "-");
};

/** Strip duplicated unit suffix from catalog names like "Lymphocytes %". */
const displayParameterName = (name: string, unit: string | null): string => {
  const u = unit?.trim();
  if (!u) return name;
  const trimmed = name.trim();
  if (trimmed.endsWith(` ${u}`)) return trimmed.slice(0, -(u.length + 1)).trim();
  if (trimmed.endsWith(u) && trimmed.length > u.length) {
    return trimmed.slice(0, -u.length).trim();
  }
  return trimmed;
};

/**
 * Result table columns (fixed so H/L never collides with the value).
 * Dynamic sizing based on whether the 5th 'Method' column is enabled.
 */
const resolveCol = (showMethod: boolean) => {
  if (showMethod) {
    return {
      paramX: 40,
      paramW: 130,
      resultX: 174,
      resultW: 44,
      flagX: 220,
      flagW: 16,
      unitX: 238,
      unitW: 66,
      refX: 308,
      refW: 114,
      methodX: 426,
      methodW: 119
    };
  }
  return {
    paramX: 40,
    paramW: 150,
    resultX: 195,
    resultW: 46,
    flagX: 244,
    flagW: 16,
    unitX: 264,
    unitW: 92,
    refX: 362,
    refW: 183,
    methodX: 0,
    methodW: 0
  };
};

const COL = resolveCol(false);

/** PDFKit leaves doc.x at the right after lineBreak:false cells — always reset before flow text. */
const resetFlow = (doc: PDFKit.PDFDocument): void => {
  doc.x = PAGE.left;
};

const leftText = (
  doc: PDFKit.PDFDocument,
  text: string,
  opts: {
    fontSize?: number;
    color?: string;
    font?: string;
    underline?: boolean;
    lineGap?: number;
  } = {}
): void => {
  resetFlow(doc);
  if (opts.font) doc.font(opts.font);
  if (opts.fontSize) doc.fontSize(opts.fontSize);
  if (opts.color) doc.fillColor(opts.color);
  doc.text(text, PAGE.left, doc.y, {
    width: PAGE.width,
    align: "left",
    lineBreak: true,
    underline: opts.underline,
    lineGap: opts.lineGap
  });
};

const fetchImageBuffer = async (url: string): Promise<Buffer | null> => {
  try {
    if (url.startsWith("data:image/")) {
      const b64 = url.split(",")[1];
      if (!b64) return null;
      return Buffer.from(b64, "base64");
    }
    // Tenant-supplied logo/signature URLs: public https only, re-checked against internal ranges.
    if (url.startsWith("https://")) {
      return await fetchSafeImage(url);
    }
    if (url.startsWith("http://")) {
      return null;
    }
    // Local assets only from the app's own storage/public folders (never arbitrary paths).
    const resolved = path.resolve(url);
    const allowedRoots = [path.resolve(process.cwd(), "storage"), path.resolve(process.cwd(), "public")];
    if (allowedRoots.some((root) => resolved.startsWith(root + path.sep)) && fs.existsSync(resolved)) {
      return await fs.promises.readFile(resolved);
    }
  } catch {
    return null;
  }
  return null;
};

type ReportContext = {
  labName: string;
  branding: TenantBranding;
  layout: ReportLayoutConfig;
  first: PendingLabResultRow;
  reportedAt: string;
  pathologistLine: string;
  pathologistName: string;
  barcodePng: Buffer;
  logoPng: Buffer | null;
  secondaryLogoPng: Buffer | null;
  detailed: boolean;
};

const resolveLayout = (branding: TenantBranding): ReportLayoutConfig =>
  parseReportLayout(branding.reportLayout ?? null);

const drawSplitLetterhead = (doc: PDFKit.PDFDocument, ctx: ReportContext): number => {
  const { branding, labName, barcodePng, logoPng, secondaryLogoPng, layout } = ctx;
  const primary = branding.primaryColor || "#0b5cab";
  const header = layout.header;
  const startY = 24;

  const leftX = PAGE.left;
  const leftW = 230;
  let leftY = startY;

  if (isFieldEnabled(header.fields, "logo") && logoPng) {
    try {
      doc.image(logoPng, leftX, leftY, { fit: [54, 38] });
      leftY += 42;
    } catch {
      /* ignore */
    }
  }

  if (isFieldEnabled(header.fields, "labName") && labName.trim()) {
    doc.font("Helvetica-Bold").fontSize(13).fillColor(primary).text(labName, leftX, leftY, { width: leftW });
    leftY = doc.y + 2;
  }

  if (isFieldEnabled(header.fields, "tagline") && branding.tagline?.trim()) {
    doc.font("Helvetica").fontSize(7.5).fillColor("#555").text(branding.tagline.trim(), leftX, leftY, { width: leftW });
    leftY = doc.y + 2;
  }

  if (isFieldEnabled(header.fields, "address") && branding.labHeaderAddress?.trim()) {
    doc.font("Helvetica").fontSize(7).fillColor("#333").text(branding.labHeaderAddress.trim(), leftX, leftY, { width: leftW });
    leftY = doc.y + 2;
  }

  if (isFieldEnabled(header.fields, "phone") && branding.phone?.trim()) {
    doc.font("Helvetica").fontSize(7).fillColor("#333").text(`Tel: ${branding.phone.trim()}`, leftX, leftY, { width: leftW });
    leftY = doc.y + 2;
  }

  const medDir = (branding.medicalDirector || "MEDICAL DIRECTOR, LABORATORY").trim();
  if (isFieldEnabled(header.fields, "medicalDirector") || medDir) {
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor(primary).text(medDir, leftX, leftY, { width: leftW });
    leftY = doc.y + 2;
  }

  const leftCustom = header.customFields.filter((f) => f.enabled && f.group === "left");
  for (const cf of leftCustom) {
    doc.font("Helvetica-Bold").fontSize(7).fillColor("#444").text(`${cf.label}: `, leftX, leftY, { continued: true });
    doc.font("Helvetica").fillColor("#111").text(cf.value, { width: leftW });
    leftY = doc.y + 1;
  }

  const rightX = PAGE.left + 242;
  const rightW = PAGE.width - 242;
  let rightY = startY;

  if (isFieldEnabled(header.fields, "secondaryLogo") && secondaryLogoPng) {
    try {
      doc.image(secondaryLogoPng, rightX + rightW - 68, rightY, { fit: [65, 34] });
    } catch {
      /* ignore */
    }
  } else if (isFieldEnabled(header.fields, "barcode")) {
    try {
      doc.image(barcodePng, rightX + rightW - 115, rightY, { width: 115, height: 32 });
    } catch {
      /* ignore */
    }
  }

  const rightCustom = header.customFields.filter((f) => f.enabled && f.group === "right");
  let ry = rightY + 36;
  for (const cf of rightCustom) {
    doc.font("Helvetica-Bold").fontSize(7).fillColor("#b91c1c").text(`${cf.label.toUpperCase()}: `, rightX, ry, { continued: true });
    doc.font("Helvetica-Bold").fillColor("#111").text(cf.value, { width: rightW - 120 });
    ry = doc.y + 1;
  }

  const reportTitle = (header.reportTitle || "LABORATORY REPORT").trim();
  doc.font("Helvetica-Bold").fontSize(13).fillColor(primary).text(reportTitle, rightX, Math.max(ry, leftY - 14), {
    width: rightW,
    align: "left"
  });

  const maxY = Math.max(leftY, doc.y + 16, startY + 68);

  doc.moveTo(PAGE.left + 236, startY).lineTo(PAGE.left + 236, maxY).stroke("#cbd5e1");
  doc.lineWidth(1.2).moveTo(PAGE.left, maxY + 4).lineTo(PAGE.right, maxY + 4).stroke(primary);
  doc.lineWidth(1);

  return maxY + 8;
};

const drawModernLetterhead = (doc: PDFKit.PDFDocument, ctx: ReportContext): number => {
  const { branding, labName, barcodePng, logoPng, secondaryLogoPng, layout } = ctx;
  const primary = branding.primaryColor || "#0b5cab";
  const secondary = branding.secondaryColor || "#b91c1c";
  const header = layout.header;
  const startY = 24;

  let x = PAGE.left;
  if (isFieldEnabled(header.fields, "logo") && logoPng) {
    try {
      doc.image(logoPng, x, startY, { fit: [54, 42] });
      x += 60;
    } catch {
      /* ignore */
    }
  }

  for (const field of sortedEnabled(header.fields, "left")) {
    if (field.id === "nablBadge") {
      const reg = branding.nablRegNo?.trim();
      if (!reg) continue;
      doc.roundedRect(x, startY + 2, 52, 32, 3).fillAndStroke(primary, primary);
      doc.fillColor("#fff").font("Helvetica-Bold").fontSize(8.5).text("NABL", x + 12, startY + 7);
      doc.font("Helvetica").fontSize(5).text(reg, x + 2, startY + 20, { width: 48, align: "center" });
      x += 58;
    } else if (field.id === "nabhBadge") {
      doc.roundedRect(x, startY + 2, 52, 32, 3).fillAndStroke(secondary, secondary);
      doc.fillColor("#fff").font("Helvetica-Bold").fontSize(8.5).text("NABH", x + 12, startY + 12);
      x += 58;
    }
  }

  const leftDetailsX = x;
  let textY = startY;
  if (isFieldEnabled(header.fields, "labName") && labName.trim()) {
    doc.fillColor(primary).font("Helvetica-Bold").fontSize(13.5).text(labName, leftDetailsX, textY, { width: 230 });
    textY = doc.y + 1;
  }
  const tagline = (branding.tagline || "").trim();
  if (isFieldEnabled(header.fields, "tagline") && tagline) {
    doc.fillColor("#475569").font("Helvetica-Bold").fontSize(7.5).text(tagline, leftDetailsX, textY, { width: 230 });
    textY = doc.y + 1;
  }
  if (isFieldEnabled(header.fields, "accreditationLine") && branding.accreditationLine?.trim()) {
    doc.fillColor("#64748b").font("Helvetica").fontSize(6.5).text(branding.accreditationLine.trim(), leftDetailsX, textY, { width: 230 });
    textY = doc.y + 1;
  }

  const rightX = 380;
  const rightW = PAGE.right - rightX;
  let rightY = startY;

  if (isFieldEnabled(header.fields, "secondaryLogo") && secondaryLogoPng) {
    try {
      doc.image(secondaryLogoPng, rightX + rightW - 65, rightY, { fit: [60, 32] });
      rightY += 34;
    } catch {
      /* ignore */
    }
  } else if (isFieldEnabled(header.fields, "barcode")) {
    try {
      doc.image(barcodePng, rightX + rightW - 110, rightY, { width: 110, height: 28 });
      rightY += 30;
    } catch {
      /* ignore */
    }
  }

  if (isFieldEnabled(header.fields, "phone") && branding.phone?.trim()) {
    doc.font("Helvetica").fontSize(6.5).fillColor("#334155").text(`Phone: ${branding.phone.trim()}`, rightX, rightY, { width: rightW, align: "right" });
    rightY = doc.y + 1;
  }
  if (isFieldEnabled(header.fields, "email") && branding.email?.trim()) {
    doc.font("Helvetica").fontSize(6.5).fillColor("#334155").text(`Email: ${branding.email.trim()}`, rightX, rightY, { width: rightW, align: "right" });
    rightY = doc.y + 1;
  }
  if (isFieldEnabled(header.fields, "website") && branding.website?.trim()) {
    doc.font("Helvetica").fontSize(6.5).fillColor(primary).text(branding.website.trim(), rightX, rightY, { width: rightW, align: "right" });
    rightY = doc.y + 1;
  }

  let bottomY = Math.max(textY, rightY, startY + 44);
  if (isFieldEnabled(header.fields, "address") && branding.labHeaderAddress?.trim()) {
    doc.font("Helvetica").fontSize(6.5).fillColor("#475569").text(branding.labHeaderAddress.trim(), PAGE.left, bottomY + 2, {
      width: PAGE.width,
      align: header.contactAlign || "left"
    });
    bottomY = doc.y + 2;
  }

  const enabledCustom = header.customFields.filter((f) => f.enabled);
  if (enabledCustom.length > 0) {
    const customLine = enabledCustom.map((c) => `${c.label}: ${c.value}`).join("  |  ");
    doc.font("Helvetica-Bold").fontSize(6.5).fillColor(primary).text(customLine, PAGE.left, bottomY + 1, {
      width: PAGE.width,
      align: "center"
    });
    bottomY = doc.y + 2;
  }

  doc.lineWidth(1.5).moveTo(PAGE.left, bottomY + 3).lineTo(PAGE.right, bottomY + 3).stroke(primary);
  doc.lineWidth(1);

  return bottomY + 7;
};

const drawClassicLetterhead = (doc: PDFKit.PDFDocument, ctx: ReportContext): number => {
  const { branding, labName, barcodePng, logoPng, secondaryLogoPng, layout } = ctx;
  const primary = branding.primaryColor || "#0b5cab";
  const secondary = branding.secondaryColor || "#b91c1c";
  const header = layout.header;
  let x = PAGE.left;

  for (const field of sortedEnabled(header.fields, "left")) {
    if (field.id === "logo" && logoPng) {
      try {
        doc.image(logoPng, x, 26, { fit: [54, 40] });
        x += 60;
      } catch {
        /* ignore bad logo */
      }
    } else if (field.id === "nablBadge") {
      const reg = branding.nablRegNo?.trim();
      if (!reg) continue;
      doc.roundedRect(x, 26, 54, 34, 3).fillAndStroke(primary, primary);
      doc.fillColor("#fff").font("Helvetica-Bold").fontSize(9).text("NABL", x + 13, 32);
      doc.font("Helvetica").fontSize(5).text(reg, x + 3, 46, { width: 48, align: "center" });
      x += 60;
    } else if (field.id === "nabhBadge") {
      doc.roundedRect(x, 26, 54, 34, 3).fillAndStroke(secondary, secondary);
      doc.fillColor("#fff").font("Helvetica-Bold").fontSize(9).text("NABH", x + 13, 38);
      x += 60;
    }
  }

  if (isFieldEnabled(header.fields, "secondaryLogo") && secondaryLogoPng) {
    try {
      doc.image(secondaryLogoPng, 480, 26, { fit: [60, 36] });
    } catch {
      /* ignore */
    }
  } else if (isFieldEnabled(header.fields, "barcode")) {
    try {
      doc.image(barcodePng, 430, 26, { width: 120, height: 34 });
    } catch {
      /* ignore bad barcode */
    }
  }

  const titleAlign = header.titleAlign || "center";
  const contactAlign = header.contactAlign || "center";
  doc.y = 68;

  for (const field of sortedEnabled(header.fields, "center")) {
    if (field.id === "reportTitle" && header.reportTitle?.trim()) {
      doc.fillColor(primary).font("Helvetica-Bold").fontSize(10).text(header.reportTitle.trim(), PAGE.left, doc.y, {
        align: field.align ?? titleAlign,
        width: PAGE.width
      });
      doc.y += 2;
    } else if (field.id === "labName" && labName.trim()) {
      doc.fillColor("#000").font("Helvetica-Bold").fontSize(14).text(labName, PAGE.left, doc.y, {
        align: field.align ?? titleAlign,
        width: PAGE.width
      });
    } else if (field.id === "tagline" && branding.tagline?.trim()) {
      doc.font("Helvetica").fontSize(7.5).fillColor("#555").text(branding.tagline.trim(), PAGE.left, doc.y, {
        align: field.align ?? titleAlign,
        width: PAGE.width
      });
    } else if (field.id === "accreditationLine" && branding.accreditationLine?.trim()) {
      doc.font("Helvetica").fontSize(7).fillColor("#333").text(branding.accreditationLine.trim(), PAGE.left, doc.y, {
        align: field.align ?? titleAlign,
        width: PAGE.width
      });
    }
  }

  const contactBits: string[] = [];
  for (const field of sortedEnabled(header.fields, "center")) {
    if (field.id === "address" && branding.labHeaderAddress?.trim()) {
      contactBits.push(branding.labHeaderAddress.trim());
    } else if (field.id === "phone" && branding.phone?.trim()) {
      contactBits.push(`Tel: ${branding.phone.trim()}`);
    } else if (field.id === "email" && branding.email?.trim()) {
      contactBits.push(`Email: ${branding.email.trim()}`);
    } else if (field.id === "website" && branding.website?.trim()) {
      contactBits.push(branding.website.trim());
    }
  }
  if (contactBits.length) {
    doc.font("Helvetica").fontSize(7).fillColor("#333").text(contactBits.join(" · "), PAGE.left, doc.y, {
      align: contactAlign,
      width: PAGE.width
    });
  }

  const enabledCustom = header.customFields.filter((f) => f.enabled);
  if (enabledCustom.length > 0) {
    const customLine = enabledCustom.map((c) => `${c.label}: ${c.value}`).join(" · ");
    doc.font("Helvetica").fontSize(6.5).fillColor("#444").text(customLine, PAGE.left, doc.y + 2, {
      align: "center",
      width: PAGE.width
    });
  }

  const y = doc.y + 4;
  doc.moveTo(PAGE.left, y).lineTo(PAGE.right, y).stroke("#999");
  return y + 6;
};

const drawLetterhead = (doc: PDFKit.PDFDocument, ctx: ReportContext): number => {
  const mode = ctx.layout.header.layoutMode;
  if (mode === "split") return drawSplitLetterhead(doc, ctx);
  if (mode === "classic") return drawClassicLetterhead(doc, ctx);
  return drawModernLetterhead(doc, ctx);
};

const patientFieldValue = (
  id: ReportPatientFieldId,
  ctx: ReportContext
): { label: string; value: string; bold?: boolean } | null => {
  const row = ctx.first;
  const ageYears = ageYearsForReport(row);
  const ageGender = [ageYears != null ? `${Math.floor(ageYears)} Years` : null, row.patientGender]
    .filter(Boolean)
    .join(" / ");

  switch (id) {
    case "patientName":
      return row.patientName?.trim() ? { label: "Name", value: row.patientName.trim(), bold: true } : null;
    case "dob": {
      const dob = formatDob(row.patientDob);
      return dob && dob !== "—" ? { label: "DOB", value: dob } : null;
    }
    case "ageGender":
      return ageGender ? { label: "Age/Gender", value: ageGender } : null;
    case "patientId":
      return row.patientUhid?.trim() ? { label: "Patient ID", value: row.patientUhid.trim() } : null;
    case "labId":
      return row.orderNumber?.trim() ? { label: "Lab ID", value: row.orderNumber.trim() } : null;
    case "status":
      return { label: "Status", value: "Final" };
    case "referredBy":
      return { label: "Ref By", value: (row.referredDoctor ?? "Self").trim() || "Self" };
    case "collectedAt": {
      const v = formatDt(row.sampleCollectedAt);
      return v !== "—" ? { label: "Collected", value: v } : null;
    }
    case "receivedAt": {
      const v = formatDt(row.sampleReceivedAt);
      return v !== "—" ? { label: "Received", value: v } : null;
    }
    case "reportedAt": {
      const v = formatDt(ctx.reportedAt);
      return v !== "—" ? { label: "Reported", value: v } : null;
    }
    case "sampleQuality":
      return row.sampleQuality?.trim()
        ? { label: "Sample Quality", value: row.sampleQuality.trim() }
        : null;
    case "phone":
      return row.patientPhone?.trim() ? { label: "Phone", value: row.patientPhone.trim() } : null;
    default:
      return null;
  }
};

const drawPatientHeader = (doc: PDFKit.PDFDocument, ctx: ReportContext, topY: number): number => {
  const columns = ctx.layout.patient.columns === 2 ? 2 : 3;
  const colKeys = columns === 2 ? (["left", "right"] as const) : (["left", "middle", "right"] as const);
  const colXs =
    columns === 2
      ? [PAGE.left + 8, PAGE.left + 8 + PAGE.width / 2]
      : [PAGE.left + 8, 230, 400];
  const colWidth = columns === 2 ? PAGE.width / 2 - 16 : 145;

  const linesByCol = colKeys.map((group) => {
    const fields = sortedEnabled(ctx.layout.patient.fields, group);
    const lines: Array<{ label: string; value: string; bold?: boolean }> = [];
    for (const field of fields) {
      const resolved = patientFieldValue(field.id, ctx);
      if (resolved) lines.push(resolved);
    }
    // Fields assigned to middle when only 2 columns are rendered → fold into left
    return lines;
  });

  if (columns === 2) {
    const middleExtras = sortedEnabled(ctx.layout.patient.fields, "middle")
      .map((f) => patientFieldValue(f.id, ctx))
      .filter((v): v is NonNullable<typeof v> => Boolean(v));
    linesByCol[0] = [...linesByCol[0]!, ...middleExtras];
  }

  const rowCount = Math.max(1, ...linesByCol.map((c) => c.length));
  const boxH = Math.max(40, 8 + rowCount * 16);
  doc.rect(PAGE.left, topY, PAGE.width, boxH).stroke("#444");
  doc.fontSize(8).fillColor("#000");

  colKeys.forEach((_, colIdx) => {
    const lines = linesByCol[colIdx] ?? [];
    const x = colXs[colIdx]!;
    lines.forEach((line, i) => {
      const y = topY + 6 + i * 16;
      const text = `${line.label}: ${line.value}`;
      doc.font(line.bold ? "Helvetica-Bold" : "Helvetica").fillColor("#000").text(text, x, y, {
        width: colWidth,
        lineBreak: false
      });
    });
  });

  resetFlow(doc);
  return topY + boxH + 10;
};

const beginContentPage = (doc: PDFKit.PDFDocument, ctx: ReportContext): void => {
  doc.addPage();
  const afterLetterhead = drawLetterhead(doc, ctx);
  doc.y = drawPatientHeader(doc, ctx, afterLetterhead);
  resetFlow(doc);
};

const ensureContentSpace = (doc: PDFKit.PDFDocument, needed: number, ctx: ReportContext): void => {
  if (doc.y + needed <= PAGE.contentBottom) return;
  beginContentPage(doc, ctx);
};

const drawColumnHeaders = (doc: PDFKit.PDFDocument, _ctx: ReportContext): void => {
  const y = doc.y;
  const col = resolveCol(false);
  doc.font("Helvetica-Bold").fontSize(7).fillColor("#000");
  doc.text("Parameter", col.paramX, y, { width: col.paramW, lineBreak: false });
  doc.text("Result", col.resultX, y, { width: col.resultW + col.flagW, lineBreak: false });
  doc.text("Unit", col.unitX, y, { width: col.unitW, lineBreak: false });
  doc.text("Biological Ref. Interval", col.refX, y, { width: col.refW, lineBreak: false });
  doc.moveTo(PAGE.left, y + 12).lineTo(PAGE.right, y + 12).stroke("#bbb");
  doc.x = PAGE.left;
  doc.y = y + 16;
};

/** Page-break helper that re-prints column headers when a results table continues. */
const ensureTableRowSpace = (doc: PDFKit.PDFDocument, needed: number, ctx: ReportContext): void => {
  if (doc.y + needed <= PAGE.contentBottom) return;
  beginContentPage(doc, ctx);
  drawColumnHeaders(doc, ctx);
};

const drawResultRow = (doc: PDFKit.PDFDocument, e: LabResultEntryDto, y: number, ctx: ReportContext): number => {
  const showMethod = ctx.layout.table.showMethodColumn;
  const col = resolveCol(false);
  const valueLabel = e.value == null ? String(e.valueText ?? "").trim() : String(e.value);
  let flag = "";
  if (e.flag === "H" || e.flag === "L") flag = e.flag;
  else if (e.isCritical || e.flag === "CRITICAL") flag = "H";
  else if (e.isAbnormal && e.referenceMax != null && e.value != null && e.value > e.referenceMax) flag = "H";
  else if (e.isAbnormal && e.referenceMin != null && e.value != null && e.value < e.referenceMin) flag = "L";

  const critical = e.isCritical || e.flag === "CRITICAL";
  const abnormal = critical || e.isAbnormal || flag === "H" || flag === "L";
  const highlight = ctx.layout.table.highlightAbnormal;
  const paramLabel = displayParameterName(e.parameterName, e.unit);

  doc.fontSize(8);
  doc.fillColor(critical && highlight ? "#b91c1c" : "#000").font(abnormal && highlight ? "Helvetica-Bold" : "Helvetica");
  doc.text(paramLabel, col.paramX, y, { width: col.paramW, lineBreak: false });
  doc.text(valueLabel, col.resultX, y, { width: col.resultW, lineBreak: false });
  if (flag) {
    doc.fillColor(highlight ? "#b91c1c" : "#000").font("Helvetica-Bold").text(flag, col.flagX, y, {
      width: col.flagW,
      align: "center",
      lineBreak: false
    });
  }
  doc.font("Helvetica").fillColor("#000");
  const unit = e.unit ?? "";
  // Long units (eGFR) use a slightly smaller size so they stay on one line in the unit column
  doc.fontSize(unit.length > 12 ? 6.5 : 8).text(unit, col.unitX, y + (unit.length > 12 ? 1 : 0), {
    width: col.unitW,
    lineBreak: false
  });
  const refText = e.referenceRange && e.referenceRange !== "—" ? e.referenceRange : "";
  doc.fontSize(7).text(refText, col.refX, y, {
    width: col.refW,
    lineGap: 1
  });
  const refHeight = refText ? doc.heightOfString(refText, { width: col.refW, lineGap: 1 }) : 10;
  let methBlockHeight = 0;
  if (showMethod) {
    // Never print an invented method on a signed report; blank when the lab has not configured one.
    const meth = (e.methodology ?? "").trim();
    if (meth) {
      doc.font("Helvetica").fontSize(6.5).fillColor("#555");
      const methH = doc.heightOfString(meth, { width: col.paramW });
      doc.text(meth, col.paramX, y + 10, { width: col.paramW });
      doc.fillColor("#000");
      methBlockHeight = 10 + methH + 3;
    }
  }
  resetFlow(doc);
  return y + Math.max(14, refHeight + 4, methBlockHeight);
};

const drawTestBlock = (
  doc: PDFKit.PDFDocument,
  result: PendingLabResultRow,
  ctx: ReportContext
): void => {
  const reportable = result.entries.filter(hasReportableValue);
  if (reportable.length === 0) return;

  ensureContentSpace(doc, 60, ctx);
  const method = reportable.find((e) => e.methodology?.trim())?.methodology?.trim() ?? "";
  const specimen = result.testSampleType ?? result.sampleType ?? "—";

  leftText(doc, result.testName.toUpperCase(), {
    font: "Helvetica-Bold",
    fontSize: 10,
    color: "#0b5cab"
  });
  leftText(doc, method ? `Specimen: ${specimen}    Method: ${method}` : `Specimen: ${specimen}`, {
    font: "Helvetica",
    fontSize: 7,
    color: "#333"
  });
  doc.moveDown(0.25);
  resetFlow(doc);
  drawColumnHeaders(doc, ctx);

  for (const e of reportable) {
    const refText = e.referenceRange && e.referenceRange !== "—" ? e.referenceRange : "";
    const meth = ctx.layout.table.showMethodColumn ? (e.methodology ?? "").trim() : "";
    doc.fontSize(7);
    const refNeeded = (refText ? doc.heightOfString(refText, { width: 120, lineGap: 1 }) : 10) + 6;
    const methNeeded = meth ? 14 + doc.fontSize(6.5).heightOfString(meth, { width: 205 }) : 0;
    const needed = Math.max(16, refNeeded, methNeeded);
    ensureTableRowSpace(doc, needed, ctx);
    doc.y = drawResultRow(doc, e, doc.y, ctx);
  }

  if (ctx.layout.table.showTestInterpretation && result.testInterpretation?.trim()) {
    ensureContentSpace(doc, 40, ctx);
    doc.moveDown(0.35);
    leftText(doc, "Interpretation :", {
      font: "Helvetica-Bold",
      fontSize: 8,
      color: "#0b5cab"
    });
    leftText(doc, result.testInterpretation.trim(), {
      font: "Helvetica",
      fontSize: 7,
      color: "#111",
      lineGap: 1
    });
  }

  if (ctx.detailed && result.technicianNote?.trim()) {
    ensureContentSpace(doc, 40, ctx);
    doc.moveDown(0.35);
    leftText(doc, "Clinical significance / Comments", {
      font: "Helvetica-Bold",
      fontSize: 8,
      color: "#0b5cab"
    });
    leftText(doc, result.technicianNote.trim(), {
      font: "Helvetica",
      fontSize: 7,
      color: "#111",
      lineGap: 1
    });
  }
  resetFlow(doc);
  doc.moveDown(0.55);
  doc.fillColor("#000");
};

const drawClinicalImpression = (doc: PDFKit.PDFDocument, impression: string, ctx: ReportContext): void => {
  const bodyHeight = doc.heightOfString(impression, { width: 498, lineGap: 2 });
  const boxH = Math.max(48, 28 + bodyHeight);
  ensureContentSpace(doc, boxH + 12, ctx);
  const y = doc.y;
  doc.rect(PAGE.left, y, PAGE.width, boxH).fillAndStroke("#eff6ff", "#0b5cab");
  doc.fillColor("#0b5cab").font("Helvetica-Bold").fontSize(9).text("Clinical Impression (MD Pathologist)", 48, y + 6);
  doc.fillColor("#111").font("Helvetica").fontSize(8).text(impression, 48, y + 20, { width: 498, lineGap: 2 });
  doc.y = y + boxH + 10;
  doc.fillColor("#000");
};

const drawSignaturesAndQr = async (
  doc: PDFKit.PDFDocument,
  ctx: ReportContext,
  verifyUrl: string,
  qrPng: Buffer | null,
  signaturePng: Buffer | null
): Promise<void> => {
  const footer = ctx.layout.footer;
  const showBanner = isFieldEnabled(footer.fields, "endOfReport");
  const showQr = isFieldEnabled(footer.fields, "qrCode") && Boolean(qrPng);
  const showQrCaption = isFieldEnabled(footer.fields, "qrCaption");
  const showDesignation = isFieldEnabled(footer.fields, "pathologistDesignation");
  const showName = isFieldEnabled(footer.fields, "pathologistName");
  const showSignature = isFieldEnabled(footer.fields, "signature");

  // Clear gap between last result row and the End Of Report marker
  resetFlow(doc);
  doc.y += 36;
  ensureContentSpace(doc, 160, ctx);
  resetFlow(doc);
  doc.y += 18;

  if (showBanner) {
    doc.font("Helvetica").fontSize(9).fillColor("#000").text(
      "------------------ End Of Report ------------------",
      PAGE.left,
      doc.y,
      { align: "center", width: PAGE.width, lineBreak: false }
    );
    doc.y += 20;
  }

  const qrY = doc.y;
  let leftBottom = qrY;
  let rightBottom = qrY;

  if (showQr && qrPng) {
    try {
      doc.image(qrPng, PAGE.left, qrY, { width: 56, height: 56 });
      leftBottom = Math.max(leftBottom, qrY + 56);
    } catch {
      /* skip broken QR */
    }
  }

  if (showQrCaption) {
    const captionX = showQr ? 108 : PAGE.left;
    doc.fontSize(8).fillColor("#000").text("Scan QR to verify report authenticity", captionX, qrY + 8, {
      width: 220,
      lineBreak: false
    });
    doc.fontSize(7).fillColor("#555").text("Do not trust a report without a valid QR check.", captionX, qrY + 24, {
      width: 220,
      lineBreak: false
    });
    let hostLabel = "verification link";
    try {
      hostLabel = new URL(verifyUrl).host;
    } catch {
      /* keep fallback */
    }
    doc.fillColor("#0b5cab").fontSize(7).text(`Verify online · ${hostLabel}`, captionX, qrY + 40, {
      width: 220,
      link: verifyUrl,
      lineBreak: false
    });
    leftBottom = Math.max(leftBottom, qrY + 56);
  }

  if (ctx.detailed) {
    const techX = showQr ? (showQrCaption ? 240 : 120) : PAGE.left + 160;
    const techY = qrY + 14;
    doc.fillColor("#444").font("Helvetica-Oblique").fontSize(7).text("[Verified by Lab Tech]", techX, techY, {
      width: 110,
      lineBreak: false
    });
    doc.fillColor("#000").font("Helvetica-Bold").fontSize(8).text("Medical Lab Tech", techX, techY + 12, {
      width: 110,
      lineBreak: false
    });
    doc.font("Helvetica").fontSize(7).fillColor("#666").text("(DMLT, BMLT)", techX, techY + 22, {
      width: 110,
      lineBreak: false
    });
    leftBottom = Math.max(leftBottom, techY + 34);
  }

  const sigX = 360;
  let sigY = qrY;
  for (const field of sortedEnabled(footer.fields, "right")) {
    if (field.id === "pathologistDesignation" && showDesignation) {
      doc.fillColor("#000").font("Helvetica-Bold").fontSize(9).text("MD Pathologist", sigX, sigY, {
        width: 180,
        lineBreak: false
      });
      sigY += 14;
    } else if (field.id === "pathologistName" && showName && ctx.pathologistLine.trim()) {
      doc.font("Helvetica").fontSize(8).fillColor("#000").text(ctx.pathologistLine, sigX, sigY, {
        width: 180,
        lineBreak: false
      });
      sigY += 14;
    } else if (field.id === "signature" && showSignature) {
      if (ctx.detailed && signaturePng) {
        try {
          doc.image(signaturePng, sigX, sigY, { fit: [110, 32] });
          sigY += 34;
        } catch {
          doc.fontSize(7).fillColor("#555").text("e-Signature on file", sigX, sigY, { lineBreak: false });
          sigY += 12;
        }
      } else if (ctx.detailed) {
        doc.fontSize(7).fillColor("#555").text("e-Signature on file", sigX, sigY, { lineBreak: false });
        sigY += 12;
      }
    }
  }
  rightBottom = Math.max(rightBottom, sigY);

  doc.x = PAGE.left;
  doc.y = Math.max(leftBottom, rightBottom, qrY) + 12;
  doc.fillColor("#000");
};

/** Continues on the current page (only page-breaks if needed for space). */
const drawPatientSummarySection = (
  doc: PDFKit.PDFDocument,
  ctx: ReportContext,
  labName: string,
  patientName: string,
  summary: PatientSummaryOutput
): void => {
  const bullets = summary.bullets ?? [];
  const approxHeight = 56 + bullets.length * 22 + (summary.disclaimer ? 24 : 0);
  ensureContentSpace(doc, Math.min(approxHeight, 160), ctx);
  resetFlow(doc);
  doc.moveDown(0.35);

  leftText(doc, "Smart Patient Summary", {
    font: "Helvetica-Bold",
    fontSize: 12,
    color: "#0284c7"
  });
  leftText(doc, `${labName} · ${patientName}`, {
    font: "Helvetica",
    fontSize: 8,
    color: "#333"
  });
  doc.moveDown(0.25);
  leftText(doc, "Summary", { font: "Helvetica-Bold", fontSize: 10, color: "#000" });

  for (const bullet of bullets) {
    ensureContentSpace(doc, 28, ctx);
    leftText(doc, `• ${bullet}`, { font: "Helvetica", fontSize: 8, color: "#111", lineGap: 1 });
  }

  if (summary.disclaimer) {
    ensureContentSpace(doc, 24, ctx);
    doc.moveDown(0.2);
    leftText(doc, summary.disclaimer, { font: "Helvetica", fontSize: 7, color: "#555" });
  }
  resetFlow(doc);
  doc.fillColor("#000");
};

const stampPageChrome = (doc: PDFKit.PDFDocument, ctx: ReportContext, pageIndex: number, pageCount: number): void => {
  const footer = ctx.layout.footer;
  doc.fontSize(7).fillColor("#444");

  if (isFieldEnabled(footer.fields, "processedAt")) {
    const processed = ctx.branding.processedAtLabel?.trim()
      ? `Processed At: ${ctx.branding.processedAtLabel.trim()}`
      : `Processed At: ${ctx.labName}`;
    doc.text(processed, PAGE.left, PAGE.footerY, { width: 200 });
  }

  if (isFieldEnabled(footer.fields, "pathologistName") && ctx.pathologistLine.trim()) {
    doc.text(ctx.pathologistLine, 220, PAGE.footerY, { width: 220 });
  }

  if (isFieldEnabled(footer.fields, "pageNumber")) {
    doc.text(`Page ${pageIndex} of ${pageCount}`, 450, PAGE.footerY, { width: 100, align: "right" });
  }

  if (isFieldEnabled(footer.fields, "hlLegend")) {
    doc.fontSize(6).text("H-High   L- Low", PAGE.left, PAGE.footerY + 12);
  }

  if (ctx.branding.phone) {
    doc.fontSize(6).text(`Helpline: ${ctx.branding.phone}`, 220, PAGE.footerY + 12, { width: 220 });
  }

  if (isFieldEnabled(footer.fields, "disclaimer")) {
    const disclaimer = (ctx.branding.reportDisclaimer || defaultBranding().reportDisclaimer).trim();
    if (disclaimer) {
      doc.fontSize(6).text(disclaimer, PAGE.left, PAGE.footerY + 22, { width: PAGE.width });
    }
  }
};

const drawPreliminaryWatermark = (doc: PDFKit.PDFDocument): void => {
  doc.save();
  doc.rotate(-35, { origin: [297, 421] });
  doc
    .font("Helvetica-Bold")
    .fontSize(72)
    .fillColor("#dc2626")
    .opacity(0.14)
    .text("PRELIMINARY", 40, 380, { width: 515, align: "center", lineBreak: false });
  doc.restore();
  doc
    .opacity(1)
    .font("Helvetica-Bold")
    .fontSize(7)
    .fillColor("#dc2626")
    .text("PRELIMINARY - NOT ALL TESTS VERIFIED - NOT FOR PATIENT DISTRIBUTION", PAGE.left, 22, {
      width: PAGE.width,
      align: "center",
      lineBreak: false
    });
  doc.fillColor("#000");
};

const sha256Hex = (data: Buffer | string): string => crypto.createHash("sha256").update(data).digest("hex");

/** True when every lab result on the order is pathologist-verified (rejected rows excluded). */
export const isOrderFullyVerified = async (tenantId: string, orderId: string): Promise<boolean> => {
  const row = (
    await db.query(
      `SELECT COUNT(*) FILTER (WHERE status NOT IN ('PATHOLOGIST_VERIFIED', 'REJECTED'))::int AS pending,
              COUNT(*) FILTER (WHERE status = 'PATHOLOGIST_VERIFIED')::int AS verified
       FROM lab_results WHERE tenant_id = $1 AND order_id = $2`,
      [tenantId, orderId]
    )
  ).rows[0] as { pending: number; verified: number } | undefined;
  return Boolean(row && row.pending === 0 && row.verified > 0);
};

export const nablPdfEngine = {
  /**
   * Builds the NABL PDF from pathologist-verified rows. When the order still has unverified tests
   * the PDF is watermarked PRELIMINARY and flagged so it is never served to patients.
   */
  async generateForOrder(input: {
    tenantId: string;
    userId: string;
    orderId: string;
    clinicalImpression?: string;
    patientSummaryLanguage?: "en" | "hi";
  }): Promise<{ orderId: string; reportUrl: string; verifyUrl: string; filePath: string; preliminary: boolean }> {
    await ensureDir();
    await ensureReportSecuritySchema();
    const verifiedRows = await labResultService.listVerifiedForOrder(input.tenantId, input.orderId);
    if (verifiedRows.length === 0) {
      throw new AppError("No pathologist-verified results for this order", HTTP_STATUS.BAD_REQUEST, "NOT_VERIFIED");
    }
    const preliminary = !(await isOrderFullyVerified(input.tenantId, input.orderId));

    const first = verifiedRows[0]!;
    const tenantConfig: TenantConfiguration = await tenantService.resolveTenantConfiguration(input.tenantId);
    const branding: TenantBranding = { ...defaultBranding(), ...(tenantConfig.branding ?? {}) };
    const template = await reportLayoutTemplatesService.resolveForReport(
      input.tenantId,
      verifiedRows.map((r) => r.departmentId)
    );
    const layout = template.templateVersionId ? template.layout : resolveLayout(branding);
    branding.reportLayout = layout;
    const detailed = template.reportMode === "DETAILED";

    // The signer is the pathologist who verified the results — never the user generating the PDF
    // (who may be a lab manager or template administrator).
    const signerUserId = first.pathologistUserId;
    const profile =
      signerUserId && (!first.pathologistName || !first.pathologistSignatureUrl)
        ? await labResultService.getPathologistProfile(input.tenantId, signerUserId)
        : null;
    const pathName = first.pathologistName || profile?.fullName || "";
    if (!pathName) {
      throw new AppError(
        "The verifying pathologist has no name on their signing profile. Ask them to complete it before issuing the report.",
        HTTP_STATUS.CONFLICT,
        "SIGNER_PROFILE_INCOMPLETE"
      );
    }
    const license = first.pathologistLicense ?? profile?.medicalLicenseNumber ?? "";
    const signatureUrl = first.pathologistSignatureUrl ?? profile?.digitalSignatureUrl ?? null;
    const pathologistLine = `${pathName}${license ? ` (${license})` : ""}`;

    const reportedAt =
      verifiedRows
        .map((r) => r.verifiedAt)
        .filter((v): v is string => Boolean(v))
        .sort()
        .slice(-1)[0] ?? new Date().toISOString();

    const verifyToken = crypto.randomBytes(24).toString("base64url");
    const verifyUrl = `${env.publicVerifyBaseUrl}/${input.orderId}?t=${verifyToken}`;
    let qrPng: Buffer | null = null;
    try {
      qrPng = await QRCode.toBuffer(verifyUrl, { type: "png", width: 120, margin: 1 });
    } catch {
      qrPng = null;
    }
    const barcodePng = await bwipjs.toBuffer({
      bcid: "code128",
      text: first.orderNumber,
      scale: 2,
      height: 12,
      includetext: true,
      textxalign: "center"
    });

    const labName = tenantConfig.brandingName?.trim() || "Laboratory";
    const logoPng =
      isFieldEnabled(layout.header.fields, "logo") && branding.logoUrl
        ? await fetchImageBuffer(branding.logoUrl)
        : null;
    const secondaryLogoPng =
      isFieldEnabled(layout.header.fields, "secondaryLogo") && branding.secondaryLogoUrl
        ? await fetchImageBuffer(branding.secondaryLogoUrl)
        : null;
    const signaturePng = signatureUrl ? await fetchImageBuffer(signatureUrl) : null;

    const ctx: ReportContext = {
      labName,
      branding,
      layout,
      first,
      reportedAt,
      pathologistLine,
      pathologistName: pathName,
      barcodePng,
      logoPng,
      secondaryLogoPng,
      detailed
    };

    // Group by department for section order; still print each test as its own block
    const byDept = new Map<string, PendingLabResultRow[]>();
    for (const r of verifiedRows) {
      const list = byDept.get(r.departmentName) ?? [];
      list.push(r);
      byDept.set(r.departmentName, list);
    }

    const includePatientSummary =
      isFieldEnabled(layout.sections.fields, "patientSummary") && env.aiPatientSummaryInPdf !== false;

    let patientSummary: PatientSummaryOutput | null = null;
    if (includePatientSummary) {
      try {
        patientSummary = await aiPathologistService.patientSummary({
          language: input.patientSummaryLanguage ?? env.aiPatientSummaryLanguage,
          patientAgeYears: first.patientAgeYears,
          patientGender: first.patientGender,
          testName: verifiedRows.map((r) => r.testName).join(", "),
          testResults: flattenVerifiedResults(verifiedRows)
        });
      } catch {
        patientSummary = null;
      }
    }

    const plainPdf = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on("data", (c) => chunks.push(c as Buffer));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const afterLetterhead = drawLetterhead(doc, ctx);
      doc.y = drawPatientHeader(doc, ctx, afterLetterhead);

      for (const [dept, rows] of byDept) {
        ensureContentSpace(doc, 28, ctx);
        if (ctx.layout.table.showDepartmentHeaders) {
          const bannerY = doc.y;
          doc.rect(PAGE.left, bannerY, PAGE.width, 16).fill("#f1f5f9");
          doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9).text(dept.toUpperCase(), PAGE.left + 8, bannerY + 4, {
            width: PAGE.width - 16,
            lineBreak: false
          });
          doc.y = bannerY + 20;
          doc.fillColor("#000");
        } else {
          leftText(doc, dept.toUpperCase(), {
            font: "Helvetica-Bold",
            fontSize: 11,
            color: "#0b5cab",
            underline: true
          });
          resetFlow(doc);
          doc.fillColor("#000").moveDown(0.3);
        }
        for (const result of rows) {
          drawTestBlock(doc, result, ctx);
        }
      }

      if (detailed && input.clinicalImpression?.trim()) {
        drawClinicalImpression(doc, input.clinicalImpression.trim(), ctx);
      }

      void drawSignaturesAndQr(doc, ctx, verifyUrl, qrPng, signaturePng).then(() => {
      if (patientSummary) {
          drawPatientSummarySection(doc, ctx, labName, first.patientName, patientSummary);
      }

      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
          stampPageChrome(doc, ctx, i - range.start + 1, range.count);
          if (preliminary) drawPreliminaryWatermark(doc);
      }
      doc.end();
      }).catch(reject);
    });

    const encrypted = encryptBuffer(plainPdf);
    await ensureDir();
    const localPath = path.join(reportsDir, `${input.orderId}.pdf.enc`);
    await fs.promises.writeFile(localPath, encrypted);
    const verificationId = crypto.randomUUID();
    const stored = await reportObjectStore.putEncryptedReport(input.tenantId, input.orderId, encrypted, verificationId);
    const filePath = stored.storageUri;

    const reportUrl = `/api/reports/download/${input.orderId}`;
    const pdfSha256 = sha256Hex(plainPdf);
    await db.transaction(async (client) => {
      await client.query(
        `INSERT INTO order_reports
           (id, tenant_id, order_id, file_path, verify_token, report_url, created_by_user_id, is_preliminary, pdf_sha256)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (tenant_id, order_id) DO UPDATE SET
           file_path = EXCLUDED.file_path,
           verify_token = EXCLUDED.verify_token,
           report_url = EXCLUDED.report_url,
           is_preliminary = EXCLUDED.is_preliminary,
           pdf_sha256 = EXCLUDED.pdf_sha256,
           updated_at = NOW()`,
        [
          crypto.randomUUID(),
          input.tenantId,
          input.orderId,
          filePath,
          verifyToken,
          reportUrl,
          input.userId,
          preliminary,
          pdfSha256
        ]
      );
      // The upsert above holds the order_reports row lock, serializing version numbering per order.
      await client.query(
        `INSERT INTO report_verifications
           (id, tenant_id, order_id, version, verify_token_hash, pdf_sha256, is_preliminary, created_by_user_id,
            template_version_id, file_path)
         VALUES (
           $1, $2, $3,
           COALESCE((SELECT MAX(version) FROM report_verifications WHERE tenant_id = $2 AND order_id = $3), 0) + 1,
           $4, $5, $6, $7, $8, $9
         )`,
        [
          verificationId,
          input.tenantId,
          input.orderId,
          sha256Hex(verifyToken),
          pdfSha256,
          preliminary,
          input.userId,
          template.templateVersionId,
          filePath
        ]
      );
    });

    return { orderId: input.orderId, reportUrl, verifyUrl, filePath, preliminary };
  },

  /**
   * `finalOnly` must be set for every patient-facing path: a PRELIMINARY PDF is staff-only.
   */
  async getEncryptedFile(
    tenantId: string,
    orderId: string,
    opts?: { finalOnly?: boolean }
  ): Promise<{ storageUri: string; fileName: string; encrypted: Buffer; preliminary: boolean }> {
    await ensureReportSecuritySchema();
    const row = (
      await db.query(
        `SELECT file_path, is_preliminary FROM order_reports WHERE tenant_id = $1 AND order_id = $2 LIMIT 1`,
        [tenantId, orderId]
      )
    ).rows[0];
    if (!row) {
      throw new AppError("Report not found for order", HTTP_STATUS.NOT_FOUND, "REPORT_NOT_FOUND");
    }
    const preliminary = Boolean(row.is_preliminary);
    if (opts?.finalOnly && preliminary) {
      throw new AppError("Final report not yet available", HTTP_STATUS.CONFLICT, "REPORT_NOT_FINAL");
    }
    const storageUri = row.file_path as string;
    const encrypted = await reportObjectStore.getEncryptedReport(storageUri);
    return { storageUri, fileName: `${orderId}.pdf`, encrypted, preliminary };
  },

  async createPresignedUrl(tenantId: string, orderId: string, opts?: { finalOnly?: boolean }) {
    const { storageUri } = await this.getEncryptedFile(tenantId, orderId, opts);
    return reportObjectStore.createPresignedDownloadUrl({ tenantId, orderId, storageUri });
  },

  /**
   * Public QR verification. The token printed in the QR is mandatory and is checked against the
   * full version history, so QR codes on earlier issued PDFs keep verifying (as SUPERSEDED).
   * Returns no patient identifiers; `pdfSha256` lets the holder check the file they have.
   */
  async verifyOrder(
    orderId: string,
    token?: string
  ): Promise<{
    valid: boolean;
    orderId: string;
    labName?: string | undefined;
    labLogoUrl?: string | undefined;
    orderNumber?: string;
    reportDate?: string;
    version?: number;
    status?: "CURRENT" | "SUPERSEDED";
    preliminary?: boolean;
    pdfSha256?: string;
  }> {
    const t = token?.trim();
    if (!t || t.length < 16 || t.length > 128) return { valid: false, orderId };
    await ensureReportSecuritySchema();
    const row = (
      await db.query(
        `SELECT v.tenant_id, v.version, v.pdf_sha256, v.is_preliminary, v.created_at, o.order_number,
                (SELECT MAX(v2.version) FROM report_verifications v2
                  WHERE v2.tenant_id = v.tenant_id AND v2.order_id = v.order_id) AS latest_version
         FROM report_verifications v
         JOIN order_bookings o ON o.id = v.order_id AND o.tenant_id = v.tenant_id
         WHERE v.verify_token_hash = $1 AND v.order_id = $2
         LIMIT 1`,
        [sha256Hex(t), orderId]
      )
    ).rows[0];
    if (!row) return { valid: false, orderId };
    const version = Number(row.version);
    // Lab identity is disclosed only for a valid token, and is the issuing tenant's own branding.
    const issuer = await tenantService.resolveTenantConfiguration(String(row.tenant_id)).catch(() => null);
    return {
      valid: true,
      orderId,
      labName: issuer?.brandingName?.trim() || undefined,
      labLogoUrl: issuer?.branding?.logoUrl ?? issuer?.logoUrl ?? undefined,
      orderNumber: row.order_number as string,
      reportDate: new Date(row.created_at).toISOString(),
      version,
      status: version === Number(row.latest_version) ? "CURRENT" : "SUPERSEDED",
      preliminary: Boolean(row.is_preliminary),
      pdfSha256: row.pdf_sha256 as string
    };
  }
};
