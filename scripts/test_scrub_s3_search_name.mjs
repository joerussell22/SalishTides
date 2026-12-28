// SCRUB S3: the Search link keeps an accessible name where CSS hides its word.
// Run: node --test scripts/test_scrub_s3_search_name.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const js = read("nav.js"), css = read("nav.css");

test("nav.js names the Search link it adds, and the name is the word it shows", () => {
  const make = /var sLink = document\.createElement\("a"\);[^]*?tools\.insertBefore\(sLink, tools\.firstChild\);/.exec(js);
  assert.ok(make, "nav.js builds the Search link");
  assert.match(make[0], /sLink\.innerHTML = '[^]*?<span>([^<]+)<\/span>'/, "the link shows a word");
  const shown = /<span>([^<]+)<\/span>/.exec(make[0])[1];
  assert.match(make[0], new RegExp('sLink\\.setAttribute\\("aria-label", "' + shown + '"\\)'), 'the link is named with the word it shows: "' + shown + '" (WCAG 2.5.3 Label in Name)');
  assert.match(make[0], /<svg[^>]*aria-hidden="true"/, "the icon is decoration: the name is not left to it");
});

test("the word is hidden by width, which is why the name cannot live in it", () => {
  const media = /@media \(max-width:899px\)\{([^]*?)\n\}/.exec(css);
  assert.ok(media, "nav.css has the under-900 block");
  assert.match(media[1], /html body \.stnav-search span\{display:none\}/, "under 900 px the word is display:none");
  // From 900 px up the word shows again, beside the label: the two are the same text, so nothing is announced twice or differently.
  assert.match(css, /@media \(min-width:1100px\)\{[^]*?\.stnav-search span\{text-transform:uppercase/);
});

test("the same lesson already holds for the pill's halves: every control whose word CSS hides carries its name", () => {
  for (const half of ["Light", "Dark"]) assert.ok(js.includes('aria-label="' + half + ' theme" aria-pressed'), half + " half is named");
});
