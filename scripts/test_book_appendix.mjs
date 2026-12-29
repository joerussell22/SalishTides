import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const book = readFileSync(new URL("../site/book.js", import.meta.url), "utf8");
const start = book.indexOf("  var topicAliases = new Map(");
const end = book.indexOf("  function initSectionHistory()", start);
assert.ok(start >= 0 && end > start);
const sections = new vm.Script(book.slice(start, end), { filename: "site/book.js" });

test("the Appendix clears the chapter marker on first load and after Rigs", () => {
  const links = ["ch-salt", "ch-rigs"].map(id => ({
    id, current: id === "ch-salt",
    getAttribute: name => name === "href" ? "#" + id : null,
    setAttribute(name, value) { if (name === "aria-current") this.current = value === "true"; },
    removeAttribute(name) { if (name === "aria-current") this.current = false; }
  }));
  const elements = {
    "ch-rigs": { id: "ch-rigs", closest() { return this; } },
    "sec-a-0": { id: "sec-a-0", closest() { return null; }, scrollIntoView() {} }
  };
  const document = { getElementById: id => elements[id], querySelectorAll: () => links };
  const context = { document, window: { location: { hash: "#sec-a-0" } } };
  sections.runInNewContext(context);
  const current = () => links.filter(link => link.current).map(link => link.id);
  context.openSection();
  assert.deepEqual(current(), [], "direct Appendix link");
  context.window.location.hash = "#ch-rigs";
  context.openSection();
  assert.deepEqual(current(), ["ch-rigs"]);
  context.window.location.hash = "#sec-a-0";
  context.openSection();
  assert.deepEqual(current(), [], "Rigs to Appendix");
  context.markChapter(elements["ch-rigs"]);
  assert.deepEqual(current(), ["ch-rigs"], "Back to Rigs");
});
