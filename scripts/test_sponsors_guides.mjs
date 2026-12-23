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
const guidesJsSrc = fs.readFileSync(path.join(ROOT, "site", "guides.js"), "utf8");
const sponsorsJsSrc = fs.readFileSync(path.join(ROOT, "site", "sponsors.js"), "utf8");
const sponsorsHtml = fs.readFileSync(path.join(ROOT, "site", "sponsors.html"), "utf8");
const guidesHtml = fs.readFileSync(path.join(ROOT, "site", "guides.html"), "utf8");
const indexHtml = fs.readFileSync(path.join(ROOT, "site", "index.html"), "utf8");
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

test("ships EMPTY with no invented sponsors or guide listings and zero payment code", () => {
  assert.deepEqual(guidesData.listings, []);
  assert.deepEqual(siteGuidesData.listings, []);
  assert.deepEqual(sponsorsData.sponsors, []);
  assert.deepEqual(siteSponsorsData.sponsors, []);

  const combined = sponsorsHtml + guidesHtml + sponsorsJsSrc + guidesJsSrc;
  assert.equal(/stripe|paypal|braintree|squareup|checkout\.js/i.test(combined), false, "no payment code ($0)");
});

test("index.html links sponsors and guides from menu/footer, never on the map", () => {
  assert.ok(indexHtml.includes('href="./guides.html"'), "index.html links to ./guides.html");
  assert.ok(indexHtml.includes('href="./sponsors.html"'), "index.html links to ./sponsors.html");
  assert.ok(indexHtml.includes('<div id="map" aria-label="Fishing map of Puget Sound"></div>'), "map container stays clean");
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
      license_lookup_url: "https://wdfw.wa.gov/licenses/commercial/guide",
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
      license_lookup_url: "https://homeport.uscg.mil/missions/merchant-mariners/merchant-mariner-credential-verification",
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

  const standardHtml = renderCard(verifiedGuide);
  assert.equal(standardHtml.includes(">Sponsored<"), false, "non-sponsored listing does not show Sponsored badge");
  assert.ok(standardHtml.includes("WDFW-12345"), "shows verified WDFW license");
});

test("sponsors.js labels every rendered sponsor 'Sponsored' with rel=sponsored", () => {
  const { validSponsor, renderSponsorCard } = loadSponsorsApi();
  const s = { name: "Test Tackle Shop", url: "https://example.com/tackle", tier: "Local Partner", summary: "Puget Sound gear." };
  assert.equal(validSponsor(s), true);
  assert.equal(validSponsor({ name: "Bad", url: "http://insecure.example" }), false);
  const html = renderSponsorCard(s);
  assert.ok(html.includes(">Sponsored<"), "sponsor card must carry Sponsored label");
  assert.ok(html.includes('rel="sponsored noopener noreferrer"'), "sponsor link must carry rel=sponsored");
  assert.ok(sponsorsHtml.includes("FTC disclosure"), "sponsors.html includes FTC disclosure");
  assert.ok(sponsorsHtml.includes("mailto:"), "sponsors.html includes mailto placeholder contact");
});
