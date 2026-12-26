// Staged server boundary. Use a revocable, server-backed Better Auth session
// and a host-only Secure, HttpOnly, SameSite cookie. No public route is enabled.
const MAX_BYTES = 4096;
const JSON_TYPE = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i;
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};

function deny(status, error = "not_allowed") {
  return Response.json({ error }, {
    status,
    headers: status === 405 ? { ...headers, Allow: "POST" } : headers,
  });
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Bound bytes even if the sender omits Content-Length. Finish reading before
// looking up authority so a slow upload cannot preserve a revoked session.
async function readCommand(request) {
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) return deny(400, "invalid_request");
  if (Number(length) > MAX_BYTES) return deny(413, "invalid_request");
  if (!request.body) return deny(400, "invalid_request");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > MAX_BYTES) {
        reader.cancel().catch(() => {});
        return deny(413, "invalid_request");
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    if (length !== null && Number(length) !== size) return deny(400, "invalid_request");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size));
    const command = JSON.parse(text, (key, value) => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        throw new TypeError();
      }
      return value;
    });
    return object(command) ? command : deny(400, "invalid_request");
  } catch {
    return deny(400, "invalid_request");
  } finally {
    reader.releaseLock();
  }
}

// The ID comes only from Better Auth. A verified email is required but stays
// with the provider. execute must validate each command and scope each row.
export function createHandler({ origin, auth, limit, admit, reauth, execute } = {}) {
  return async function handle(request) {
    try {
      const base = new URL(origin);
      if (base.protocol !== "https:" || base.origin !== origin ||
          typeof auth?.api?.getSession !== "function" ||
          typeof limit !== "function" || typeof admit !== "function" ||
          typeof execute !== "function") return deny(503, "unavailable");
      if (request.url !== origin + "/api/angler") return deny(404);
      if (request.method !== "POST") return deny(405);
      if (await limit(request) !== true) return deny(429, "try_later");
      const h = request.headers;
      // Accept only same-origin browser JSON requests. Never echo CORS headers.
      if (h.get("origin") !== origin || h.get("x-salish-request") !== "1" ||
          (h.has("sec-fetch-site") && h.get("sec-fetch-site") !== "same-origin")) return deny(403);
      if (!JSON_TYPE.test(h.get("content-type") || "") || h.has("content-encoding")) {
        return deny(415, "invalid_request");
      }
      const cookie = h.get("cookie");
      if (!cookie || h.has("authorization")) return deny(401, "sign_in_required");
      const command = await readCommand(request);
      if (command instanceof Response) return command;

      const state = await auth.api.getSession({
        headers: new Headers({ cookie }),
        query: { disableCookieCache: true },
      });
      const id = state?.user?.id;
      const session = state?.session;
      const expiry = session?.expiresAt;
      const until = expiry instanceof Date ? expiry.getTime() :
        typeof expiry === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(expiry)
          ? Date.parse(expiry) : NaN;
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
          state.user.emailVerified !== true || session?.userId !== id ||
          session.impersonatedBy || !(until > Date.now())) return deny(401, "sign_in_required");
      if (await admit(id) !== true || !(until > Date.now())) return deny(403);
      // A sensitive decision requires fresh proof for this exact provider
      // session. A cookie refresh alone is not proof of reauthentication.
      if (['share','reveal','delete'].includes(command.action) &&
          (typeof reauth !== 'function' || await reauth(id,session.id)!==true ||
           typeof session.id !== 'string' || !session.id || !(until > Date.now()))) return deny(403);
      const result = await execute(id, command);
      if (!object(result)) return deny(503, "unavailable");
      if (Object.hasOwn(result, "error")) return deny(403);
      return Response.json(result, { headers });
    } catch {
      // Provider and repository exceptions can contain contact details or IDs.
      return deny(503, "unavailable");
    }
  };
}
