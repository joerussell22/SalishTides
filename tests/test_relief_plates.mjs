import test from "node:test";
import vm from "node:vm";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const site = file => new URL("../site/"+file,import.meta.url);
function engine(){
  const ctx={window:{}};
  vm.runInNewContext(readFileSync(site("chart-land.js"),"utf8"),ctx);
  return ctx.window.SalishLand;
}
test("The two local relief plates follow the bundled MapLibre image schema and switch in place",()=>{
  const api=engine();
  const style=api.attach({sources:{},layers:[{id:"background"},{id:"park",paint:{}},{id:"water"}]},"light");
  assert.deepEqual(Object.keys(style.sources),["relief-wa","relief-sound"]);
  const swaps=[];
  api.palette({getLayer(){return null},getSource(id){return {updateImage({url}){swaps.push([id,url])}}}},"dark");
  for(const [id,src] of Object.entries(style.sources)){
    // Unsupported keys invalidate the entire initial style. Attribution belongs on the control.
    assert.deepEqual(Object.keys(src).sort(),["coordinates","type","url"]);
    assert.equal(src.type,"image");
    assert.equal(src.coordinates.length,4);
    const [nw,ne,se,sw]=src.coordinates;
    assert.ok(nw[0]<ne[0] && nw[1]>sw[1] && ne[0]===se[0] && se[1]===sw[1]);
    const dark=swaps.find(([source])=>id===source)[1];
    assert.equal(dark,src.url.replace("-light.","-dark."));
    for(const url of [src.url,dark]){
      assert.match(url,/^\.\/assets\/relief\/(wa|sound)-(light|dark)\.webp$/);
      assert.equal(readFileSync(site(url)).subarray(8,12).toString(),"WEBP");
    }
    assert.ok(style.layers.findIndex(layer=>layer.id===id)<style.layers.findIndex(layer=>layer.id==="water"));
  }
  assert.match(readFileSync(site("app.js"),"utf8"),/customAttribution: "[^"]*USGS The National Map/);
});
