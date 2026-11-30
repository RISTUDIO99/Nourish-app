import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { isOwnerAccount } from "../lib/owner-access.js";

const router: IRouter = Router();

router.get("/account/access", (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const userId = getAuth(req).userId;
  if (!userId) return res.status(401).json({ error: "Sign-in required." });
  return res.json({ userId, isOwner: isOwnerAccount(userId) });
});

export default router;
