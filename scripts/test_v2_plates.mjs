import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync, statSync} from "node:fs";
const asset = path => new URL("../site/"+path, import.meta.url);
const text = path => readFileSync(asset(path), "utf8");
const {plates} = JSON.parse(text("assets/plates/manifest.json"));
const facts = JSON.parse(text("assets/plates/facts.json")).plates;
const book = text("book.html");
test("The complete edition has thirteen referenced native photographs and no screen upscales",()=>{
  assert.deepEqual(Object.keys(plates).sort(), "P01 P02 P03 P03A P04 P05 P06 P07 P08 P09 P10 P11 P12".split(" "));
  for(const [id,p] of Object.entries(plates)){
    assert.equal(facts[id].status,"CLEAR");
    assert.deepEqual(p.native_px,[1344,756]);
    assert.deepEqual(p.print_px,[2688,1512]);
    assert.equal(p.print_provenance,"resampled_2x_lanczos_from_1344x756_native");
    assert.equal(p.source_sha256,facts[id].source_sha256);
    assert.equal(p.print_provenance,facts[id].print_provenance);
    assert.ok(statSync(asset(p.print_src)).size>1000);
    assert.deepEqual(p.editions.dark,p.editions.light);
    assert.deepEqual(Object.keys(p.editions.light),["640","960","1344"]);
    assert.ok(book.includes('data-plate="'+id+'"'));
    for(const row of Object.values(p.editions.light)){
      assert.equal(row.h,row.w*9/16);
      assert.equal(row.resampled_up,false);
      for(const fmt of ["avif","webp"]){
        assert.ok(statSync(asset(row[fmt])).size>1000);
        assert.ok(book.includes(row[fmt]+" "+row.w+"w"));
      }
    }
    for(const href of facts[id].sources) assert.ok(book.includes('href="'+href+'"'));
  }
});
test("Keep the schematic axis distinct from actual salmon depths and reference data",()=>{
  const p=facts.P03;
  assert.equal(p.depth_kind,"schematic_illustration_not_chart_datum");
  assert.ok(p.painted.length);
  assert.ok(book.includes(p.caption));
  const guide=text("species.js");
  assert.ok(guide.includes(p.caption));
  assert.ok(guide.includes("depthChart(g.depth, width) + tags + why + setup"));
  assert.equal((book.match(/class="bk-ref"/g)||[]).length,6);
  assert.doesNotMatch(book,/assets\/field\//);
  assert.ok(text("book.js").includes("entry.print_src"));
});

test("P03-B caption and P09 Palomar diagrams remain paired on screen and paper",()=>{
  const caption=facts.P03.caption;
  assert.match(caption,/^Illustrative schematic \(not to scale\): ~12 in green shock snubber clips to cannonball eye/);
  assert.match(caption,/release clip jaws pinch main line.*depth ticks \(30[-–]120 ft\).*MLLW chart \+ current tide height\.$/);
  const captions=[...book.matchAll(/<figcaption>([\s\S]*?)<\/figcaption>/g)].map(m=>m[1].replace(/<[^>]*>/g,"").replaceAll("&nbsp;"," "));
  assert.equal(captions.filter(c=>c.includes(caption)).length,2);
  assert.match(text("field.css"),/figcaption::after\{content:"\\00a0\+";white-space:nowrap/);
  assert.match(text("field.css"),/\.fb-knot-steps picture\{background:#0F1622/);
  const pairing=book.slice(book.indexOf('data-plate="P09"'),book.indexOf('id="sec-6-2"'));
  for(let n=1;n<=4;n++)for(const edition of ["","print/"]){
    const file="rigs/"+edition+"palomar-"+n+".svg";
    assert.ok(pairing.includes("./"+file));
    assert.ok(statSync(asset(file)).size>0);
  }
});
test("Downrigger graphics avoid a universal fixed weight on screen and paper",()=>{
  for(const edition of ["","print/"])assert.doesNotMatch(text("rigs/"+edition+"downrigger-trolling.svg"),/\b10\s*[-–—]\s*15\s*lb\b/i);
});
