import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import stripeRouter from "./stripe.js";
import trialRouter from "./trial.js";
import contentRouter from "./content.js";
import accountRouter from "./account.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(stripeRouter);
router.use(trialRouter);
router.use(contentRouter);
router.use(accountRouter);

export default router;
