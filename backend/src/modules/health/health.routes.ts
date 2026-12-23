import { Router } from "express";
import { getHealth, getReady } from "./health.controller";

const healthRouter = Router();

healthRouter.get("/", getHealth);
healthRouter.get("/ready", getReady);

export { healthRouter };
