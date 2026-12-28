// Offline coverage for the shared Recon card and the embedded sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

let style, copied;
const window = {}, document = { createElement: () => ({}), head: { appendChild(node) {style = node;} } };
const navigator = {clipboard:{async writeText(value){copied = value;}}};
vm.runInNewContext(readFileSync(new URL('../site/recon.js', import.meta.url), 'utf8'), {window, document, navigator});
const card = (fields = {}) => window.SalishRecon.render({
  name: 'Example', lat: 47, lon: -122, kind: 'river', ...fields
});

for (const kind of ['river', 'lake', 'beach', 'launch','pier']) {
  test(kind + ' places each safety message exactly once before the route', () => {
    const text = 'Restrictions & details';
    const accessPoint={lat:47.1,lon:-122.1,source:{url:'https://example.org/entry',title:'Public landing'}};
    const html = card({kind, accessPoint, answer:'Check before heading out', when:{banner:{title:'Check area',text}}});
    const at = html.indexOf('Restrictions &amp; details');
    assert.ok(at > 0 && at < html.indexOf('>Directions'));
    assert.equal(at, html.lastIndexOf('Restrictions &amp; details'));
    assert.equal(html.split('>Directions').length, 2);
    assert.doesNotMatch(html, /data-recon-tier1>[\s\S]*?rb-banner[\s\S]*?rb-fish-front/);
  });
}

test('Launch caution is visible once, escaped and leaves sibling facts unchanged', () => {
  const facts = Object.freeze([{k:'Caution', v:'A < B'}, {k:'Float', v:'Present'}]);
  const html=card({kind:'launch', recon:{facts},answer:'Check status before launching',
    when:{banner:{title:'Check before you go', text:'Road access changed'}}});
  assert.ok(html.indexOf('Road access changed') > 0 && html.indexOf('Road access changed') < html.indexOf('>Directions'));
  assert.ok(html.indexOf('A &lt; B') > 0 && html.indexOf('A &lt; B') < html.indexOf('>Directions'));
  assert.equal(html.split('A &lt; B').length,2);
  assert.match(html,/Place notes \(1\)[\s\S]*?Present/);
  assert.equal(facts.length,2);
});

test('Generic check reminder stays deduplicated and no empty slot appears', () => {
  const h=card({kind:'launch',answer:'Check status before launching',when:{banner:{title:'Check before you go',text:'Verify current launch status before you go.'}}});
  assert.doesNotMatch(h,/class="rb-banner/);
});
test('Unmapped cards retain the note without inventing a route',()=>{
  const h=card({lat:undefined,lon:undefined,when:{banner:{closed:true,title:'Closure',text:'Read the bulletin'}}});
  assert.doesNotMatch(h,/>Directions/);
  assert.equal(h.split('Read the bulletin').length,2);
  assert.ok(h.indexOf('data-slot="when"') < h.indexOf('Read the bulletin'));
});

test('Close uses on-canvas ink over the always-dark hero button, even on light sheets',()=>{
  assert.match(style.textContent, /\.rb-head-hero \.x\{[^}]*color:var\(--st-on-canvas\b/);
});

test('DDM rounds before degree split in both hemispheres',()=>{
  const ddm=window.SalishRecon.formatDDM;
  assert.equal(ddm(46.999999,-122.999999),"47° 00.000' N, 123° 00.000' W");
  assert.equal(ddm(-46.999999,122.999999),"47° 00.000' S, 123° 00.000' E");
  assert.equal(ddm(46.99999,-122.99999),"46° 59.999' N, 122° 59.999' W");
  assert.equal(ddm(47.6812,-122.4085),"47° 40.872' N, 122° 24.510' W");
  assert.equal(ddm(89.999999,-179.999999),"90° 00.000' N, 180° 00.000' W");
  assert.equal(ddm(NaN,-122),'');
  assert.equal(ddm(47,Infinity),'');
});

test('Copy location and its accessible name use the same carried coordinates',()=>{
  const spec = {name:'Boundary',lat:46.999999,lon:-122.999999,kind:'river'};
  const html=card(spec).replace(/&#39;/g,"'");
  const coords=html.match(/data-rb-ddm="([^"]+)"/)[1];
  assert.ok(html.includes('aria-label="Copy coordinates '+coords+'"'));
  let click;
  const root={querySelector:()=>null,setAttribute(){},addEventListener(type,f){if(type==='click') click=f;}};
  const host={querySelector:()=>root,setAttribute(){}};
  window.SalishRecon.wire(host,spec);
  click({target:{closest:selector=>selector==='[data-rb-ddm]'?{getAttribute:()=>coords}:null}});
  assert.equal(copied,"47° 00.000' N, 123° 00.000' W");
});

