#!/usr/bin/env node
// Offline PMTiles and activation audit. Use only with a trusted checkout.
// The vm isolates worker events, it is not a sandbox for untrusted JavaScript.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import vm from "node:vm";

const { values } = parseArgs({ options: {
  root: { type: "string", default: fileURLToPath(new URL("../", import.meta.url)) },
  strict: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean" }
}});
if (values.help) {
  console.log("node scripts/audit_tile_ranges.mjs [--root REPO] [--json] [--strict]\n" +
    "Exit 0 for a completed report, 1 for strict finding(s), 2 for a harness or input error.");
  process.exit(0);
}
const origin = "https://site.test", path = "/tiles/depth_bands.pmtiles";
const local = origin + path, edge = "https://tiles.salishvibes.com";
const allowed = ["cdn.jsdelivr.net","tiles.openfreemap.org","gis.charttools.noaa.gov","basemap.nationalmap.gov"];
const full = "abcdefgh", first = "bytes=0-3", last = "bytes=4-7";
const rows = [];
function record(name, ok, expected, observed) {
  rows.push({ name, status:ok ? "OK" : "RISK", expected, observed });
}
function partial(body, start) {
  return new Response(body, { status:206, headers:{
    "Content-Type":"application/octet-stream", "Accept-Ranges":"bytes",
    "Content-Length":String(body.length), "Content-Range":"bytes " + start + "-" + (start+body.length-1) + "/8"
  }});
}
function correct(resp, body, start) {
  return resp.status === 206 && resp.body === body && resp.length === String(body.length) &&
    resp.range === "bytes " + start + "-" + (start+body.length-1) + "/8";
}

// Cache Storage subset for GET fixtures without Vary. Range alone does not
// distinguish keys. Cache.put rejects direct 206 responses, unlike a plain Map.
function harness(source, network) {
  const location = new URL(origin + "/sw.js"), handlers = {}, stores = new Map();
  const trace = { requests:[], rejected206:0, deleted:[], claims:0 };
  const key = input => new URL(input.url || input, location).href;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async name => { trace.deleted.push(name); return stores.delete(name); },
    match: async request => {
      for (const cache of stores.values()) {
        const response = await cache.match(request);
        if (response) return response;
      }
    },
    open: async name => {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          keys: async () => Array.from(entries.keys(), u => new Request(u)),
          match: async request => entries.get(key(request))?.clone(),
          delete: async request => entries.delete(key(request)),
          put: async (request, response) => {
            if (response.status === 206) {
              trace.rejected206++;
              throw new TypeError("Cache.put cannot store a partial response directly");
            }
            if (response.headers.has("Vary")) throw new Error("Fixture does not support Vary");
            entries.set(key(request), response.clone());
          }
        });
      }
      return stores.get(name);
    }
  };
  const self = {
    location, addEventListener: (type, cb) => { handlers[type] = cb; },
    clients: { claim: async () => { trace.claims++; } }, skipWaiting: async () => {}
  };
  async function fetch(input, init) {
    const req = new Request(typeof input === "string" ? key(input) : input, init);
    trace.requests.push({ url:req.url, range:req.headers.get("Range") });
    return network(req);
  }
  vm.runInNewContext(source, { self, location, URL, Headers, Request, Response, caches,
    fetch, DOMException, AbortController, setTimeout, clearTimeout }, { filename:"site/sw.js", timeout:1000 });
  if (!handlers.fetch || !handlers.activate) throw new Error("Missing fetch or activate listener");
  async function event(type, request) {
    const waits = [];
    let answer;
    handlers[type]({ request, waitUntil: p => waits.push(p), respondWith: p => { answer = Promise.resolve(p); } });
    const response = await answer;
    await Promise.all(waits);
    if (!answer) return { bypass:true };
    if (!(response instanceof Response)) throw new Error("Worker returned no Response");
    return { status:response.status, range:response.headers.get("Content-Range"),
      length:response.headers.get("Content-Length"), body:await response.text() };
  }
  const get = (url, range) => event("fetch", new Request(url, { headers: range ? { Range:range } : {} }));
  return { trace, caches, get, activate: () => event("activate") };
}

function slices(req) {
  const range = req.headers.get("Range");
  if (range === first) return partial(full.slice(0,4), 0);
  if (range === last) return partial(full.slice(4), 4);
  if (!range) return new Response(full);
  return new Response("", { status:416, headers:{ "Content-Range":"bytes */8" } });
}
async function audit(source) {
  // The browser owns the request when respondWith is never called. Simulating
  // a 206 inside the worker here would conceal a broken bypass.
  async function bypass(name, requests) {
    const {get, trace, caches} = harness(source, slices);
    const observed = [];
    for (const [url, range] of requests) observed.push(await get(url,range));
    const names = await caches.keys();
    record(name, observed.every(r=>r.bypass) && !trace.requests.length && !names.length,
      "No respondWith, worker fetch, or cache access", {observed,trace,names});
  }
  await bypass("same-origin exact and repeated slices", [[local,first],[local,last],[local,first]]);
  await bypass("versioned archives", [[local+"?v=1",first],[local+"?v=2",first]]);
  await bypass("unsatisfiable or composite range", [[local,"bytes=9-20"],[local,"bytes=0-1,4-5"]]);
  await bypass("full PMTiles archive", [[local]]);
  await bypass("ranges on ordinary cacheable files", [[origin+"/app.js",first],[origin+"/data/boot.json",last]]);
  await bypass("edge archive and tile", [[edge+path,first],[edge+"/10/164/357.mvt"]]);
  for (const host of [...allowed,"api.weather.gov"]) {
    const url = "https://" + host;
    await bypass(host+" full and range", [[url+path,first],[url+"/catalog.json"],[url+"/style.js"]]);
  }
  const app = origin+"/app.js";
  {
    const {get,trace} = harness(source,slices);
    const seed=await get(app), range=await get(app,last), again=await get(app);
    record("warm shell and range",seed.body===full && range.bypass && again.body===full &&
      trace.requests.length===2 && trace.requests.every(r=>!r.range),
      "Full requests both revalidate. The ranged request skips the worker.",{seed,range,again,trace});
  }
  for (const status of [200,206]) {
    let offline=false;
    const {get,trace}=harness(source,()=> {
      if (offline) throw Error("Offline");
      return new Response("abcd",{status,headers:{"Content-Range":"bytes 0-3/8","Content-Length":"4"}});
    });
    const reply=await get(app);
    offline=true;
    const replay=await get(app);
    record("partial upstream response "+status,
      (status===206 ? correct(reply,"abcd",0) : reply.status===200 && reply.body==="abcd") &&
      replay.status===503 && !trace.rejected206,
      "Return the actual network response and never save a partial payload", {reply,replay,trace});
  }
  {
    const { caches, activate, trace } = harness(source, slices);
    const shell = source.match(/const\s+SHELL\s*=\s*["']([^"']+)["']/)?.[1];
    if (!shell) throw new Error("Cannot identify this checkout's shell cache");
    const old = "st-shell-previous", neighbors = ["unrelated-app-v1","st-shell-neighbor:%2Fother%2F"];
    for (const name of [old,shell,...neighbors]) await caches.open(name);
    await activate();
    const survivors = await caches.keys();
    record("activation cache ownership", survivors.includes(shell) && !survivors.includes(old) &&
      neighbors.every(k=>survivors.includes(k)) && trace.claims===1,
      "Remove only the prior shell in the app's own scope", {survivors,trace});
  }
}

try {
  const source = readFileSync(resolve(values.root, "site/sw.js"), "utf8");
  const sha256 = createHash("sha256").update(source).digest("hex");
  await audit(source);
  const risks = rows.filter(r => r.status === "RISK").length;
  const scope = "Local worker logic with synthetic GET events, ASCII bytes and no-Vary cache fixtures. " +
    "No actual network, browser storage, browser Range processing, CORS, Cloudflare, production data or latency measurements.";
  if (values.json) console.log(JSON.stringify({ scope,sha256,risks,rows },null,2));
  else {
    console.log(scope + "\nsite/sw.js SHA256 " + sha256);
    for (const r of rows) console.log(r.status, r.name, r.expected, JSON.stringify(r.observed));
    console.log(risks + " risks in " + rows.length + " cases.");
  }
  if (values.strict && risks) process.exitCode = 1;
} catch (err) {
  if (values.json) console.log(JSON.stringify({ status:"AUDIT_ERROR", error:err.message }));
  else console.error("AUDIT_ERROR", err.message);
  process.exitCode = 2;
}
