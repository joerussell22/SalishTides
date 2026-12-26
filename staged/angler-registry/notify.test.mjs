import test from "node:test";
import assert from "node:assert/strict";
import { deliverNotice, verifiedAddress } from "./notify.mjs";

const origin = "https://salishvibes.com";
const email = "Test.Angler+private@sub.example.invalid";
const user = { email, emailVerified: true };

function fixture() {
  const calls = [];
  const options = {
    eventId: "notice-1",
    origin,
    async claim(id) {
      calls.push(["claim", id]);
      return { recipientId: "account-1", kind: "request" };
    },
    async resolve(id) {
      calls.push(["resolve", id]);
      return user;
    },
    async send(mail) {
      calls.push(["send", mail]);
      return true;
    }
  };
  return { calls, options };
}

test("only a single verified address from the provider is eligible", () => {
  assert.equal(verifiedAddress(user), email);
  for (const invalid of [null, undefined, {}, Object.create(user), { email },
    { email, emailVerified: "true" }, { email, emailVerified: 1 }, { email, emailVerified: false }]) {
    assert.equal(verifiedAddress(invalid), null);
  }
  for (const value of [null, [email], "", "a@", "@example.invalid", "a@localhost",
    email + "\r\nBcc: x@example.invalid", email + "\n", " " + email,
    email + ",x@example.invalid", "Name<" + email + ">", "a..b@example.invalid",
    "a@@example.invalid", "a@-example.invalid", "a@host..invalid", "a@host_.invalid",
    "a".repeat(65) + "@example.invalid", "x@" + "a".repeat(64) + ".invalid",
    "x@" + "long.".repeat(52) + "invalid"]) {
    assert.equal(verifiedAddress({ ...user, email: value }), null);
  }
});

test("only the claimed recipient is resolved and every kind uses the same private link", async () => {
  for (const kind of ["request", "accepted", "contact"]) {
    const { calls, options } = fixture();
    const claim = options.claim;
    const notice = { ...options, to: "untrusted@example.invalid", email: "other@example.invalid",
      claim: async id => ({ ...await claim(id), kind, text: "secret", place: "private spot" }) };
    assert.equal(await deliverNotice(notice), true);
    assert.deepEqual(calls, [
      ["claim", "notice-1"], ["resolve", "account-1"],
      ["send", { to: email, subject: "SalishTides inbox update",
        text: "Sign in to view your private inbox.\n\nhttps://salishvibes.com/my-water#introductions" }]
    ]);
  }
});

test("no default transport or alternate origin, and failed configuration consumes no events", async () => {
  const { options, calls } = fixture();
  for (const invalid of [undefined, null, {}, ...["claim", "send", "resolve", "eventId", "origin"]
    .map(key => ({ ...options, [key]: undefined })), ...["", "id\n", 0, -1, [], {}, 2.5]
    .map(eventId => ({ ...options, eventId })), ...["http://salishvibes.com", origin + "/",
      origin + ".invalid", origin + "@example.invalid", origin + "?next=external"]
    .map(origin => ({ ...options, origin }))]) {
    assert.equal(await deliverNotice(invalid), false);
  }
  assert.deepEqual(calls, []);
});

test("withdrawn, blocked, stale or unsupported events never resolve a private address", async () => {
  const { options, calls } = fixture();
  for (const event of [null, {}, { recipientId: "id", kind: "marketing" },
    { recipientId: "", kind: "request" }, { recipientId: [], kind: "accepted" }]) {
    assert.equal(await deliverNotice({ ...options, claim: async () => event }), false);
  }
  assert.deepEqual(calls, []);
});

test("a missing or unverified account at delivery suppresses the notice", async () => {
  const { options, calls } = fixture();
  for (const account of [null, { ...user, emailVerified: false }, { ...user, email: "bad" }]) {
    assert.equal(await deliverNotice({ ...options, resolve: async () => account }), false);
  }
  assert.deepEqual(calls.map(call => call[0]), ["claim", "claim", "claim"]);
});

test("an atomic single-use claim allows at most one dispatch across two workers", async () => {
  const { options, calls } = fixture();
  const available = new Set([1]);
  const job = { ...options, eventId: 1, claim: async id => available.delete(id) ? options.claim(id) : null };
  const results = await Promise.all([deliverNotice(job), deliverNotice(job)]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.deepEqual(calls.map(call => call[0]), ["claim", "resolve", "send"]);
});

test("only literal success counts and downstream failures never escape", async () => {
  const { options } = fixture();
  for (const result of [false, undefined, "sent", 1, { success: true }]) {
    assert.equal(await deliverNotice({ ...options, send: async () => result }), false);
  }
  for (const key of ["claim", "resolve", "send"]) {
    assert.equal(await deliverNotice({ ...options, [key]: async () => { throw new Error(email); } }), false);
  }
});
