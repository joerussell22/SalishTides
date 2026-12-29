// Single site-wide public configuration spot for Salish Tides.
// Keep basePath relative ("./") so the site works on GitHub Pages or any custom domain unchanged.
// siteUrl is optional and configurable only (no guessed domain, CNAME, or DNS assumptions;
// leave empty to use the active origin/path at runtime).
// Leave cloudflareBeaconToken empty until created in Cloudflare Web Analytics;
// site/analytics.js fails closed and loads no beacon while this is empty.
window.SALISH_CONFIG = {
  basePath: "./",
  siteUrl: "",
  cloudflareBeaconToken: ""
};
