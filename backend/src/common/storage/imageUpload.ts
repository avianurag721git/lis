import { z } from "zod";
import { AppError } from "../errors/AppError";
import { HTTP_STATUS } from "../constants/httpStatus";

const DATA_URL_RE = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/;

export const uploadImageBodySchema = z.object({
  body: z.object({
    dataUrl: z
      .string()
      .trim()
      .max(3_000_000)
      .regex(DATA_URL_RE, "Only PNG, JPG, or WebP images are supported"),
    filename: z.string().trim().max(120).optional()
  })
});

export const uploadImageToFreeHost = async (
  dataUrl: string,
  filename?: string
): Promise<{ url: string; provider: "catbox" | "inline" }> => {
  const match = DATA_URL_RE.exec(dataUrl);
  const mime = match?.[1];
  const b64 = match?.[2];
  if (!mime || !b64) {
    throw new AppError("Invalid image format", HTTP_STATUS.BAD_REQUEST, "INVALID_IMAGE");
  }

  const buf = Buffer.from(b64, "base64");
  if (buf.length > 2 * 1024 * 1024) {
    throw new AppError("Image must be 2 MB or smaller", HTTP_STATUS.BAD_REQUEST, "IMAGE_TOO_LARGE");
  }

  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const safeName =
    (filename?.replace(/[^a-zA-Z0-9._-]/g, "") || `image.${ext}`).replace(/\.[^.]+$/, "") + `.${ext}`;

  try {
    const fd = new FormData();
    fd.append("reqtype", "fileupload");
    fd.append("fileToUpload", new Blob([new Uint8Array(buf)], { type: mime }), safeName);

    const resp = await fetch("https://catbox.moe/user/api.php", {
      method: "POST",
      body: fd,
      signal: AbortSignal.timeout(8000)
    });
    const text = (await resp.text()).trim();
    if (resp.ok && /^https:\/\/files\.catbox\.moe\/\S+$/.test(text)) {
      return { url: text, provider: "catbox" };
    }
  } catch {
    // Fall through to inline PNG/JPEG fallback if external host is unreachable
  }

  if (mime === "image/webp") {
    throw new AppError(
      "Free image host unreachable; please upload PNG or JPG",
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      "UPLOAD_FAILED"
    );
  }
  return { url: dataUrl, provider: "inline" };
};
