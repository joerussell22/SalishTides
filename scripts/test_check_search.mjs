// Exercise the checker under the normal node --test run, before generated data exists.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

function check(code, rows = []) {
  return execFileSync(process.platform === "win32" ? "python" : "python3",
    ["-B", "-c", "import check_search as c\nfrom unittest.mock import patch\n" + code],
    { cwd: new URL("./", import.meta.url), input: JSON.stringify(rows), encoding: "utf8" });
}

test("search scores match direct JS calls in order, including aliases and duplicate rows", () => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(new URL("../site/search-match.js", import.meta.url), "utf8"), ctx);
  const rows = [
    ["Edmonds", "Edmonds Pier", "", []],
    ["crab", "Edmonds Pier", "", []],
    ["edmonds pier", "Édmonds Pier", "", []],
    ["launch", "Edmonds Pier", "", ["Launch"]],
    ["canal pier", "Union Pier", "Hood Canal", []],
    ["Edmonds", "Edmonds Pier", "", []]
  ];
  const out = check(String.raw`
rows = c.json.load(c.sys.stdin)
score = c.load_js_score()
with patch.object(c.subprocess, "check_output", wraps=c.subprocess.check_output) as call:
    scores = score(rows)
    assert call.call_count == 1
assert scores == c.py_scores(rows)
print(c.json.dumps(scores))
`, rows);
  assert.deepEqual(JSON.parse(out), rows.map(row => ctx.SalishSearchMatch.score(...row)));
});

test("search batch preserves place tie breaks, limits and link title priority", () => {
  check(String.raw`
places = [{"properties": {"kind": "pier", "name": n, "squid": True}} for n in ("Zoo", "Bay", "Bay")]
links = [{"title": "Guide", "queries": ["squid"], "url": "a"},
         {"title": "Squid fishing", "queries": [], "url": "b"}]
for score in (c.load_js_score(), c.py_scores):
    assert c.hits_for(score, places, "squid", 2) == [(40, "Bay", "pier")] * 2
    assert [h[2] for h in c.link_hits(score, links, "squid")] == ["b", "a"]
`);
});

test("only absent Node permits fallback, failed or malformed search batch aborts", () => {
  check(String.raw`
from unittest import TestCase
case = TestCase()
with patch.object(c.shutil, "which", return_value=None):
    case.assertIsNone(c.load_js_score())
score = c.load_js_score()
rows = [("q", "title", "", [])]
with patch.object(c.subprocess, "check_output", side_effect=c.subprocess.CalledProcessError(1, "node")):
    case.assertRaises(c.subprocess.CalledProcessError, score, rows)
for bad in (b"!", b"{}", b"[]", b"[1,2]", b"[true]", b"[null]", b"[1e999]"):
    with patch.object(c.subprocess, "check_output", return_value=bad):
        case.assertRaises(ValueError, score, rows)
`);
});
