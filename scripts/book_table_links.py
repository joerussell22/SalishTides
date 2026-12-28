"""Field Book navigation journeys. Run with node --test scripts/test_book_table_links.mjs."""
import json
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

SITE = Path(__file__).resolve().parents[1] / "site"


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def reader(browser, url, width, errors):
    phone = width == 390
    ctx = browser.new_context(viewport={"width": width, "height": 844 if phone else 900},
                              has_touch=phone, is_mobile=phone, service_workers="block",
                              reduced_motion="reduce")
    origin = url.split("/book.html")[0] + "/"
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
    ctx.route_web_socket("**/*", lambda ws: ws.close())
    try:
        p = ctx.new_page()
        p.set_default_timeout(4000)
        p.on("pageerror", lambda exc: errors.append(str(exc)))
        p.goto(url)
        p.evaluate("document.fonts.ready.then(() => true)")
        yield p
    finally:
        ctx.close()


VIEW = """() => ({
  href: location.href, y: scrollY, count: history.length, other: history.state?.other,
  tables: [...document.querySelectorAll('details.bk-ref[open]')].map(d => d.id)
})"""


def restore(p, prior):
    # Browser restoration and the app's hashchange handler can finish in different frames.
    p.wait_for_function("""s => location.href === s.href && Math.abs(scrollY - s.y) <= 1 &&
        [...document.querySelectorAll('details.bk-ref[open]')].map(d => d.id).join() === s.tables.join()
        """, arg=prior)
    p.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))")
    now = p.evaluate(VIEW)
    assert all(now[k] == prior[k] for k in ("href", "tables", "other")), (prior, now)
    assert abs(now["y"] - prior["y"]) <= 1, (prior, now)


def open_table(p, table, width):
    summary = p.locator(f"#{table} > summary")
    summary.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
    # Sample at activation. Plate loading and the browser's own scroll-to-target
    # can move the page between preparing a tap and reaching the summary.
    summary.evaluate("""el => el.addEventListener('click', () => {
        window.beforeTap = (""" + VIEW + """)();
    }, {once:true, capture:true})""")
    if width == 1440:
        summary.focus()
        summary.press("Enter")
    else:
        summary.tap()
    prior = p.evaluate("window.beforeTap")
    expect(p).to_have_url(prior["href"].split("#")[0] + "#" + table, timeout=1500)
    now = p.evaluate(VIEW)
    assert now["tables"] == sorted(prior["tables"] + [table]), now
    assert now["count"] == prior["count"] + 1, (prior, now)
    assert abs(now["y"] - prior["y"]) <= 1 and now.get("other") == {"id": 42}, (prior, now)
    return prior, now


def journey(browser, p, width, table, errors, chain=False):
    p.evaluate("history.replaceState({...history.state, other: {id:42}}, '')")
    if chain:
        open_table(p, "sec-1-2", width)
    before, opened = open_table(p, table, width)
    # A different reader has no original history or storage, only the address.
    with reader(browser, opened["href"], width, errors) as fresh:
        assert fresh.evaluate(VIEW)["tables"] == [table], fresh.evaluate(VIEW)
        fresh.wait_for_function("""id => {
          const top = document.getElementById(id).getBoundingClientRect().top;
          const header = Math.max(0, ...[...document.querySelectorAll('.stnav,.bk-toc')]
            .filter(el => /fixed|sticky/.test(getComputedStyle(el).position))
            .map(el => el.getBoundingClientRect().bottom));
          return top >= header && top < innerHeight / 2;
        }""", arg=table)
    p.go_back()
    restore(p, before)
    p.go_forward()
    restore(p, opened)
    if width == 1440:
        p.locator(f"#{table} > summary").press("Space")
        p.wait_for_function("id => !document.getElementById(id).open && location.hash !== '#' + id", arg=table)
        assert "?from_map=1" in p.url


def search(p):
    origin = p.url
    term = p.locator("#fbTerm")
    term.fill("release")
    found = p.locator("#fbMatches a")
    links = found.evaluate_all("items => items.map(a => a.hash)")
    p.locator('#fbMatches a[href="#sec-3-2"]').tap()
    expect(p.locator("#sec-3-2")).to_have_js_property("open", True)
    p.go_back()
    expect(p).to_have_url(origin)
    expect(term).to_have_value("release", timeout=1500)
    expect(found.first).to_be_visible()
    assert found.evaluate_all("items => items.map(a => a.hash)") == links
    # Choosing Contents explicitly should still show all chapters.
    p.go_forward()
    p.locator('#ch-rivers .fb-turn a[href="#contents"]').tap()
    expect(term).to_have_value("")
    expect(p.locator(".fb-list")).to_be_visible()


def printing(p):
    before = p.evaluate(VIEW)
    assert before["tables"] == ["sec-1-2"]
    p.evaluate("""() => {
      window.printTrace = [];
      for (const type of ['beforeprint','afterprint']) addEventListener(type, () =>
        printTrace.push([type, location.href, history.length, document.querySelectorAll('.bk-ref[open]').length]));
    }""")
    p.pdf(format="A4")
    trace = p.evaluate("window.printTrace")
    assert trace == [[event, before["href"], before["count"], n]
                     for event, n in (("beforeprint", 6), ("afterprint", 1))], trace
    assert p.evaluate(VIEW)["tables"] == before["tables"]


def run(browser, url):
    cases = []

    def case(name, suffix, width, check):
        errors = []
        try:
            with reader(browser, url + suffix, width, errors) as page:
                check(page, errors)
        except Exception as exc:
            errors.append(f"{type(exc).__name__} {exc}"[:900])
        cases.append({"name": name, "error": " ".join(errors)})

    routes = ["#sec-1-0", "", "?from_map=1#sec-3-0", "?from_map=1", "#sec-5-0", "#sec-6-0"]
    for i, route in enumerate(routes, 1):
        case(f"390px table {i} / tap, reopen, Back, Forward", route, 390,
             lambda p, e, i=i: journey(browser, p, 390, f"sec-{i}-2", e))
    case("1440px / Enter, reopen, Back, Forward, Space", "?from_map=1#sec-4-0", 1440,
         lambda p, e: journey(browser, p, 1440, "sec-4-2", e))
    case("two chapters / preserve first table and reading position", "?from_map=1#sec-1-0", 390,
         lambda p, e: journey(browser, p, 390, "sec-3-2", e, chain=True))
    case("search / release and Back", "", 390, lambda p, e: search(p))
    case("search / Back to saved results vs new Contents", "#contents", 390, lambda p, e: search(p))
    case("print / restore one open table, URL and history", "#sec-1-2", 390, lambda p, e: printing(p))
    return cases


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=str(SITE))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch()
                print(json.dumps(run(browser, f"http://127.0.0.1:{server.server_port}/book.html")))
                browser.close()
        finally:
            server.shutdown()
