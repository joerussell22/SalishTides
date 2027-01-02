// The reference index and reader are generated independently. Require a real chapter per item.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source = path => readFileSync(new URL('../site/'+path,import.meta.url),'utf8');
const manual = source('book.js'), book = source('read.html'), data = JSON.parse(source('data/rigs.json'));
function index(fromChart) {
  const links = [], status = {};
  const context = {
    document:{getElementById:id => id==='bkRigsStatus'?status:{replaceChildren(){},appendChild(el){links.push(el)}}},
    window:{location:{search:fromChart?'?from_map=1&date=2026-12-30&note=private':''},
      SalishPlan:{url:to=>fromChart?to+'&date=2026-12-30':to}},
    mkEl:(tag,cls,text)=>({tag,cls,text,children:[],appendChild(el){this.children.push(el)}})
  };
  vm.runInNewContext(manual.slice(manual.indexOf('  function renderRigs('), manual.indexOf('  function renderAffiliates(')),context);
  context.renderRigs(data);
  return {links,status};
}
test('Each listed rig and knot opens its own illustrated article from the reference index',()=>{
  const {links,status}=index(false);
  assert.equal(links.length,data.items.length);
  assert.equal(links.length,33);
  assert.equal(new Set(links.map(el=>el.href)).size,links.length);
  assert.match(status.textContent,/illustrated steps/);
  for(const [i,link] of links.entries()){
    const slug=data.items[i].id;
    assert.equal(link.href,'./read.html#'+slug);
    const start=book.indexOf('<article id="'+slug+'"');
    assert.ok(start>=0,slug);
    const article=book.slice(start,book.indexOf('</article>',start));
    assert.match(article,/<h1/);
    assert.match(article,/<img /,slug);
  }
});
test('Rig and knot links use the approved trip query and omit unrelated data',()=>{
  const {links}=index(true);
  for(const [i,link] of links.entries()) assert.equal(link.href,'./read.html?from_map=1&date=2026-12-30#'+data.items[i].id);
});
