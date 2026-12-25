// Single site-wide public configuration spot for SalishTides.
// Leave cloudflareBeaconToken empty until created in Cloudflare Web Analytics;
// site/analytics.js fails closed and loads no beacon while this is empty.
window.SALISH_CONFIG = {
  cloudflareBeaconToken: ""
};
