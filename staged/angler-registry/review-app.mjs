// Composition for an isolated review host. NOT a public Worker entry point.
// The caller supplies an access check, the registry and a private asset reader.
// No static reader can obtain a path or query supplied by a user.
const assets=new Map([
  ['/my-water',['member.html','text/html']],
  ['/member.html',['member.html','text/html']],
  ['/member.mjs',['member.mjs','text/javascript']],
  ['/member.css',['member.css','text/css']],
  ['/examples.html',['examples.html','text/html']],
  ['/examples.css',['examples.css','text/css']]
]);

export function communityLink(source) {
  const anchor='<a class="panel-link" href="./charters.html">Local guides &amp; charters</a>';
  const link='<a class="panel-link" href="./my-water#introductions" rel="noreferrer">Fish with someone</a>';
  if (source.includes(link)) return source;
  if (source.split(anchor).length!==2) throw new Error('Review the map entry before integration');
  // A fixed relative href transfers no selected coordinate, query, or referral.
  return source.replace(anchor,link+'\n      '+anchor);
}

export function createReviewApp({origin,reviewAccess,registry,readAsset}={}) {
  const closed=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return async request=>{
    try {
      const url=new URL(request.url);
      if (url.protocol!=='https:' || url.origin!==origin || url.search ||
          typeof reviewAccess!=='function' || await reviewAccess(request)!==true) return closed();
      if (url.pathname==='/api/angler') return registry.handle(request);
      if (request.method!=='GET' || !assets.has(url.pathname)) return closed();
      const [name,mime]=assets.get(url.pathname);
      const payload=await readAsset(name);
      if (typeof payload!=='string') return closed();
      return new Response(payload,{headers:{
        'Content-Type':mime+'; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
        'Cache-Control':'private, no-store',
        'Referrer-Policy':'no-referrer',
        'X-Frame-Options':'DENY',
        'X-Content-Type-Options':'nosniff',
        'Cross-Origin-Resource-Policy':'same-origin'
      }});
    } catch { return closed(); }
  };
}
