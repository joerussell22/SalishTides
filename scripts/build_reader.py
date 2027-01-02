"""Assemble the illustrated Field Book from the in-repository readings."""
from html import escape
from html.parser import HTMLParser
from itertools import groupby
from pathlib import Path
import re
from urllib.parse import urlsplit

from reader_src.build_lessons import lessons
from reader_src.chapters import chapters
from reader_src.naturalist import naturalist

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"

# Asset, description, short print caption. These paintings illustrate a technique
# or habitat, not a georeferenced view of a particular spot.
ART = {
    "ch-salt": ("pier", "An angler at dawn on a timber pier above mussel-covered pilings", "Puget Sound · Watching the pilings"),
    "ch-coast": ("offshore", "A boat above a submerged downrigger ball", "Off the coast · A view below the boat"),
    "ch-rivers": ("seam", "A fish holding in the shelter of a boulder", "River water · The quiet side of a seam"),
    "ch-lakes": ("lake", "A cutaway of a forest lake, from the shallows to deep water", "The summer lake · Looking below the surface"),
    "ch-species": ("salmon", "A silver salmon swimming through kelp", "Pacific salmon · Sea colors"),
    "coho-chinook": ("spoon", "A hammered metal spoon reflecting light beneath the water", "The flash of a spoon"),
    "green-river": ("net", "A wooden landing net in the shallows", "On the river · At the water’s edge"),
    "lake-fish": ("tackle", "A tackle box with floats and colorful spoons", "Lake fishing · In the tackle box"),
    "banks-lake": ("charter", "A fishing boat traveling past wooded cliffs", "An early start · Fishing by boat"),
}
ALIAS = {"casting-jig-beach": "ch-rigs", "slip-bobber-river": "ch-freshwater-rigs", "improved-clinch": "ch-knots"}


class ContentCheck(HTMLParser):
    """Accept only the small narrative vocabulary used by the source modules."""
    allowed = {"p", "strong", "h3", "a", "sup", "ul", "ol", "li", "figure", "figcaption", "img"}
    attrs = {"class", "src", "alt", "height", "width", "loading", "decoding", "target", "rel", "href", "value"}

    def handle_starttag(self, tag, attrs):
        if tag not in self.allowed or set(dict(attrs)) - self.attrs:
            raise ValueError(f"Unexpected content tag {tag} or attributes")
        if tag == "a":
            url = urlsplit(dict(attrs).get("href", ""))
            if url.scheme != "https" or not url.hostname:
                raise ValueError(f"Invalid source URL {url}")
        if tag == "img":
            src = dict(attrs).get("src", "")
            if not re.fullmatch(r"\./rigs/print/[a-z0-9-]+\.svg", src) or not (SITE / src).is_file():
                raise ValueError(f"Missing diagram {src}")


def opening(row, number):
    return (f'<p class="kicker">Chapter {number:02} <span></span> {escape(row["part"])}</p>'
            f'<h1 tabindex="-1">{escape(row["title"])}</h1><p class="deck">{escape(row["deck"])}</p>')


def story(row, number):
    art, alt, caption = ART[row["id"]]
    src = f"./assets/field/{art}.webp"
    if not (SITE / src).is_file():
        raise FileNotFoundError(src)
    priority = 'fetchpriority="high"' if number == 1 else 'loading="lazy"'
    blocks = re.split(r"(?=<h3>)", row["body"])
    lead, second, third = blocks
    if len(lead.split()) < 115:
        before, second = second.split("</p>", 1)
        lead += before + "</p>"
    return f"""
  <div class="spread opening">
    <div class="leaf frontispiece">
      {opening(row, number)}
      <figure class="painting"><img src="{src}" width="832" height="466" alt="{escape(alt)}" {priority} decoding="async"><figcaption>{escape(caption)}</figcaption></figure>
    </div>
    <div class="leaf prose first">{lead}</div>
  </div>
  <div class="spread continuation">
    <div class="leaf prose">{second}</div>
    <div class="leaf prose">{third}</div>
  </div>"""


def workshop(row, number):
    lead, body = row["body"].split("<h3>", 1)
    parts, body = body.split("<h3>", 1)
    heading, body = body.split("</h3>", 1)
    instructions, notes = body.split("</ol>", 1)
    steps = re.findall(r"<li>(.*?)</li>", instructions, re.S)
    if not steps:
        raise ValueError(f"No steps in {row['id']}")
    tips, sources = notes.split("<h3>Sources</h3>")
    if not tips.strip():
        tips = '<h3>Before you start</h3><p>Read through the sequence once, then lay out the parts in order.</p>'
    if "<figure" not in lead:
        # A descriptive illustration in place of an outdated technical diagram.
        lead += '<figure class="painting"><img src="./assets/field/tackle.webp" width="832" height="466" loading="lazy" alt="An open tackle box"></figure>'
    items = "\n".join(f'<li><span class="step-no">Step {i}</span>{item}</li>' for i, item in enumerate(steps, 1))
    return f"""
  <div class="spread opening lesson">
    <div class="leaf frontispiece">{opening(row, number)}{lead}</div>
    <div class="leaf supplies"><h3>{parts}</div>
  </div>
  <section class="method"><h3>{heading}</h3>
    <ol class="lesson-steps">{items}</ol>
  </section>
  <div class="spread closing">
    <div class="leaf tips">{tips}</div>
    <div class="leaf credits"><h3>Sources</h3>{sources}</div>
  </div>"""


def chapter(row, number):
    validator = ContentCheck()
    validator.feed(row["body"])
    validator.close()
    key = row["id"]
    if not re.fullmatch("[a-z][a-z0-9-]*", key):
        raise ValueError(f"Invalid chapter id {key}")
    alias = f'<span class="alias" id="{ALIAS[key]}"></span>' if key in ALIAS else ""
    render = story if key in ART else workshop
    return (f'<article id="{key}" data-part="{escape(row["part"])}" aria-label="{escape(row["title"])}">'
            + alias + render(row, number) + "\n</article>")


def contents(rows):
    html = []
    for part, group in groupby(enumerate(rows, 1), key=lambda pair: pair[1]["part"]):
        html.append(f'<section class="part"><h3>{escape(part)}</h3>')
        for number, row in group:
            html.append(f'<a href="#{row["id"]}"><span>{number:02}</span>{escape(row["title"])}</a>')
        html.append("</section>")
    return "\n".join(html)


def build():
    rows = chapters() + naturalist() + lessons()
    if len(set(row["id"] for row in rows)) != len(rows) or len(set(row["title"] for row in rows)) != len(rows):
        raise ValueError("Chapter ids and titles must be unique")
    reference = (SITE / "book.html").read_text(encoding="utf-8")
    csp = re.search(r'<meta http-equiv="Content-Security-Policy"[^>]+>', reference)[0]
    masthead = re.search(r'<header class="stnav">.*?</header>', reference, re.S)[0]
    masthead = masthead.replace('href="./book.html" aria-current', 'href="./read.html" aria-current')
    pages = "\n".join(chapter(row, i) for i, row in enumerate(rows, 1))
    markup = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
{csp}
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#12362F">
<title>Salish Tides · The Field Book</title>
<meta name="description" content="An illustrated Washington fishing book. Read the water, recognize Pacific salmon and learn rigs and knots one step at a time.">
<link rel="icon" href="./icon.svg" type="image/svg+xml">
<script src="./frame-bust.js"></script>
<script src="./theme.js"></script>
<link rel="preload" href="./fonts/fraunces-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="./fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="./tokens.css">
<link rel="stylesheet" href="./nav.css">
<link rel="stylesheet" href="./reader.css">
<script src="./trip-pair.js" defer></script>
<script src="./nav.js" defer></script>
<script src="./reader.js" defer></script>
</head>
<body>
{masthead}
<main id="reader">
  <nav class="reader-bar" aria-label="Book controls">
    <div class="tools">
      <a class="bk-back" id="returnChart" hidden href="./map" aria-label="Back to Chart"><span aria-hidden="true">←</span> Chart</a>
      <a class="contents-button" id="searchBtn" href="#contents" aria-label="Contents and search" aria-controls="contents">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/></svg>Contents
      </a>
      <button type="button" id="find" class="enhance" aria-label="Search the book" title="Search the book">
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
      </button>
    </div>
    <span class="book-name">The Field Book</span>
    <div class="tools enhance">
      <button type="button" id="smaller" aria-label="Decrease text size" title="Smaller text">A−</button>
      <button type="button" id="larger" aria-label="Increase text size" title="Larger text">A+</button>
      <button type="button" id="save" aria-pressed="false" aria-label="Bookmark chapter" title="Bookmark chapter">
        <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M5 3h14v18l-7-5-7 5Z"/></svg>
      </button>
      <a id="prev" href="#ch-salt" aria-label="Previous chapter">‹</a>
      <span id="counter" aria-live="polite">1 / {len(rows)}</span>
      <a id="next" href="#ch-coast" aria-label="Next chapter">›</a>
    </div>
    <div class="meter" aria-hidden="true"></div>
  </nav>
  <a id="resume" hidden href="#ch-salt"></a>
  <div class="volume">
{pages}
  </div>
  <nav class="turn enhance" aria-label="Turn the page">
    <a id="before" href="#ch-salt"><small>← Previous chapter</small><span></span></a>
    <a id="after" href="#ch-coast"><small>Next chapter →</small><span></span></a>
  </nav>
  <section id="contents" aria-labelledby="contentsTitle">
    <div class="index-top">
      <h2 id="contentsTitle">Contents</h2>
      <button type="button" class="dismiss enhance" aria-label="Close contents">×</button>
      <input id="query" class="enhance" type="search" placeholder="Search chapters, fish, rigs and knots" aria-label="Search the Field Book" autocomplete="off" maxlength="100">
      <span id="count" class="enhance" role="status"></span>
    </div>
    <div class="bookmarks" hidden><h3>Bookmarks</h3><div></div></div>
    {contents(rows)}
    <a class="reference" href="./book.html">Open the reference manual →</a>
  </section>
  <footer class="colophon"><span>Salish Tides · Washington waters</span>
    <a class="reference" href="./book.html">Reference manual and sources</a>
    <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">Check WDFW fishing rules ↗</a>
    <span>Planning only · Not for navigation</span>
  </footer>
  <div id="notice" role="status"></div>
</main>
<dialog id="drawer" aria-labelledby="contentsTitle"></dialog>
<dialog id="zoom" aria-label="Enlarged illustration">
  <button type="button" class="dismiss" aria-label="Close illustration">×</button>
  <figure><img alt=""><figcaption></figcaption></figure>
</dialog>
</body>
</html>
"""
    output = SITE / "read.html"
    output.write_text(markup, encoding="utf-8", newline="\n")
    print(f"{output.name} · {len(rows)} chapters · {pages.count('./rigs/print/')} diagrams")


if __name__ == "__main__":
    build()
