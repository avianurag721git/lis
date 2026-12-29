import { db } from "../../database/postgres";
import { env } from "../../config/env";
import { decryptReportBuffer, nablPdfEngine } from "../pdf-engine/nablPdf.engine";
import { ensureReportSecuritySchema } from "../pdf-engine/reportSecurity.schema";
import { ordersService } from "../orders/orders.service";
import { patientsRepository } from "../patients/patients.repository";
import { whatsappCloudService } from "./whatsappCloud.service";
import { whatsappSessionRepository } from "./whatsappSession.repository";
import { resolveWhatsAppTenant, whatsappDefaultCountryCode } from "./whatsappSecurity";
import {
  IncomingWhatsAppMessage,
  OutboundWhatsAppMessage,
  WhatsAppSession,
  WhatsAppSessionState
} from "./whatsapp.types";
import { logger } from "../../common/logger/logger";

const WHATSAPP_BOOKING_SOURCE = "WhatsApp Bot";
const MAX_WHATSAPP_BOOKINGS_PER_DAY = 2;

const mainMenuMessage = (): OutboundWhatsAppMessage => ({
  kind: "buttons",
  body: "Welcome 🏥\nHow can we help you today?",
  buttons: [
    { id: "download_report", title: "📄 Download Report" },
    { id: "book_home", title: "🏠 Book Collection" },
    { id: "track_sample", title: "📍 Track Sample" }
  ]
});

/**
 * SQL predicate: patient phone (any formatting) equals the sender's WhatsApp number.
 * `$sender` = sender digits in E.164 (no +); `$cc` = default country code for 10-digit national numbers.
 * The sender number is authenticated by Meta (signed webhook), so this binds data to the phone owner.
 */
const phoneMatchesSender = (col: string, senderParam: string, ccParam: string): string => `(
  regexp_replace(coalesce(${col}, ''), '\\D', '', 'g') = ${senderParam}::text
  OR (length(regexp_replace(coalesce(${col}, ''), '\\D', '', 'g')) = 10
      AND ${ccParam}::text || regexp_replace(coalesce(${col}, ''), '\\D', '', 'g') = ${senderParam})
  OR (regexp_replace(coalesce(${col}, ''), '\\D', '', 'g') ~ '^0[0-9]{10}$'
      AND ${ccParam}::text || substr(regexp_replace(coalesce(${col}, ''), '\\D', '', 'g'), 2) = ${senderParam})
)`;

/** Optional UHID typed by the user only narrows results among patients registered to the sender's phone. */
const uhidFilter = (text: string): string | null => {
  const q = text.trim().toUpperCase();
  return /^[A-Z0-9-]{3,40}$/.test(q) && /[A-Z]/.test(q) ? q : null;
};

const findSenderFinalReport = async (
  tenantId: string,
  senderDigits: string,
  text: string
): Promise<{ orderId: string; orderNumber: string } | null> => {
  if (!env.databaseUrl) return null;
  await ensureReportSecuritySchema();
  const result = await db.query(
    `SELECT o.id AS order_id, o.order_number
     FROM order_bookings o
     JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
     JOIN order_reports r ON r.tenant_id = o.tenant_id AND r.order_id = o.id
     WHERE o.tenant_id = $1
       AND o.status = 'COMPLETED'
       AND r.is_preliminary = FALSE
       AND ${phoneMatchesSender("p.phone", "$2", "$3")}
       AND ($4::text IS NULL OR p.uhid = $4 OR p.patient_code = $4)
     ORDER BY r.created_at DESC
     LIMIT 1`,
    [tenantId, senderDigits, whatsappDefaultCountryCode(), uhidFilter(text)]
  );
  const row = result.rows[0];
  if (!row) return null;
  return { orderId: row.order_id as string, orderNumber: row.order_number as string };
};

const findSenderLatestOrderStatus = async (
  tenantId: string,
  senderDigits: string,
  text: string
): Promise<{ orderNumber: string; status: string; samples: string[]; trackUrl: string | null } | null> => {
  if (!env.databaseUrl) return null;
  const orderRow = await db.query(
    `SELECT o.id, o.order_number, o.status, o.collection_type
     FROM order_bookings o
     JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
     WHERE o.tenant_id = $1
       AND ${phoneMatchesSender("p.phone", "$2", "$3")}
       AND ($4::text IS NULL OR p.uhid = $4 OR p.patient_code = $4)
     ORDER BY o.created_at DESC
     LIMIT 1`,
    [tenantId, senderDigits, whatsappDefaultCountryCode(), uhidFilter(text)]
  );
  const order = orderRow.rows[0];
  if (!order) return null;

  const samples = await db.query(
    `SELECT sample_type, status FROM samples WHERE tenant_id = $1 AND order_id = $2 ORDER BY created_at ASC`,
    [tenantId, order.id]
  );

  const trackUrl =
    order.collection_type === "HOME_COLLECTION"
      ? `${env.publicVerifyBaseUrl.replace(/\/verify.*$/, "")}/track-phleb/${order.id}`
      : null;

  return {
    orderNumber: order.order_number as string,
    status: order.status as string,
    samples: samples.rows.map((s) => `${s.sample_type}: ${s.status}`),
    trackUrl
  };
};

const parsePreferredTime = (raw: string): string | null => {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const bookHomeCollection = async (
  tenantId: string,
  senderDigits: string,
  ctx: Record<string, unknown>
): Promise<string> => {
  const address = String(ctx.address ?? "").trim().slice(0, 500);
  const preferredTimeText = String(ctx.preferredTime ?? "").trim().slice(0, 100);
  const testsRaw = String(ctx.tests ?? "").trim().slice(0, 300);
  const cc = whatsappDefaultCountryCode();

  const recent = await db.query(
    `SELECT COUNT(*)::int AS c
     FROM order_bookings o
     JOIN patients p ON p.id = o.patient_id AND p.tenant_id = o.tenant_id
     WHERE o.tenant_id = $1
       AND o.referred_doctor = $4
       AND o.created_at > NOW() - INTERVAL '24 hours'
       AND ${phoneMatchesSender("p.phone", "$2", "$3")}`,
    [tenantId, senderDigits, cc, WHATSAPP_BOOKING_SOURCE]
  );
  if ((recent.rows[0]?.c ?? 0) >= MAX_WHATSAPP_BOOKINGS_PER_DAY) {
    return "You already have a home collection booked today. Please call the lab to add more bookings.";
  }

  const needles = testsRaw
    .toLowerCase()
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const { tests } = await ordersService.listCatalog(tenantId);
  const matched = tests.filter((t) =>
    needles.some((needle) => t.name.toLowerCase().includes(needle) || (t.code?.toLowerCase() === needle))
  );
  if (!matched.length || !address) {
    return "We could not match those tests to our catalog. Reply *menu* to try again or call the lab to book.";
  }
  const testItems = matched.slice(0, 5).map((t) => ({ itemType: "TEST" as const, testId: t.id, quantity: 1 }));

  // Book only for a patient registered to the sender's (Meta-verified) number; otherwise register that number.
  const existing = await db.query(
    `SELECT id FROM patients p
     WHERE p.tenant_id = $1 AND ${phoneMatchesSender("p.phone", "$2", "$3")}
     ORDER BY p.created_at ASC
     LIMIT 1`,
    [tenantId, senderDigits, cc]
  );
  let patientId = existing.rows[0]?.id as string | undefined;
  if (!patientId) {
    const { patient } = await patientsRepository.createOrFind(tenantId, {
      name: `WhatsApp Patient ${senderDigits.slice(-4)}`,
      phone: `+${senderDigits}`,
      mobile: `+${senderDigits}`
    });
    patientId = patient.id;
  }

  const booked = await ordersService.book(tenantId, env.analyzerSystemUserId, {
    patientId,
    collectionType: "HOME_COLLECTION",
    collectionAddress: address,
    preferredCollectionTime: parsePreferredTime(preferredTimeText),
    items: testItems,
    referredDoctor: WHATSAPP_BOOKING_SOURCE
  });

  await db.query(
    `UPDATE order_bookings
     SET collection_address = $3,
         collection_notes = $4,
         preferred_collection_time = $5::timestamptz,
         updated_at = NOW()
     WHERE tenant_id = $1 AND id = $2`,
    [
      tenantId,
      booked.order.id,
      address,
      [testsRaw, preferredTimeText ? `Preferred: ${preferredTimeText}` : ""].filter(Boolean).join(" | ") || null,
      parsePreferredTime(preferredTimeText)
    ]
  );

  const trackUrl = `${env.publicVerifyBaseUrl.replace(/\/verify.*$/, "")}/track-phleb/${booked.order.id}`;
  return `✅ Home collection booked!\nBooking: ${booked.order.orderNumber}\nTests: ${testItems.length} test(s)\nAddress: ${address}\nPreferred: ${preferredTimeText || "ASAP"}\n\nTrack phlebotomist live:\n${trackUrl}`;
};

export const whatsappBotService = {
  parseWebhookBody(body: unknown): IncomingWhatsAppMessage[] {
    const messages: IncomingWhatsAppMessage[] = [];
    const b = body as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            metadata?: { phone_number_id?: string };
            messages?: Array<{
              from: string;
              id: string;
              type: string;
              text?: { body?: string };
              interactive?: { type?: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
            }>;
          };
        }>;
      }>;
    };

    for (const entry of b?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const phoneNumberId = change.value?.metadata?.phone_number_id;
        for (const msg of change.value?.messages ?? []) {
          if (typeof msg?.from !== "string") continue;
          const base = { from: msg.from, messageId: msg.id, ...(phoneNumberId ? { phoneNumberId } : {}) };
          if (msg.type === "text" && msg.text?.body) {
            messages.push({ ...base, type: "text", text: msg.text.body.slice(0, 1000) });
          } else if (msg.type === "interactive") {
            const btn = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
            if (btn) {
              messages.push({
                ...base,
                type: "interactive",
                buttonId: btn.id,
                buttonTitle: btn.title,
                text: btn.title
              });
            }
          }
        }
      }
    }
    return messages;
  },

  async handleIncoming(msg: IncomingWhatsAppMessage): Promise<void> {
    const phone = msg.from.replace(/\D/g, "");
    const tenantId = resolveWhatsAppTenant(msg.phoneNumberId);
    if (!tenantId || phone.length < 8) {
      logger.warn({ phoneNumberId: msg.phoneNumberId }, "WhatsApp message for unmapped business number ignored");
      return;
    }
    const existing = await whatsappSessionRepository.get(phone);
    const session =
      existing && existing.tenantId === tenantId ? existing : await whatsappSessionRepository.reset(phone, tenantId);

    const replies: OutboundWhatsAppMessage[] = [];
    const text = (msg.text ?? msg.buttonTitle ?? "").trim();
    const buttonId = msg.buttonId ?? "";

    if (buttonId === "download_report") {
      session.state = "MENU";
      session.context = {};
      replies.push(...(await this.sendSenderReport(session, "")));
    } else if (buttonId === "book_home") {
      session.state = "BOOK_ADDRESS";
      session.context = {};
      replies.push({ kind: "text", body: "🏠 Home Collection\n\nPlease send your full collection address (pin code included)." });
    } else if (buttonId === "track_sample") {
      session.state = "MENU";
      session.context = {};
      replies.push(...(await this.sendSenderStatus(session, "")));
    } else {
      replies.push(...(await this.handleState(session, text)));
    }

    await whatsappSessionRepository.upsert(session);

    for (const reply of replies) {
      try {
        await whatsappCloudService.send(phone, reply, msg.phoneNumberId);
      } catch (err) {
        logger.error({ err }, "WhatsApp outbound failed");
      }
    }
  },

  /** Reports are only ever sent back to the WhatsApp number registered on the patient record. */
  async sendSenderReport(session: WhatsAppSession, text: string): Promise<OutboundWhatsAppMessage[]> {
    const replies: OutboundWhatsAppMessage[] = [];
    const report = await findSenderFinalReport(session.tenantId, session.phone, text);
    if (!report) {
      replies.push({
        kind: "text",
        body: "No final report is available for this WhatsApp number. Reports are sent only to the mobile number registered at the lab. Reply *menu* for options."
      });
      return replies;
    }
    try {
      const { encrypted, fileName } = await nablPdfEngine.getEncryptedFile(session.tenantId, report.orderId, {
        finalOnly: true
      });
      replies.push({
        kind: "document",
        caption: `Your report (${report.orderNumber})`,
        filename: fileName,
        pdfBuffer: decryptReportBuffer(encrypted)
      });
    } catch {
      replies.push({
        kind: "text",
        body: `Report for ${report.orderNumber} is being prepared. Please try again shortly or visit the lab.`
      });
    }
    replies.push(mainMenuMessage());
    return replies;
  },

  async sendSenderStatus(session: WhatsAppSession, text: string): Promise<OutboundWhatsAppMessage[]> {
    const status = await findSenderLatestOrderStatus(session.tenantId, session.phone, text);
    if (!status) {
      return [{ kind: "text", body: "No booking found for this WhatsApp number. Reply *menu* to start over." }];
    }
    const sampleLines = status.samples.length ? status.samples.join("\n") : "No samples yet";
    let body = `📍 *Sample Status*\nBooking: ${status.orderNumber}\nOrder: ${status.status}\n\n${sampleLines}`;
    if (status.trackUrl) {
      body += `\n\n🚗 Live phlebotomist tracking:\n${status.trackUrl}`;
    }
    return [{ kind: "text", body }, mainMenuMessage()];
  },

  async handleState(session: WhatsAppSession, text: string): Promise<OutboundWhatsAppMessage[]> {
    const replies: OutboundWhatsAppMessage[] = [];
    const tenantId = session.tenantId;
    const lower = text.toLowerCase();

    if (lower === "hi" || lower === "hello" || lower === "menu") {
      session.state = "MENU";
      session.context = {};
      replies.push(mainMenuMessage());
      return replies;
    }

    switch (session.state as WhatsAppSessionState) {
      // Legacy states: an optional UHID only narrows among the sender's own records.
      case "REPORT_LOOKUP": {
        session.state = "MENU";
        replies.push(...(await this.sendSenderReport(session, text)));
        break;
      }

      case "TRACK_LOOKUP": {
        session.state = "MENU";
        replies.push(...(await this.sendSenderStatus(session, text)));
        break;
      }

      case "BOOK_ADDRESS": {
        session.context.address = text.slice(0, 500);
        session.state = "BOOK_TIME";
        replies.push({
          kind: "text",
          body: "Preferred collection date & time?\n(e.g. `2026-08-31 09:00` or `Tomorrow morning`)"
        });
        break;
      }

      case "BOOK_TIME": {
        session.context.preferredTime = text.slice(0, 100);
        session.state = "BOOK_TESTS";
        replies.push({
          kind: "text",
          body: "Which tests do you need?\n(e.g. `CBC, Lipid Profile, HbA1c` — we will match from our catalog)"
        });
        break;
      }

      case "BOOK_TESTS": {
        session.context.tests = text.slice(0, 300);
        try {
          const confirmation = await bookHomeCollection(tenantId, session.phone, session.context);
          replies.push({ kind: "text", body: confirmation });
        } catch (err) {
          logger.error({ err }, "WhatsApp home booking failed");
          replies.push({ kind: "text", body: "Sorry, we could not complete booking. Please call the lab or reply *menu*." });
        }
        session.state = "MENU";
        session.context = {};
        replies.push(mainMenuMessage());
        break;
      }

      default:
        session.state = "MENU";
        replies.push(mainMenuMessage());
    }

    return replies;
  },

  async sendMainMenu(to: string): Promise<void> {
    await whatsappCloudService.send(to.replace(/\D/g, ""), mainMenuMessage());
  }
};
