// A global allowance for attempts, not a security rate limiter or billing cutoff.
// Authentication, privacy exits and even denied requests can still consume resources.
export const budgetSchema = `CREATE TABLE daily_budget (lane TEXT PRIMARY KEY NOT NULL CHECK(lane IN ('action','mail')), utc_day INTEGER NOT NULL CHECK(utc_day>=0), used INTEGER NOT NULL CHECK(used>0)) STRICT;`;

const privacy = new Set(["me", "revoke", "close", "block", "withdraw", "delete", "notifyOff"]);
const metered = new Set(["profile", "post", "search", "request", "accept", "share", "reveal"]);

// One row per lane. A stale worker cannot rewind a newer counter or reset its cap.
const reserve = `INSERT INTO daily_budget(lane,utc_day,used) VALUES(?,?,1)
  ON CONFLICT(lane) DO UPDATE SET
    utc_day=excluded.utc_day,
    used=CASE WHEN excluded.utc_day>daily_budget.utc_day THEN 1 ELSE daily_budget.used+1 END
  WHERE excluded.utc_day>daily_budget.utc_day OR
    (excluded.utc_day=daily_budget.utc_day AND daily_budget.used<?)
  RETURNING used`;

export function createBudget({ db, actionsPerDay, noticesPerDay, clock = Date.now } = {}) {
  async function take(lane, limit) {
    if (!Number.isSafeInteger(limit) || limit <= 0) return false;
    try {
      const now = clock();
      if (!Number.isSafeInteger(now) || now < 0) return false;
      const day = Math.floor(now / 86400000);
      const row = await db.withSession("first-primary").prepare(reserve).bind(lane, day, limit).first();
      return Number.isSafeInteger(row?.used) && row.used > 0 && row.used <= limit;
    } catch {
      return false;
    }
  }

  return {
    // notifyOff must only disable notices on an existing profile. Registration
    // with notifications disabled is still a new profile and consumes capacity.
    async allowAction(_actor, action) {
      if (privacy.has(action)) return true;
      return metered.has(action) && take("action", actionsPerDay);
    },
    async allowMail(_id) {
      return take("mail", noticesPerDay);
    }
  };
}
