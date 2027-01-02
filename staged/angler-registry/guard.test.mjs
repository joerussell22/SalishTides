import assert from "node:assert/strict";
import test from "node:test";
import { createHandler } from "./guard.mjs";

const origin = "https://members.example.test";
const url = origin + "/api/angler";
const headers = {
  cookie: "session=test-only",
  origin,
  "x-salish-request": "1",
  "content-type": "application/json; charset=UTF-8",
  "sec-fetch-site": "same-origin",
};
const session = () => ({
  user: { id: "member_A", emailVerified: true, email: "private@example.test" },
  session: { userId: "member_A", expiresAt: new Date(Date.now() + 60_000) },
});

function post(overrides = {}, body = '{"action":"me"}', target = url) {
  const h = new Headers(headers);
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) h.delete(key);
    else h.set(key, value);
  }
  return new Request(target, { method: "POST", headers: h, body, duplex: "half" });
}

function setup() {
  const calls = [];
  const bindings = {
    origin,
    limit: async () => { calls.push("limit"); return true; },
    auth: { api: { getSession: async options => { calls.push(options); return session(); } } },
    admit: async id => { calls.push(id); return true; },
    execute: async (id, command) => { calls.push([id, command]); return { ok: true }; },
  };
  return { calls, bindings };
}

async function check(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(response.headers.get("set-cookie"), null);
  const text = await response.text();
  assert.doesNotMatch(text, /member_A|private@example|test-only/);
  return JSON.parse(text);
}

test("each request revalidates the cookie and sends only the server ID and command to the registry", async () => {
  const { bindings, calls } = setup();
  const handle = createHandler(bindings);
  assert.deepEqual(await check(await handle(post({ "x-user-id": "other" })), 200), { ok: true });
  assert.equal(calls[0], "limit");
  assert.deepEqual(calls[1].query, { disableCookieCache: true });
  assert.deepEqual([...calls[1].headers], [["cookie", headers.cookie]]);
  assert.deepEqual(calls.slice(2), ["member_A", ["member_A", { action: "me" }]]);
  bindings.auth.api.getSession = async () => null;
  await check(await handle(post()), 401);
  assert.equal(calls.length, 5);
});

test("only the exact HTTPS endpoint accepts same-origin POST JSON with the custom header", async () => {
  const { bindings, calls } = setup();
  const handle = createHandler(bindings);
  for (const target of [url + "?q=1", url + "/", url + "#part", "https://other.test/api/angler"]) {
    await check(await handle(post({}, "{}", target)), 404);
  }
  for (const method of ["GET", "OPTIONS", "DELETE"]) {
    await check(await handle(new Request(url, { method, headers })), 405);
  }
  for (const override of [{ origin: null }, { origin: "null" }, { origin: "https://other.test" },
    { "x-salish-request": null }, { "x-salish-request": "0" }, { "sec-fetch-site": "same-site" }]) {
    await check(await handle(post(override)), 403);
  }
  for (const override of [{ "content-type": "text/plain" }, { "content-type": null },
    { "content-type": "application/json;charset=latin1" }, { "content-encoding": "gzip" }]) {
    await check(await handle(post(override)), 415);
  }
  await check(await handle(post({ cookie: null })), 401);
  await check(await handle(post({ authorization: "Bearer test-only" })), 401);
  assert.ok(calls.every(v => v === "limit"));
});

test("bounded UTF-8 JSON object reader checks declared and streamed lengths", async () => {
  const { bindings, calls } = setup();
  const handle = createHandler(bindings);
  for (const body of ["", "null", "[]", "false", "{", '{"constructor":{}}', new Uint8Array([255])]) {
    await check(await handle(post({}, body)), 400);
  }
  await check(await handle(post({ "content-length": "9" })), 400);
  await check(await handle(post({ "content-length": "4097" })), 413);
  const stream = new ReadableStream({
    start(c) { c.enqueue(new Uint8Array(4096)); c.enqueue(new Uint8Array(1)); c.close(); },
  });
  await check(await handle(post({}, stream)), 413);
  await check(await handle(post({}, JSON.stringify({ value: "é".repeat(2048) }))), 413);
  assert.ok(calls.every(v => v === "limit"));
  await check(await handle(post({}, "{}".padEnd(4096))), 200);
});

test("expired, unverified, impersonated and inconsistent sessions cannot enter", async () => {
  const { bindings, calls } = setup();
  for (const state of [null, {}, { user: session().user },
    ...[{ emailVerified: false }, { emailVerified: "true" }, { id: "" }].map(change =>
      ({ ...session(), user: { ...session().user, ...change } })),
    ...[{ userId: "other" }, { expiresAt: new Date(0) }, { expiresAt: "invalid" },
      { expiresAt: undefined }, { impersonatedBy: "other" }].map(change =>
      ({ ...session(), session: { ...session().session, ...change } }))]) {
    bindings.auth.api.getSession = async () => state;
    await check(await createHandler(bindings)(post()), 401);
  }
  assert.ok(calls.every(v => v === "limit"));
});

test("limiting precedes login and reading the body, and membership needs an affirmative decision", async () => {
  const { bindings, calls } = setup();
  for (const value of [false, undefined, 1, "yes"]) {
    const request = post({ cookie: null });
    await check(await createHandler({ ...bindings, limit: async () => value })(request), 429);
    assert.equal(request.bodyUsed, false);
    await check(await createHandler({ ...bindings, admit: async () => value })(post()), 403);
  }
  assert.ok(!calls.some(Array.isArray));
});

test("incomplete configuration, dependency errors and handled denials disclose no details", async () => {
  const { bindings } = setup();
  for (const key of Object.keys(bindings)) {
    await check(await createHandler({ ...bindings, [key]: undefined })(post()), 503);
  }
  for (const bad of ["http://members.example.test", origin + "/", "invalid"]) {
    await check(await createHandler({ ...bindings, origin: bad })(post()), 503);
  }
  const fail = async () => { throw new Error("private@example.test"); };
  for (const override of [{ auth: { api: { getSession: fail } } }, { limit: fail },
    { admit: fail }, { execute: fail }, { execute: async () => null }]) {
    await check(await createHandler({ ...bindings, ...override })(post()), 503);
  }
  const handler = createHandler({ ...bindings, execute: async () => ({ error: "private@example.test" }) });
  assert.deepEqual(await check(await handler(post()), 403), { error: "not_allowed" });
});
