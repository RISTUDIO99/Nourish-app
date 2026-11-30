import { getAuth } from "@clerk/express";
import { Router, type IRouter } from "express";
import { query } from "../lib/db.js";

const router: IRouter = Router();
const TRIAL_DAYS = 14;

function requireUserId(req: Parameters<typeof getAuth>[0]): string | null {
  const auth = getAuth(req);
  const claimedUserId = auth.sessionClaims?.userId;
  return typeof claimedUserId === "string" ? claimedUserId : auth.userId ?? null;
}

/**
 * The conflict clause deliberately changes nothing. This makes repeat requests,
 * logins, reinstalls, and concurrent first requests return the original trial.
 */
router.get("/trial/status", async (req, res) => {
  const userId = requireUserId(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  try {
    res.setHeader("Cache-Control", "private, no-store");
    const result = await query(
      `INSERT INTO account_trials (clerk_user_id, trial_started_at, trial_ends_at)
       VALUES ($1, NOW(), NOW() + INTERVAL '${TRIAL_DAYS} days')
       ON CONFLICT (clerk_user_id) DO UPDATE SET clerk_user_id = EXCLUDED.clerk_user_id
       RETURNING trial_started_at, trial_ends_at, CURRENT_TIMESTAMP AS server_now`,
      [userId],
    );
    const row = result.rows[0] as {
      trial_started_at: Date;
      trial_ends_at: Date;
      server_now: Date;
    };
    const now = new Date(row.server_now).getTime();
    const endsAt = new Date(row.trial_ends_at).getTime();
    const daysRemaining = Math.max(0, Math.ceil((endsAt - now) / 86_400_000));
    return res.json({
      serverNow: new Date(now).toISOString(),
      trialStartedAt: new Date(row.trial_started_at).toISOString(),
      trialEndsAt: new Date(row.trial_ends_at).toISOString(),
      active: endsAt > now,
      daysRemaining,
    });
  } catch (error) {
    return res.status(500).json({
      error: "Could not initialize account trial. Please try again.",
    });
  }
});

export default router;