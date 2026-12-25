#!/usr/bin/env python3
"""Build SalishTides Research Library (site/research/) from docs/research/*.md.

Only Markdown files carrying `status: published` in YAML front matter are
rendered into HTML. Hypothesis-only or draft files (such as small-tide-swings.md)
stay unpublished. Standard library only; wired into .github/workflows/pages.yml.
"""
import glob
import html
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "docs", "research")
OUT_DIR = os.path.join(ROOT, "site", "research")

PROV_MAP = {
    "measured": ("prov-measured", "measured"),
    "noaa model": ("prov-model", "NOAA model"),
    "estimate": ("prov-estimate", "estimate"),
    "unverified": ("prov-unverified", "unverified"),
}

STNAV_HTML = """<header class="stnav">
  <a class="stnav-brand" href="../home.html"><img src="../icon.svg" alt="" width="24" height="24"><span>SalishTides</span><span class="pill">Beta</span></a>
  <button class="stnav-menu" id="stnavBtn" type="button" aria-expanded="false" aria-controls="stnavMenu" aria-label="Menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <nav aria-label="Site"><ul class="stnav-list" id="stnavMenu">
    <li><a href="../home.html">Home</a></li><li><a href="../index.html">Live map</a></li><li><a href="../index.html#fish">Field book</a></li>
    <li><a href="../coming-soon.html">Gear</a></li><li><a href="../coming-soon.html">Charters</a></li><li><a href="../index.html#water">My water</a></li>
  </ul></nav>
</header>"""

FOOT_HTML = """  <footer class="site-foot">
    <p>Planning only — not for navigation. Check <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a> before every trip.</p>
    <div class="foot-links">
      <a href="../home.html">Home</a>
      <a href="../index.html">Live map</a>
      <a href="../derbies.html">Derbies</a>
      <a href="./index.html">Research library</a>
      <a href="../guides.html">Local guides &amp; charters</a>
      <a href="../sponsors.html">Sponsors</a>
      <a href="../privacy.html">Privacy</a>
    </div>
  </footer>"""

PROV_KEY_HTML = """<div class="prov-key" aria-label="Data label legend">
      <span class="prov-key-label">Number labels:</span>
      <span><span class="prov prov-measured">measured</span> direct sensor or agency sample</span>
      <span><span class="prov prov-model">NOAA model</span> operational numerical model</span>
      <span><span class="prov prov-estimate">estimate</span> derived or typical range</span>
      <span><span class="prov prov-unverified">unverified</span> angler report or not yet measured</span>
    </div>"""


def parse_front_matter(text):
    """Return (meta_dict, body_str). If no front matter, returns ({}, text)."""
    text = text.lstrip("\ufeff")
    if not text.startswith("---\n") and not text.startswith("---\r\n"):
        return {}, text
    lines = text.splitlines()
    end = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end = i
            break
    if end is None:
        return {}, text
    meta = {}
    for ln in lines[1:end]:
        if ":" not in ln or ln.lstrip().startswith("#"):
            continue
        k, _, v = ln.partition(":")
        k = k.strip().lower()
        v = v.strip()
        if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
            v = v[1:-1]
        meta[k] = v
    body = "\n".join(lines[end + 1 :]).lstrip("\n")
    return meta, body


def slugify(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s or "section"


def render_inline(text):
    """Render inline markdown: code spans, links, bold, italic, provenance badges."""
    tokens = []

    def stash(html_frag):
        idx = len(tokens)
        tokens.append(html_frag)
        return f"\x00T{idx}\x00"

    # 1. Inline code
    text = re.sub(
        r"`([^`]+)`",
        lambda m: stash(f"<code>{html.escape(m.group(1))}</code>"),
        text,
    )
    # 2. Provenance tags: [measured], [NOAA model], [estimate], [unverified]
    def repl_prov(m):
        key = m.group(1).strip().lower()
        if key in PROV_MAP:
            cls, lbl = PROV_MAP[key]
            return stash(f'<span class="prov {cls}" data-prov="{cls}">{lbl}</span>')
        return m.group(0)

    text = re.sub(r"\[(measured|NOAA model|estimate|unverified)\]", repl_prov, text, flags=re.I)

    # 3. Markdown links [label](url)
    def repl_link(m):
        lbl_raw = m.group(1)
        url = m.group(2).strip()
        lbl = render_inline_basic(lbl_raw)
        if url.startswith(("http://", "https://")):
            if not lbl_raw.rstrip().endswith("↗"):
                lbl = f"{lbl} ↗"
            return stash(
                f'<a href="{html.escape(url, quote=True)}" target="_blank" rel="noopener noreferrer">{lbl}</a>'
            )
        return stash(f'<a href="{html.escape(url, quote=True)}">{lbl}</a>')

    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", repl_link, text)

    # 4. Escape remaining HTML & apply bold/italic
    out = render_inline_basic(text)

    # 5. Restore stashed HTML tokens
    for i, frag in enumerate(tokens):
        out = out.replace(f"\x00T{i}\x00", frag)
    return out


def render_inline_basic(text):
    out = html.escape(text)
    out = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", out)
    return out


def is_table_sep(line):
    s = line.strip()
    if "|" not in s:
        return False
    cells = [c.strip() for c in s.strip("|").split("|")]
    return bool(cells) and all(re.match(r"^:?-{2,}:?$", c) for c in cells)


def split_table_row(line):
    s = line.strip().strip("|")
    return [c.strip() for c in s.split("|")]


def render_markdown(md_text):
    """Convert Markdown to (html_str, toc_list[(id, title)])."""
    lines = md_text.splitlines()
    out = []
    toc = []
    used_ids = set()
    i = 0
    n = len(lines)

    def unique_id(title):
        base = slugify(title)
        uid = base
        k = 2
        while uid in used_ids:
            uid = f"{base}-{k}"
            k += 1
        used_ids.add(uid)
        return uid

    while i < n:
        ln = lines[i]
        stripped = ln.strip()

        if not stripped:
            i += 1
            continue

        # Raw HTML figure block (e.g. Blackboard Blueprint SVG diagrams)
        if stripped.startswith("<figure"):
            buf = [ln]
            i += 1
            while i < n and "</figure>" not in buf[-1]:
                buf.append(lines[i])
                i += 1
            out.append("\n".join(buf))
            continue

        # Horizontal rule
        if re.match(r"^[-*_]{3,}\s*$", stripped):
            out.append("<hr>")
            i += 1
            continue

        # Headings
        hm = re.match(r"^(#{1,4})\s+(.*)$", stripped)
        if hm:
            lvl = len(hm.group(1))
            raw_title = hm.group(2).strip()
            if lvl == 1:
                # Skip top H1 if duplicated from front matter title
                i += 1
                continue
            uid = unique_id(raw_title)
            if lvl == 2:
                toc.append((uid, raw_title))
            out.append(f'<h{lvl} id="{uid}">{render_inline(raw_title)}</h{lvl}>')
            i += 1
            continue

        # Blockquote
        if stripped.startswith(">"):
            q_lines = []
            while i < n and lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^>\s?", "", lines[i].strip()))
                i += 1
            paras = [p.strip() for p in "\n".join(q_lines).split("\n\n") if p.strip()]
            inner = "".join(f"<p>{render_inline(' '.join(p.splitlines()))}</p>" for p in paras)
            out.append(f"<blockquote>{inner}</blockquote>")
            continue

        # GFM Table
        if "|" in stripped and i + 1 < n and is_table_sep(lines[i + 1]):
            headers = split_table_row(ln)
            i += 2
            rows = []
            while i < n and lines[i].strip() and "|" in lines[i]:
                rows.append(split_table_row(lines[i]))
                i += 1
            ths = "".join(f"<th>{render_inline(h)}</th>" for h in headers)
            trs = []
            for r in rows:
                tds = "".join(f"<td>{render_inline(c)}</td>" for c in r)
                trs.append(f"<tr>{tds}</tr>")
            out.append(
                f'<div class="tbl-wrap"><table><thead><tr>{ths}</tr></thead>'
                f'<tbody>{"".join(trs)}</tbody></table></div>'
            )
            continue

        # Unordered list
        if re.match(r"^[-*]\s+", stripped):
            items = []
            while i < n and re.match(r"^[-*]\s+", lines[i].strip()):
                item_txt = re.sub(r"^[-*]\s+", "", lines[i].strip())
                i += 1
                while i < n and lines[i].startswith("  ") and lines[i].strip() and not re.match(r"^[-*]\s+", lines[i].strip()):
                    item_txt += " " + lines[i].strip()
                    i += 1
                items.append(f"<li>{render_inline(item_txt)}</li>")
            out.append(f'<ul>{"".join(items)}</ul>')
            continue

        # Ordered list
        if re.match(r"^\d+\.\s+", stripped):
            items = []
            while i < n and re.match(r"^\d+\.\s+", lines[i].strip()):
                item_txt = re.sub(r"^\d+\.\s+", "", lines[i].strip())
                i += 1
                while i < n and lines[i].startswith("  ") and lines[i].strip() and not re.match(r"^\d+\.\s+", lines[i].strip()):
                    item_txt += " " + lines[i].strip()
                    i += 1
                items.append(f"<li>{render_inline(item_txt)}</li>")
            out.append(f'<ol>{"".join(items)}</ol>')
            continue

        # Paragraph
        p_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if (
                not nxt
                or nxt.startswith(("#", ">", "<figure"))
                or re.match(r"^[-*]\s+", nxt)
                or re.match(r"^\d+\.\s+", nxt)
                or re.match(r"^[-*_]{3,}\s*$", nxt)
                or ("|" in nxt and i + 1 < n and is_table_sep(lines[i + 1]))
            ):
                break
            p_lines.append(nxt)
            i += 1
        out.append(f'<p>{render_inline(" ".join(p_lines))}</p>')

    return "\n".join(out), toc


def estimate_read_time(md_text):
    plain = re.sub(r"<[^>]+>", " ", md_text)
    words = len(re.findall(r"\b\w+\b", plain))
    mins = max(1, round(words / 220))
    return f"{mins} min read"


def render_article_page(art):
    toc_items = "".join(
        f'<li><a href="#{html.escape(uid, quote=True)}">{html.escape(re.sub(r"^\\d+\\.\\s+", "", title))}</a></li>'
        for uid, title in art["toc"]
    )
    toc_html = (
        f'<nav class="res-toc" aria-label="In this report">'
        f'<p class="res-toc-title">In this report</p><ol>{toc_items}</ol></nav>'
        if toc_items
        else ""
    )
    tags_html = "".join(f'<span class="res-tag">{html.escape(t)}</span>' for t in art["tags"])
    meta_parts = []
    if art["date"]:
        meta_parts.append(f'<span>Published {html.escape(art["date"])}</span>')
    if art["updated"] and art["updated"] != art["date"]:
        meta_parts.append(f'<span>Updated {html.escape(art["updated"])}</span>')
    meta_parts.append(f'<span>{html.escape(art["read_time"])}</span>')
    if art["author"]:
        meta_parts.append(f'<span>{html.escape(art["author"])}</span>')

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0B0E13">
<title>{html.escape(art["title"])} · Research Library · SalishTides</title>
<meta name="description" content="{html.escape(art["summary"], quote=True)}">
<link rel="icon" href="../icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../directory.css">
<link rel="stylesheet" href="../nav.css">
<link rel="stylesheet" href="./research.css">
<script src="../nav.js" defer></script>
</head>
<body>
{STNAV_HTML}

<main class="res-wrap">
  <a class="res-back" href="./index.html">← Research library</a>
  <header class="res-head">
    <p class="eyebrow">{html.escape(art["topic"])}</p>
    <h1>{html.escape(art["title"])}</h1>
    <p class="res-lede">{html.escape(art["summary"])}</p>
    <div class="res-meta-row">{"".join(meta_parts)}</div>
    <div class="res-actions">
      <button class="print-btn" type="button" onclick="window.print()">Print / Save PDF</button>
      <div class="res-tags">{tags_html}</div>
    </div>
    {PROV_KEY_HTML}
  </header>

  {toc_html}

  <article class="prose">
{art["html"]}
  </article>

{FOOT_HTML}
</main>
</body>
</html>
"""


def render_index_page(articles):
    if articles:
        items = []
        for art in articles:
            tags_html = "".join(f'<span class="res-tag">{html.escape(t)}</span>' for t in art["tags"])
            meta_line = " · ".join(
                p for p in [art["topic"], art["date"], art["read_time"]] if p
            )
            items.append(
                f"""    <li class="res-item">
      <p class="eyebrow">{html.escape(meta_line)}</p>
      <h2 class="res-item-title"><a href="./{html.escape(art['slug'], quote=True)}.html">{html.escape(art["title"])}</a></h2>
      <p class="res-item-sum">{html.escape(art["summary"])}</p>
      <div class="res-tags">{tags_html}</div>
    </li>"""
            )
        list_html = f'<ul class="res-list">\n' + "\n".join(items) + "\n  </ul>"
    else:
        list_html = (
            '<div class="empty"><h3>No published research reports yet</h3>'
            "<p>Published study reports appear here once verified against primary sources.</p></div>"
        )

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0B0E13">
<title>Research library · SalishTides</title>
<meta name="description" content="Verified study material for Puget Sound, Washington lake, and river anglers: primary data, sources, and honest limits.">
<link rel="icon" href="../icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../directory.css">
<link rel="stylesheet" href="../nav.css">
<link rel="stylesheet" href="./research.css">
<script src="../nav.js" defer></script>
</head>
<body>
{STNAV_HTML}

<main class="res-wrap">
  <header class="res-head">
    <p class="eyebrow">Angler study archive</p>
    <h1>Research library</h1>
    <p class="res-lede">Deep-dive reports behind SalishTides features — written for Washington anglers, verified against primary agency data, with every number labeled and every limit stated plainly.</p>
    <div class="res-actions">
      <a class="cta" href="../index.html">Open the live map</a>
    </div>
    {PROV_KEY_HTML}
  </header>

  <section class="sec" aria-labelledby="publishedHeading">
    <div class="sec-head">
      <h2 id="publishedHeading">Published reports</h2>
      <p class="sec-sub">{len(articles)} published {"report" if len(articles) == 1 else "reports"}</p>
    </div>
    {list_html}
  </section>

  <section class="sec" aria-labelledby="standardHeading">
    <div class="notice">
      <p><strong id="standardHeading">Publication standard:</strong> Only reports verified against primary scientific or agency sources carry <code>status: published</code> and appear here. Hypothesis-only working notes remain unpublished in the repository until tested against real Washington data.</p>
    </div>
  </section>

{FOOT_HTML}
</main>
</body>
</html>
"""


def build():
    os.makedirs(OUT_DIR, exist_ok=True)
    articles = []
    for path in sorted(glob.glob(os.path.join(SRC_DIR, "*.md"))):
        with open(path, encoding="utf-8") as fh:
            raw = fh.read()
        meta, body = parse_front_matter(raw)
        if meta.get("status", "").strip().lower() != "published":
            continue
        slug = os.path.splitext(os.path.basename(path))[0]
        body_html, toc = render_markdown(body)
        tags = [t.strip() for t in meta.get("tags", "").split(",") if t.strip()]
        articles.append(
            {
                "slug": slug,
                "title": meta.get("title") or slug.replace("-", " ").title(),
                "summary": meta.get("summary") or meta.get("subtitle") or "",
                "date": meta.get("date", ""),
                "updated": meta.get("updated", ""),
                "author": meta.get("author", "SalishTides Research"),
                "topic": meta.get("topic", "Research report"),
                "tags": tags,
                "read_time": meta.get("read_time") or estimate_read_time(body),
                "html": body_html,
                "toc": toc,
            }
        )

    articles.sort(key=lambda a: (a["date"], a["slug"]), reverse=True)

    # Remove stale generated HTML files
    expected = {"index.html"} | {f"{a['slug']}.html" for a in articles}
    for existing in glob.glob(os.path.join(OUT_DIR, "*.html")):
        if os.path.basename(existing) not in expected:
            os.remove(existing)

    for art in articles:
        out_path = os.path.join(OUT_DIR, f"{art['slug']}.html")
        with open(out_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(render_article_page(art))

    idx_path = os.path.join(OUT_DIR, "index.html")
    with open(idx_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(render_index_page(articles))

    print(f"build_research: built {len(articles)} published article(s) -> site/research/")
    return 0


if __name__ == "__main__":
    sys.exit(build())
