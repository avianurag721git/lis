import { Request, Response } from "express";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { logger } from "../../common/logger/logger";
import { whatsappBotService } from "./whatsappBot.service";
import { verifyTokenMatches } from "./whatsappSecurity";

export const verifyWhatsAppWebhook = (req: Request, res: Response): void => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && verifyTokenMatches(token) && typeof challenge === "string") {
    res.status(HTTP_STATUS.OK).type("text/plain").send(challenge);
    return;
  }
  res.status(HTTP_STATUS.FORBIDDEN).send("Forbidden");
};

/** Runs only after verifyMetaSignature has authenticated the delivery. */
export const handleWhatsAppWebhook = async (req: Request, res: Response): Promise<void> => {
  res.status(HTTP_STATUS.OK).json({ received: true });

  const messages = whatsappBotService.parseWebhookBody(req.body);
  for (const msg of messages) {
    try {
      await whatsappBotService.handleIncoming(msg);
    } catch (err) {
      logger.error({ err }, "WhatsApp message handler failed");
    }
  }
};
