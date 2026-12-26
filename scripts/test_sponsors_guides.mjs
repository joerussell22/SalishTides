// Zero-dependency unit tests for Sponsors + Local Guides & Charters directory.
// Run: node --test scripts/test_sponsors_guides.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const guidesData = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "guides", "listings.json"), "utf8"));
const siteGuidesData = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "guides.json"), "utf8"));
const sponsorsData = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "sponsors", "sponsors.json"), "utf8"));
const siteSponsorsData = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "sponsors.json"), "utf8"));
const supportData = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "support.json"), "utf8"));
const guidesJsSrc = fs.readFileSync(path.join(ROOT, "site", "guides.js"), "utf8");
const sponsorsJsSrc = fs.readFileSync(path.join(ROOT, "site", "sponsors.js"), "utf8");
const supportJsSrc = fs.readFileSync(path.join(ROOT, "site", "support.js"), "utf8");
const sponsorsHtml = fs.readFileSync(path.join(ROOT, "site", "sponsors.html"), "utf8");
const guidesHtml = fs.readFileSync(path.join(ROOT, "site", "charters.html"), "utf8");
const mapHtml = fs.readFileSync(path.join(ROOT, "site", "map.html"), "utf8");
const placesJsSrc = fs.readFileSync(path.join(ROOT, "site", "places.js"), "utf8");

function loadGuidesApi() {
  const ctx = { window: null, console };
  ctx.window = ctx;
  vm.runInNewContext(guidesJsSrc, ctx, { filename: "site/guides.js" });
  return ctx.SalishGuides;
}

function loadSponsorsApi() {
  const ctx = { window: null, console };
  ctx.window = ctx;
  vm.runInNewContext(sponsorsJsSrc, ctx, { filename: "site/sponsors.js" });
  return ctx.SalishSponsors;
}

function loadSupportApi(slots = []) {
  const ctx = {
    window: null,
    console,
    URL,
    document: {
      querySelectorAll(sel) {
        return sel === "[data-support-slot]" ? slots : [];
      },
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(supportJsSrc, ctx, { filename: "site/support.js" });
  return ctx.SalishSupport;
}

test("ships empty sponsors/guides, live allowlisted PayPal.Me URL, and no embedded checkout SDKs", () => {
  assert.deepEqual(guidesData.listings, []);
  assert.deepEqual(siteGuidesData.listings, []);
  assert.deepEqual(sponsorsData.sponsors, []);
  assert.deepEqual(siteSponsorsData.sponsors, []);
  // Joe + Gemini-General, 11:15 AM PT (#144 comment 8074361919): hidden until the PayPal.me link is confirmed as the business's; support.js keeps every slot hidden while it is empty
  assert.deepEqual(supportData, { paypal_url: "" });

  const combined = sponsorsHtml + guidesHtml + sponsorsJsSrc + guidesJsSrc + supportJsSrc;
  assert.equal(/stripe|braintree|squareup|checkout\.js|paypal\.com\/sdk/i.test(combined), false, "no embedded checkout SDKs");
});

test("map.html links sponsors and guides from menu/footer, never on the map", () => {
  assert.ok(mapHtml.includes('href="./charters.html"'), "map.html links to ./charters.html");
  assert.ok(mapHtml.includes('href="./sponsors.html"'), "map.html links to ./sponsors.html");
  assert.ok(mapHtml.includes('<div id="map" aria-label="Fishing map of Puget Sound"></div>'), "map container stays clean");
  assert.ok(placesJsSrc.includes("Guides &amp; charters from here"), "port launch cards link to guides directory");
});

test("guides.js fail-closed gate: unverified listings NEVER show", () => {
  const { isVerifiedListing, filterListings, renderCard } = loadGuidesApi();

  const verifiedGuide = {
    id: "test-guide",
    business_name: "Test Sound Guide",
    service_type: "guide",
    port: "Edmonds",
    home_waters: ["Marine Area 9 · Admiralty Inlet"],
    species: ["chinook", "coho"],
    contact_url: "https://example.com/guide",
    sponsored: false,
    verification: {
      status: "verified",
      wdfw_guide_license: "WDFW-12345",
      uscg_captain_license: null,
      license_lookup_url: "https://wdfw.wa.gov/fishing/commercial/charters-guides",
      checked_on: "2026-12-23",
      checked_by: "reviewer",
    },
  };

  const verifiedSponsoredCharter = {
    id: "test-charter",
    business_name: "Test Westport Charter",
    service_type: "charter",
    port: "Westport",
    home_waters: ["Marine Area 2 · Westport-Ocean Shores"],
    species: ["halibut", "lingcod", "chinook"],
    contact_url: "https://example.com/charter",
    sponsored: true,
    verification: {
      status: "verified",
      wdfw_guide_license: null,
      uscg_captain_license: "USCG-OUPV-99999",
      license_lookup_url: "https://wdfw.wa.gov/fishing/commercial/charters-guides",
      checked_on: "2026-12-23",
      checked_by: "reviewer",
    },
  };

  const pendingListing = Object.assign({}, verifiedGuide, {
    id: "pending-1",
    verification: Object.assign({}, verifiedGuide.verification, { status: "pending" }),
  });
  const missingLicense = Object.assign({}, verifiedGuide, {
    id: "no-lic",
    verification: Object.assign({}, verifiedGuide.verification, { wdfw_guide_license: "", uscg_captain_license: null }),
  });
  const missingDate = Object.assign({}, verifiedGuide, {
    id: "no-date",
    verification: Object.assign({}, verifiedGuide.verification, { checked_on: "" }),
  });
  const missingLookup = Object.assign({}, verifiedGuide, {
    id: "no-lookup",
    verification: Object.assign({}, verifiedGuide.verification, { license_lookup_url: "http://insecure.example" }),
  });

  assert.equal(isVerifiedListing(verifiedGuide), true);
  assert.equal(isVerifiedListing(verifiedSponsoredCharter), true);
  assert.equal(isVerifiedListing(pendingListing), false, "pending listing must never show");
  assert.equal(isVerifiedListing(missingLicense), false, "missing license must never show");
  assert.equal(isVerifiedListing(missingDate), false, "missing checked_on must never show");
  assert.equal(isVerifiedListing(missingLookup), false, "non-https lookup must never show");
  assert.equal(renderCard(pendingListing), "", "renderCard returns empty string for unverified listing");

  const mixed = [verifiedGuide, verifiedSponsoredCharter, pendingListing, missingLicense, missingDate, missingLookup];
  assert.equal(filterListings(mixed, {}).length, 2, "only verified listings pass filterListings");

  // Port & species filtering
  const westport = filterListings(mixed, { port: "westport" });
  assert.equal(westport.length, 1);
  assert.equal(westport[0].id, "test-charter");

  const halibut = filterListings(mixed, { species: "halibut", type: "charter" });
  assert.equal(halibut.length, 1);
  assert.equal(halibut[0].id, "test-charter");

  // Sponsored badge & rel="sponsored"
  const sponsoredHtml = renderCard(verifiedSponsoredCharter);
  assert.ok(sponsoredHtml.includes(">Sponsored<"), "sponsored listing shows Sponsored label");
  assert.ok(sponsoredHtml.includes('rel="sponsored noopener noreferrer"'), "sponsored link carries rel=sponsored");
  assert.ok(sponsoredHtml.includes("USCG-OUPV-99999"), "shows verified USCG credential");
  assert.ok(sponsoredHtml.includes("Checked 2026-12-23"), "shows checked_on date");

  // A service type, credential or town never implies an available trip style.
  const shore = { ...verifiedGuide, port: "Kent", home_waters: ["Green River"], trip_styles: ["bank", "angler_boat"] };
  const charter = { ...verifiedSponsoredCharter, trip_styles: ["guide_boat"] };
  const options = [shore, charter, verifiedGuide, verifiedSponsoredCharter, { ...pendingListing, trip_styles: ["bank"] }];
  assert.equal(filterListings(options, { style: "bank" }).length, 1);
  assert.equal(filterListings(options, { style: "angler_boat", port: "green river", species: "coho", type: "guide" })[0], shore);
  assert.equal(filterListings(options, { style: "angler_boat", port: "westport" }).length, 0);
  assert.equal(filterListings(options, { style: "guide_boat" })[0], charter);
  assert.equal(filterListings(options, { style: "guide_boat" }).length, 1);
  assert.equal(filterListings(options, { style: "unknown" }).length, 0);
  assert.match(renderCard(shore), /From the bank · On your boat/);
  assert.match(renderCard(shore), /Home base/);
  assert.match(renderCard(charter), /On the guide’s boat/);
  assert.doesNotMatch(renderCard(verifiedGuide), /How you’ll fish/);
  for (const trip_styles of [null, "bank", [], ["bank", "bank"], ["bank", "unknown"], [["bank"]]]) {
    const invalid = { ...verifiedGuide, trip_styles };
    assert.equal(filterListings([invalid], { style: "bank" }).length, 0);
    assert.doesNotMatch(renderCard(invalid), /How you’ll fish/);
  }

  const standardHtml = renderCard(verifiedGuide);
  assert.equal(standardHtml.includes(">Sponsored<"), false, "non-sponsored listing does not show Sponsored badge");
  assert.ok(standardHtml.includes("WDFW-12345"), "shows verified WDFW license");
});

test("sponsors.js labels every rendered sponsor 'Sponsored' and hides mailto until real contact_email is set", () => {
  const { safeEmail, validSponsor, renderSponsorCard } = loadSponsorsApi();
  const s = { name: "Test Tackle Shop", url: "https://example.com/tackle", tier: "Local Partner", summary: "Puget Sound gear." };
  assert.equal(validSponsor(s), true);
  assert.equal(validSponsor({ name: "Bad", url: "http://insecure.example" }), false);
  const html = renderSponsorCard(s);
  assert.ok(html.includes(">Sponsored<"), "sponsor card must carry Sponsored label");
  assert.ok(html.includes('rel="sponsored noopener noreferrer"'), "sponsor link must carry rel=sponsored");
  assert.ok(sponsorsHtml.includes("FTC disclosure"), "sponsors.html includes FTC disclosure");
  assert.equal(safeEmail(""), "");
  assert.equal(safeEmail("sponsors@salishtides.example"), "");
  assert.equal(safeEmail("joe@example.com"), "");
  assert.equal(safeEmail("partners@salishvibes.com"), "partners@salishvibes.com");
  assert.equal(sponsorsData.contact_email, "", "ships with empty contact_email until Joe supplies a real address");
  assert.equal(sponsorsHtml.includes(".example"), false, "no .example placeholder address in sponsors.html");
  assert.equal(guidesData.wdfw_license_lookup_url, "https://wdfw.wa.gov/fishing/commercial/charters-guides");
  // Retired USCG Homeport portal (shut down April 2025) must never appear anywhere
  const issueForm = fs.readFileSync(path.join(ROOT, ".github", "ISSUE_TEMPLATE", "guide-listing.yml"), "utf8");
  const schemaMd = fs.readFileSync(path.join(ROOT, "data", "guides", "SCHEMA.md"), "utf8");
  for (const [name, txt] of [
    ["charters.html", guidesHtml],
    ["guides.js", guidesJsSrc],
    ["listings.json", JSON.stringify(guidesData)],
    ["site/data/guides.json", JSON.stringify(siteGuidesData)],
    ["guide-listing.yml", issueForm],
  ]) {
    assert.equal(/homeport\.uscg\.mil/i.test(txt), false, `${name} must not link retired homeport.uscg.mil`);
  }
  assert.equal(guidesHtml.includes("uscgLookupLink"), false, "charters.html must not carry dead #uscgLookupLink");
  assert.equal(/https:\/\/homeport\.uscg\.mil/i.test(schemaMd), false, "SCHEMA.md must not link retired homeport.uscg.mil");
});

test("support.js enforces strict PayPal allowlist, hides when empty, labels 'Support SalishTides' (not 'Donate')", () => {
  const mkSlot = (kind) => ({
    hidden: true,
    innerHTML: "",
    getAttribute(k) { return k === "data-support-slot" ? kind : null; },
  });
  const slots = [mkSlot("menu"), mkSlot("footer"), mkSlot("sponsors")];
  const api = loadSupportApi(slots);

  // Label & non-deductible note checks
  assert.equal(api.LABEL, "Support SalishTides");
  assert.equal(/donate/i.test(api.LABEL), false, "must NOT say Donate");
  assert.equal(/donate/i.test(api.NOTE), false, "note must NOT say Donate");
  assert.match(api.NOTE, /SalishVibes LLC/i);
  assert.match(api.NOTE, /for-profit/i);
  assert.match(api.NOTE, /not tax-deductible|aren't tax-deductible/i);

  // Strict allowlist: ONLY https://www.paypal.com/... or https://paypal.me/...
  assert.equal(api.safePayPalUrl("https://www.paypal.com/ncp/payment/ABC123"), "https://www.paypal.com/ncp/payment/ABC123");
  assert.equal(api.safePayPalUrl("https://paypal.me/salishvibes"), "https://paypal.me/salishvibes");
  for (const bad of [
    "",
    "   ",
    "http://www.paypal.com/ncp/payment/ABC123",
    "http://paypal.me/salishvibes",
    "https://paypal.com/ncp/payment/ABC123",
    "https://www.paypal.com/",
    "https://paypal.me/",
    "https://www.paypal.com.evil.example/pay",
    "https://paypal.me@evil.example/pay",
    "https://venmo.com/u/salishvibes",
    "javascript:alert(1)",
  ]) {
    assert.equal(api.safePayPalUrl(bad), "", `must reject ${bad}`);
  }

  // Empty paypal_url keeps all slots hidden
  assert.equal(api.applySupport({ paypal_url: "" }), "");
  for (const s of slots) {
    assert.equal(s.hidden, true);
    assert.equal(s.innerHTML, "");
  }

  // Valid PayPal URL reveals all three slots with target=_blank rel=noopener and non-deductible note
  assert.equal(api.applySupport({ paypal_url: "https://paypal.me/salishvibes" }), "https://paypal.me/salishvibes");
  for (const s of slots) {
    assert.equal(s.hidden, false);
    assert.ok(s.innerHTML.includes("Support SalishTides"), "uses Support SalishTides label");
    assert.equal(/donate/i.test(s.innerHTML), false, "never says Donate");
    assert.ok(s.innerHTML.includes('target="_blank"'), "opens in new tab");
    assert.ok(s.innerHTML.includes('rel="noopener noreferrer"'), "includes rel=noopener noreferrer");
    assert.ok(s.innerHTML.includes("SalishVibes LLC"), "mentions SalishVibes LLC");
    assert.ok(s.innerHTML.includes("tax-deductible"), "mentions not tax-deductible");
  }

  // HTML wiring checks: slots exist in menu, footer, and sponsors page; nothing in #map
  assert.ok(mapHtml.includes('data-support-slot="menu" hidden'));
  assert.ok(mapHtml.includes('data-support-slot="footer" hidden'));
  assert.ok(sponsorsHtml.includes('data-support-slot="sponsors" hidden'));
});

test("guides.html is a thin redirect to the one charters page, and the public listing form asks for no private info (AO-035 §2)", () => {
  const stub = fs.readFileSync(path.join(ROOT, "site", "guides.html"), "utf8");
  assert.ok(stub.includes('content="0; url=./charters.html"') && stub.includes('data-to="./charters.html"') && stub.includes('href="./charters.html"'));
  assert.ok(!stub.includes("guides.js"), "the stub is not a second directory page");
  const form = fs.readFileSync(path.join(ROOT, ".github", "ISSUE_TEMPLATE", "guide-listing.yml"), "utf8");
  const ids = [...form.matchAll(/^\s+id: (\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ["business_name", "public_website", "wdfw_license_lookup", "verification_terms"]);
  assert.ok(form.includes("Do not post private information"));
});

test("sponsors.html shows no draft tiers to the public (AO-035 §2)", () => {
  const visible = fs.readFileSync(path.join(ROOT, "site", "sponsors.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  assert.equal(/tiersHeading|Planned sponsor tiers|badge placeholder/.test(visible), false);
});
