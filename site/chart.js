/* The chart's compact station plate. Draw only the 30-minute NOAA series for
   the tide station already chosen by the map, never a neighbouring substitute.
   All location, vintage and scrubbing decisions stay in the existing engine. */
(function(){
  'use strict';
  const byId=id=>document.getElementById(id);
  const sheet=byId('sheet'), head=sheet&&sheet.querySelector('.sheet-head');
  if(!head)return;
  const wide=matchMedia('(min-width:900px) and (min-height:580px)');
  const title=document.createElement('div'), body=document.createElement('div');
  title.className='field-window';
  title.innerHTML='<span>Washington waters</span><strong></strong><button type="button" aria-label="Collapse chart summary" title="Collapse chart summary" aria-expanded="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 15l6-6 6 6"/></svg></button>';
  body.className='field-curve';body.hidden=true;
  body.innerHTML='<div class="curve-cap"><span></span><b></b></div><svg viewBox="0 0 300 73" role="img" aria-label="Predicted tide height in feet above or below mean lower low water"><defs><linearGradient id="tideInk" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".36"/><stop offset="1" stop-color="currentColor" stop-opacity=".03"/></linearGradient></defs><g class="light-cycle"></g><path class="curve-fill" fill="url(#tideInk)"/><path class="curve-stroke" stroke="currentColor" stroke-width="2" fill="none"/><path class="curve-rule" stroke="currentColor" stroke-dasharray="2 3"/><circle class="curve-mark" r="4.8" stroke="currentColor" stroke-width="2" fill="#f7cc75"/></svg><div class="sun-key" hidden></div><div class="curve-foot"><span></span><span>ft MLLW</span><span></span></div><div class="curve-controls"><button type="button" title="Return to live time">Now</button><input type="range" min="0" max="36" step="0.5" value="0" aria-label="Explore the next 36 hours"><output>+36h</output></div><div class="curve-forecast" hidden></div>';
  head.prepend(title);head.append(body);
  const $=s=>body.querySelector(s),toggle=title.querySelector('button'),input=$('input');
  toggle.onclick=()=>{
    const min=sheet.classList.toggle('plate-mini');
    toggle.title=min?'Expand chart summary':'Collapse chart summary';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.setAttribute('aria-expanded',String(!min));
  };
  const clock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'});
  const day=new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'America/Los_Angeles'});
  const H=3600000;
  const rangeHidden=()=>{
    const future=window.SalishTimeScrubber?.getState()?.offsetHours>0;
    body.hidden=!future;
    if(future){
      body.classList.add('missing');
      $('.curve-forecast').hidden=false;
      $('.curve-forecast').textContent='No station series for this time. Return to Now to see current conditions.';
      input.value=window.SalishTimeScrubber.getState().offsetHours;
      input.removeAttribute('aria-valuetext');
      $('button').setAttribute('aria-pressed','false');
    }
  };
  function isFreshMode(){
    const d=document.documentElement&&document.documentElement.dataset;
    return !!(d&&(d.stWater==='fresh'||d.stActivity==='rivers'));
  }
  function paint(){
    if(!wide.matches)return;
    const h=window.SalishHome||{},p=window.SalishPredictions,api=window.SalishTimeScrubber;
    const freshMode=isFreshMode();
    const fresh=freshMode||h.inland||h.marine===false;
    title.dataset.inland=String(Boolean(fresh));
    title.querySelector('strong').textContent=(freshMode&&!h.inland)?'Rivers & Lakes':(h.name||h.tide||(fresh?'Inland waters':'On the water'));
    title.querySelector('span').textContent=fresh?'Fresh water':h.name?'Current station':'Washington waters';
    const age=Date.now()-Date.parse(p?.generated_utc);
    if(!api||fresh||!p||p.__fromCache||!byId('bootAsOfRow')?.hidden||!Number.isFinite(age)||age< -5*60000||age>24*H)return rangeHidden();
    const tide=h.tide&&byId('tideChart')?.querySelector('svg')&&Object.values(p.tides||{}).find(t=>t&&t.name===h.tide&&t.status==='ok'&&t.datum==='MLLW'&&t.series_ft?.length);
    const station=tide||p.currents?.[h.id];
    if(!station||station.status!=='ok')return rangeHidden();
    const series=tide?station.series_ft:station.series_kt;
    if(!Array.isArray(series))return rangeHidden();
    const st=api.getState(),base=st.baseMs,now=window.SalishTime?.now()||st.targetMs;
    if(!Number.isFinite(now)||!Number.isFinite(base))return rangeHidden();
    const span=24*H,t0=Math.floor((now-2*H)/(H/2))*H/2;
    const pts=series.filter(a=>Array.isArray(a)&&typeof a[0]==='string'&&Number.isFinite(a[1])).map(([date,y])=>[Date.parse(date),y]).filter(([x])=>x>=t0&&x<=t0+span);
    if(pts.length<3||pts[0][0]>now||pts.at(-1)[0]<now||pts.some(([x],i)=>i&&(x<=pts[i-1][0]||x-pts[i-1][0]>H/2)))return rangeHidden();
    const vals=pts.map(a=>a[1]),lo=Math.min(0,...vals),hi=Math.max(1,...vals);
    const left=pts[0][0],right=pts.at(-1)[0];
    const x=t=>+(5+290*(t-left)/(right-left)).toFixed(2),y=v=>+(65-56*(v-lo)/(hi-lo)).toFixed(2);
    const j=Math.max(1,pts.findIndex(a=>a[0]>=now)),[tA,a]=pts[j-1],[tB,b]=pts[j];
    const height=a+(b-a)*(now-tA)/(tB-tA);
    const light=window.SalishSlack?.daylight(station,left,right);
    $('.light-cycle').innerHTML=light?window.SalishSlack.backdrop(light,left,right,5,295,0,73):'';
    $('.sun-key').hidden=!light;
    $('.sun-key').textContent=light?.label||'';
    const path='M'+pts.map(([t,h])=>x(t)+' '+y(h)).join('L');
    $('.curve-stroke').setAttribute('d',path);
    const zero=tide?73:y(0);
    $('.curve-fill').setAttribute('d',path+'V'+zero+'H5Z');
    $('.curve-rule').setAttribute('d','M'+x(now)+' 0V73');
    $('.curve-mark').setAttribute('cx',x(now));$('.curve-mark').setAttribute('cy',y(height));
    body.classList.remove('missing');
    $('.curve-cap span').textContent=tide?'Tide  ·  '+h.tide:'Predicted current';
    $('svg').setAttribute('aria-label',tide?'Tide height in feet relative to MLLW':'Current speed in knots, flood positive and ebb negative');
    if(light) $('svg').setAttribute('aria-label',$('svg').getAttribute('aria-label')+'. '+light.label);
    $('.curve-cap b').textContent=tide?height.toFixed(1)+' ft':Math.abs(height).toFixed(1)+' kt'+(Math.abs(height)<.15?'':height<0?' ebb':' flood');
    $('.curve-foot span:nth-child(2)').textContent=tide?'ft MLLW':'kt · ebb − / flood +';
    $('.curve-foot span').textContent=day.format(left)+' '+clock.format(left);
    $('.curve-foot span:last-child').textContent=day.format(right)+' '+clock.format(right);
    const live=window.SalishTime?.live()!==false;
    input.value=st.offsetHours;input.setAttribute('aria-valuetext',day.format(now)+' '+clock.format(now)+' Pacific');
    $('.curve-forecast').hidden=live;
    $('.curve-forecast').textContent='Prediction · '+day.format(now)+' '+clock.format(now)+' PT. Wind observations stay at their reported time.';
    $('button').setAttribute('aria-pressed',String(live));body.hidden=false;
  }
  let frame=0;function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;paint()})}
  input.oninput=()=>window.SalishTimeScrubber?.setOffset(Number(input.value),{step:.5});
  $('button').onclick=()=>window.SalishTimeScrubber?.reset();
  ['salish:home','salish:activity','salish:time','salish:timechange','salish:predictions','salish:predictions-failed','offline','online','pageshow'].forEach(n=>addEventListener(n,schedule));
  new MutationObserver(schedule).observe(byId('tideChart'),{childList:true});
  wide.addEventListener('change',schedule);
  const lid=document.createElement('aside');
  lid.className='chart-key';lid.setAttribute('aria-label','Depth key in feet');
  lid.innerHTML='<span>Depth · ft</span><div><i>0</i><i>30</i><i>60</i><i>90</i><i>120</i><i>200</i><i>300</i><i>400+</i></div>';
  lid.hidden=true;document.body.append(lid);
  function mapReady(){
    const m=window.SalishMap;if(!m||lid.dataset.attached)return;
    lid.dataset.attached='yes';
    // The scale and source key follow the same moving drawer on small screens.
    const controls=byId('map')?.querySelector('.maplibregl-ctrl-bottom-left');
    if(controls && !controls.querySelector('.chart-sources')){
      const source=document.createElement('a');
      source.className='chart-sources';
      source.href='./book.html#ch-topics';
      source.target='_blank';
      source.rel='noopener noreferrer';
      source.setAttribute('aria-label','Planning only. Not for navigation. Open sources in the reference manual in a new tab.');
      source.textContent='Planning only · Sources ↗';
      controls.prepend(source);
    }
    function sync(){
      const z=m.getZoom();document.body.classList.toggle('overview-scale',z<10.5);
      const active=m.getLayer('depth-bands')&&m.getLayoutProperty('depth-bands','visibility')!=='none';
      // The legend describes the overlay. Avoid decoding every polygon on each idle event.
      lid.hidden=!active||z<8||m.isMoving()||isFreshMode()||Boolean(window.SalishHome?.inland);
    }
    m.on('movestart',()=>{lid.hidden=true});m.on('moveend',sync);m.on('idle',sync);addEventListener('salish:home',sync);addEventListener('salish:activity',sync);
    document.body.classList.toggle('overview-scale',m.getZoom()<10.5);
  }
  addEventListener('salish:ready',mapReady);mapReady();schedule();
})();
