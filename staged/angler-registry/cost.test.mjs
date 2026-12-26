import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createBudget, budgetSchema } from "./cost.mjs";

function database(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(budgetSchema);
  const operations = [];
  const db = {
    withSession(mode) {
      assert.equal(mode, "first-primary");
      return {
        prepare(statement) {
          const prepared = sql.prepare(statement);
          return {
            bind(...values) {
              return {
                async first() {
                  await Promise.resolve();
                  operations.push({ statement, values });
                  return prepared.get(...values) ?? null;
                }
              };
            }
          };
        }
      };
    }
  };
  const rows = () => sql.prepare("SELECT lane,utc_day,used FROM daily_budget ORDER BY lane")
    .all().map(row => ({ ...row }));
  return { db, rows, operations };
}

test("missing, zero or invalid caps deny growth and mail before touching the database", async t => {
  const { db, operations } = database(t);
  for (const limit of [undefined, null, 0, -1, false, "10", 1.2, NaN, Infinity, 2 ** 53]) {
    const budget = createBudget({ db, actionsPerDay: limit, noticesPerDay: limit });
    for (const name of ["profile", "post", "search", "request", "accept", "share", "reveal"]) {
      assert.equal(await budget.allowAction("member", name), false);
    }
    assert.equal(await budget.allowMail("notice"), false);
  }
  assert.equal(operations.length, 0);
});

test("ownership and privacy exits remain available without budget or database", async () => {
  const budget = createBudget();
  for (const name of ["me", "revoke", "close", "block", "withdraw", "delete", "notifyOff"]) {
    assert.equal(await budget.allowAction("member", name), true);
  }
  assert.equal(await budget.allowAction("member", "profile"), false);
  assert.equal(await budget.allowMail("notice"), false);
});

test("multiple workers and actors reserve only the global cap, independently per lane", async t => {
  const { db, rows, operations } = database(t);
  const workers = [1, 2].map(() => createBudget({
    db, actionsPerDay: 5, noticesPerDay: 2, clock: () => 86400000
  }));
  const actions = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    workers[i % 2].allowAction("member-" + i, i % 2 ? "post" : "request")));
  const mails = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    workers[i % 2].allowMail("notice-" + i)));
  assert.equal(actions.filter(Boolean).length, 5);
  assert.equal(mails.filter(Boolean).length, 2);
  assert.equal(await workers[0].allowAction("member", "me"), true);
  assert.equal(await workers[0].allowAction("member", "unknown"), false);
  assert.equal(operations.length, 42);
  for (const { statement, values } of operations) {
    assert.match(statement, /^INSERT INTO daily_budget[\s\S]*RETURNING used$/);
    assert.deepEqual(values, values[0] === "action" ? ["action", 1, 5] : ["mail", 1, 2]);
  }
  assert.deepEqual(rows(), [
    { lane: "action", utc_day: 1, used: 5 },
    { lane: "mail", utc_day: 1, used: 2 }
  ]);
});

test("roll over at UTC midnight without accumulating rows or admitting stale workers", async t => {
  const { db, rows } = database(t);
  const next = Date.parse("2026-12-27T00:00:00Z");
  let now = next - 1;
  const b = createBudget({ db, actionsPerDay: 1, noticesPerDay: 1, clock: () => now });
  for (const [instant, expected] of [[next - 1, true], [next - 1, false], [next, true],
    [next - 1, false], [next, false], [next + 5 * 86400000, true], [next + 5 * 86400000, false]]) {
    now = instant;
    assert.equal(await b.allowAction("member", "profile"), expected);
    assert.equal(await b.allowMail("notice"), expected);
  }
  assert.equal(rows().length, 2);
});

test("database trouble and clock faults fail closed for metered events", async () => {
  for (const failure of [{}, { clock: () => NaN }, { clock: () => { throw new Error(); } },
    { db: { withSession() { throw new Error(); } } }]) {
    const b = createBudget({ ...failure, actionsPerDay: 1, noticesPerDay: 1 });
    assert.equal(await b.allowAction("member", "share"), false);
    assert.equal(await b.allowMail("notice"), false);
    assert.equal(await b.allowAction("member", "delete"), true);
  }
});
