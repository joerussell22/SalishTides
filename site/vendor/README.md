# Vendored Frontend Libraries (Same-Origin, Pinned)

These browser libraries are vendored locally under `site/vendor/` so SalishTides boots same-origin with zero third-party CDN round-trips from `site/index.html`. `site/sw.js` remains shell-only and caches vendored files on first use.

| Library | Version | Files | License | Upstream |
|---|---|---|---|---|
| `maplibre-gl` | `4.7.1` | `maplibre-gl.js`, `maplibre-gl.css` | BSD-3-Clause (`LICENSE-maplibre-gl.txt`) | https://github.com/maplibre/maplibre-gl-js/releases/tag/v4.7.1 |
| `pmtiles` | `3.2.1` | `pmtiles.js` | BSD-3-Clause (`LICENSE-pmtiles.txt`) | https://github.com/protomaps/PMTiles/releases/tag/v3.2.1 |
