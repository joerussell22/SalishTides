// A thin redirect page names its target in data-to and goes there at once, hash and query in hand.
// The Home page (/) loads this without data-to: it hops only for a map link from before the route split
// (#fish, #water, ...), which now lives on the live map at /map.
var to = document.currentScript.getAttribute("data-to");
if (to || /^#(?:(?:fish|water|search|rigs|layers|gps|tides|currents|stations|book|conditions|runs|places|stocking|derbies)(?:$|[=/?-])|(?:map|wp)=)/.test(location.hash)) location.replace((to || "./map") + location.search + location.hash);
