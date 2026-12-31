// Predicted current events, an angler's planning convention and local solar times.
// Tide heights do not drive the current clock. All calculations use actual instants.
(function (root) {
  'use strict';
  const MIN = 60000, HALF = 30 * MIN, DAY = 86400000;
  const fmt = (options) => new Intl.DateTimeFormat('en-US', Object.assign({timeZone:'America/Los_Angeles'},options));
  const cal = fmt({year:'numeric',month:'numeric',day:'numeric'});
  const pt = fmt({weekday:'short',hour:'numeric',minute:'2-digit'});
  function fishingWindow(e) {
    if (!e || e.type !== 'slack' || typeof e.time_utc !== 'string' || !/(Z|[+-]\d\d:\d\d)$/i.test(e.time_utc)) return null;
    const iso = /^(\d{4}-\d\d-\d\d)T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.exec(e.time_utc);
    if (!iso) return null;
    const date = Date.parse(iso[1]+'T00:00:00Z');
    if (!Number.isFinite(date) || new Date(date).toISOString().slice(0,10)!==iso[1]) return null;
    const t = Date.parse(e.time_utc);
    return Number.isFinite(t) ? [t-HALF,t+HALF] : null;
  }
  // Supply events from one station only. Preserve each distinct prediction.
  function groups(events) {
    const ordered = [...new Set((events || []).map(fishingWindow).filter(Boolean).map(w=>w[0]+HALF))].sort((a,b)=>a-b);
    return ordered.reduce((out,t)=>{
      const last = out[out.length-1];
      if (last && t-HALF<=last.end) {
        last.end = t+HALF;
        last.turns.push(t);
      } else out.push({start:t-HALF,end:t+HALF,turns:[t]});
      return out;
    },[]);
  }
  // Same NOAA solar approximation used by Today, zenith 90.833 degrees.
  // https://gml.noaa.gov/grad/solcalc/solareqns.PDF
  function solar(base,lat,lon) {
    const y = new Date(base).getUTCFullYear();
    const g = 2*Math.PI*(base-Date.UTC(y,0,1))/(Date.UTC(y+1,0,1)-Date.UTC(y,0,1));
    const eq = 229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
    const dec = 0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
    const r=Math.PI/180, phi=lat*r;
    const ha=Math.acos(Math.cos(90.833*r)/(Math.cos(phi)*Math.cos(dec))-Math.tan(phi)*Math.tan(dec))/r;
    return {rise:base+(720-4*(lon+ha)-eq)*MIN,set:base+(720-4*(lon-ha)-eq)*MIN};
  }
  function pacificDate(ms) {
    const p={};
    cal.formatToParts(ms).forEach(v=>{p[v.type]=v.value;});
    return Date.UTC(+p.year,+p.month-1,+p.day);
  }
  function sun(ms,lat,lon) {return solar(pacificDate(ms),lat,lon);}
  function daylight(st,start,end) {
    if(!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lon) ||
       Math.abs(st.lat)>90 || Math.abs(st.lon)>180 || (st.lat===0 && st.lon===0) ||
       !Number.isFinite(start) || !Number.isFinite(end) || end<=start || end-start>8*DAY ||
       Math.abs(start)>8.63e15 || Math.abs(end)>8.63e15) return null;
    const periods=[], labels=[], stop=pacificDate(end);
    for(let d=pacificDate(start);d<=stop;d+=DAY) {
      const {rise,set}=solar(d,st.lat,st.lon);
      if(!Number.isFinite(rise)||!Number.isFinite(set))return null;
      if(set>start && rise<end) periods.push([rise,set]);
      if(rise>=start && rise<end)labels.push('Sunrise '+pt.format(rise));
      if(set>=start && set<end)labels.push('Sunset '+pt.format(set));
    }
    return {periods,label:labels.length?labels.join(' · ')+' PT':periods.length?'Daylight':'Night',
      contains(ms){return periods.some(([a,b])=>ms>=a && ms<b);}};
  }
  function backdrop(day,start,end,left,right,top,bottom) {
    if(!day || ![start,end,left,right,top,bottom].every(Number.isFinite) || end<=start || right<=left || bottom<=top)return '';
    const x=t=>left+(t-start)/(end-start)*(right-left);
    const rect=(a,b,lit)=>b<=a?'':'<rect class="solar-'+(lit?'day':'night')+'" x="'+x(a).toFixed(2)+'" y="'+top+'" width="'+(x(b)-x(a)).toFixed(2)+'" height="'+(bottom-top)+'" fill="'+(lit?'#edb54b':'#425c9f')+'" fill-opacity="'+(lit?'.18':'.25')+'"/>';
    let out='<g class="solar-bands" aria-hidden="true" pointer-events="none">', cursor=start, lines='';
    for(const [rise,set] of day.periods) {
      const a=Math.max(start,rise),b=Math.min(end,set);
      if(b<=a)continue;
      out+=rect(cursor,a,false)+rect(a,b,true);
      cursor=b;
      for(const t of [rise,set]) if(t>start && t<end) {
        const pos=x(t).toFixed(2);
        lines+='<line class="solar-edge '+(t===rise?'sunrise':'sunset')+'" x1="'+pos+'" x2="'+pos+'" y1="'+top+'" y2="'+bottom+'" stroke="#d69532" stroke-width="1.6" vector-effect="non-scaling-stroke"/>';
      }
    }
    return out+rect(cursor,end,false)+lines+'</g>';
  }
  root.SalishSlack=Object.freeze({fishingWindow,groups,sun,daylight,backdrop});
})(typeof window==='undefined'?globalThis:window);
