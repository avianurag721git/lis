import { ZodError, ZodTypeAny } from "zod";
import { Request, Response, NextFunction } from "express";
import { AppError } from "../errors/AppError";
import { HTTP_STATUS } from "../constants/httpStatus";

/**
 * Validates body and params against the schema, then writes the parsed result back so defaults,
 * trimming and coercion take effect. Parsed values are merged over the original objects so keys
 * the schema does not describe are preserved for controllers that still read them.
 * (Express 5 exposes `req.query` as a getter, so query is validated but not reassigned.)
 */
export const validate = (schema: ZodTypeAny) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params
      }) as { body?: unknown; params?: unknown };

      if (parsed && typeof parsed === "object") {
        if (parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body)) {
          req.body = { ...(req.body && typeof req.body === "object" ? req.body : {}), ...(parsed.body as object) };
        }
        if (parsed.params && typeof parsed.params === "object") {
          Object.assign(req.params, parsed.params as Record<string, string>);
        }
      }
      next();
    } catch (error: unknown) {
      if (error instanceof ZodError) {
        const firstIssue = error.issues[0];
        next(
          new AppError(
            firstIssue?.message ?? "Validation failed",
            HTTP_STATUS.BAD_REQUEST,
            "VALIDATION_ERROR"
          )
        );
        return;
      }
      next(error);
    }
  };
};
