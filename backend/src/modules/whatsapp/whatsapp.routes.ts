import express, { Router } from "express";
import { handleWhatsAppWebhook, verifyWhatsAppWebhook } from "./whatsapp.controller";
import { verifyMetaSignature } from "./whatsappSecurity";

/**
 * `whatsappWebhookRouter` must be mounted BEFORE the global `express.json()` so `express.raw` sees the
 * untouched bytes needed for X-Hub-Signature-256. `whatsappRouter` (mounted after express.json) only
 * works if the JSON parser captured `req.rawBody`; otherwise verifyMetaSignature rejects (fail closed).
 */
const whatsappRouter = Router();
const whatsappWebhookRouter = Router();

const rawJson = express.raw({ type: "*/*", limit: "1mb" });

whatsappWebhookRouter.get("/webhook", verifyWhatsAppWebhook);
whatsappWebhookRouter.post("/webhook", rawJson, verifyMetaSignature, handleWhatsAppWebhook);

whatsappRouter.get("/webhook", verifyWhatsAppWebhook);
whatsappRouter.post("/webhook", rawJson, verifyMetaSignature, handleWhatsAppWebhook);

export { whatsappRouter, whatsappWebhookRouter };
