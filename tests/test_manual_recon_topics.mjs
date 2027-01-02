import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=name=>readFileSync(new URL("../site/"+name,import.meta.url),"utf8");
const source=read("book.js"), topics=JSON.parse(read("data/book_topics.json")).topics;
const chips=read("recon.js");
const labels=[["tides-vs-currents","tides-vs-currents-50-min-rule"],["slack-current","slack-current-why-it-matters"],["salmon-id","salmon-identification"]];
for(const [alias,id] of labels){
  test("Recon resolves "+alias+" to the open, focused manual topic on either side of catalogue load",()=>{
    assert.ok(chips.includes('"'+alias+'"'));
    assert.equal(topics.filter(t=>t.id===id).length,1);
    let mounted=false,scrolled=0,focused=0;
    const el={tagName:"DETAILS",id:"topic-"+id,open:false,closest:()=>null,
      querySelector:s=>s==="summary"?{focus:o=>{assert.equal(o.preventScroll,true);focused++}}:null,
      scrollIntoView(){scrolled++}};
    const ctx={window:{location:{hash:"#"+alias}},document:{getElementById:key=>mounted&&key===el.id?el:null}};
    vm.runInNewContext(source.slice(source.indexOf("  var topicAliases"),source.indexOf("  function initSectionHistory")),ctx);
    ctx.openSection();
    assert.equal(scrolled,0);
    mounted=true;
    const hydration=source.split("\n").find(l=>l.includes('if (sectionId().indexOf("topic-") === 0)'));
    assert.ok(hydration);
    ctx.userMoved=true;
    vm.runInNewContext(hydration,ctx);
    assert.equal(el.open,true);
    assert.equal(focused,0);
    assert.equal(scrolled,0);
    el.open=false;
    ctx.userMoved=false;
    vm.runInNewContext(hydration,ctx);
    assert.equal(el.open,true);
    assert.equal(focused,1);
    assert.equal(scrolled,1);
    ctx.window.location.hash="#"+el.id;
    assert.equal(ctx.sectionId(),el.id);
    ctx.window.location.hash="#%";
    assert.equal(ctx.sectionId(),"");
    el.open=false;
    vm.runInNewContext(hydration,ctx);
    assert.equal(el.open,false);
  });
}
