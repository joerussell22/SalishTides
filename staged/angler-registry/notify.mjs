// Server only. Never put a personal address or a sign-in token in a queued event.
const ORIGIN = "https://salishvibes.com";
const KINDS = new Set(["request", "accepted", "contact"]);

function validId(id) {
  return (Number.isSafeInteger(id) && id > 0) ||
    (typeof id === "string" && id.length > 0 && id.length <= 256 && !/[^!-~]/.test(id));
}

// A deliberately narrow single-mailbox format. Never trim, rewrite, or guess a
// different destination from the one the identity provider actually verified.
export function verifiedAddress(user) {
  if (!user || !Object.hasOwn(user, "emailVerified") || user.emailVerified !== true ||
      !Object.hasOwn(user, "email")) return null;
  const email = user.email;
  if (typeof email !== "string" || email.length > 254 || /[^!-~]/.test(email)) return null;
  const [local, domain, extra] = email.split("@");
  if (extra !== undefined || !domain || local.length > 64 ||
      !/^[a-z0-9_+.-]+$/i.test(local) || local.startsWith("-") ||
      local.split(".").some(part => !part)) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || !/^[a-z]{2,63}$/i.test(labels.at(-1))) return null;
  if (!labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return null;
  return email;
}

// claim must atomically consume an eligible event, checking current blocks,
// recipient consent, account eligibility and expiry. Never retry a consumed
// event here, even after ambiguous transport failure. The inbox is authoritative.
export async function deliverNotice(options) {
  try {
    const { eventId, claim, resolve, send, origin } = options;
    if (origin !== ORIGIN || !validId(eventId) || typeof claim !== "function" ||
        typeof resolve !== "function" || typeof send !== "function") return false;

    const event = await claim(eventId);
    if (!event || !Object.hasOwn(event, "kind") || !KINDS.has(event.kind) ||
        !Object.hasOwn(event, "recipientId") || !validId(event.recipientId)) return false;
    const to = verifiedAddress(await resolve(event.recipientId));
    if (!to) return false;

    // All events have identical content. The recipient must sign in and still
    // have permission to see the update, even if the email has been forwarded.
    return (await send({
      to,
      subject: "SalishTides inbox update",
      text: "Sign in to view your private inbox.\n\n" + ORIGIN + "/my-water#introductions"
    })) === true;
  } catch {
    // Provider and mailer errors may contain identity data.
    return false;
  }
}
