import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
const read = p => fs.readFileSync(path.resolve(import.meta.dirname,"../site",p),"utf8");
const source = read("species.js").replaceAll("\r\n","\n");
const {depth} = JSON.parse(read("data/species.json")).species.coho;
function part(start,end) {
  const a = source.indexOf(start), b = source.indexOf(end,a);
  assert.ok(a >= 0 && b > a);
  return source.slice(a,b);
}
test("Scenic plate only accepts bounded surface examples",()=>{
  const ctx={isNum:Number.isFinite};
  vm.runInNewContext(part("function useCohoArt","function cohoPlate"),ctx);
  assert.ok(ctx.useCohoArt(depth));
  for(const change of [{near_bottom:true},{min_ft:null},{max_ft:150},{min_ft:15,max_ft:10}]) {
    assert.ok(!ctx.useCohoArt([{...depth[0],...change}]));
  }
});
test("Coho depth and counter examples stay distinct, and leader length controls spacing",()=>{
  const calls=[],ctx={list:depth,resources:{water:"water",detail:"detail",terminal:"terminal"}};
  const noop=()=>{},gc=new Proxy({fillText:(...args)=>calls.push(args),lineTo:(x,y)=>calls.push(["line",x,y]),createLinearGradient:()=>({addColorStop:noop})},{get:(o,k)=>o[k]||noop});
  const canvas={width:1672,height:1276,getContext:()=>gc};
  vm.runInNewContext(part("function renderChart","\n  }\n"),ctx);
  for(const [i,d] of depth.entries()){
    calls.length=0;
    ctx.renderChart(canvas,i,36,false);
    const labels=calls.map(x=>x[0]);
    if([11,13].includes(d.source)){
      assert.ok(labels.includes("Reported setting"));
      assert.ok(!labels.some(v=>v.includes("below the surface")));
    }else{
      for(const ft of [d.min_ft,d.max_ft])assert.ok(calls.some(([t,x,y])=>t==="line"&&x===1530&&Math.abs(y-(277+6.08*ft))<.01));
    }
    assert.ok(labels.includes("36 in leader"));
  }
  for(const n of [30,40]){
    calls.length=0;
    ctx.renderChart(canvas,1,n,true);
    const dims=calls.filter(([t,x,y])=>t==="line"&&y===1044);
    assert.equal(dims.length,2);
    assert.ok(Math.abs(dims[1][1]-dims[0][1]-15.3*n)<.01);
  }
});
