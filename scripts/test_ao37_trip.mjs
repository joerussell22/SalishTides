import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("trip choices on the dock and desktop links preserve public context, hash routes and a live clock", () => {
  const code = String.raw`
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect
import os
site=Path("site").resolve()
origin="https://salish.test/SalishTides/"
def respond(route):
    url=route.request.url
    if not url.startswith(origin): return route.abort()
    path=urlsplit(url).path[len("/SalishTides/"):] or "index.html"
    if path=="map": path="map.html"
    # Exercise the real shells, reader, clock, nav and activity selector without map tiles, telemetry or a service worker.
    if path in ("app.js","loader.js","vendor/maplibre-gl.js","fetch.js","soundings.js","depth.js","config.js","analytics.js"):
        return route.fulfill(body="",content_type="application/javascript")
    f=(site/path).resolve()
    if site not in f.parents or not f.is_file(): return route.fulfill(status=404,body="")
    return route.fulfill(path=f)
def go(browser,width):
    ctx=browser.new_context(viewport={"width":width,"height":844},is_mobile=width<640,has_touch=width<640,reduced_motion="reduce",service_workers="block")
    ctx.route("**/*",respond)
    page=ctx.new_page()
    page.set_default_timeout(4000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(origin+"?lat=48.1234&lng=-123.456&pin=PRIVATE&wp=SECRET")
    def destination(name):
        if name == "Home":
            return page.locator(".stnav-brand")
        bar = page.locator(".zdock" if width<640 else ".stnav-list")
        return bar.get_by_role("link",name=name,exact=True)
    def hit(el): (el.tap if width<640 else el.click)()
    def check(link):
        query=parse_qs(urlsplit(link).query)
        assert query["activity"]==["shore"] and query["mode"]==["shore"] and query["month"]==["mar"],link
        assert query["skill"]==["seasoned"] and query["area"]==["kingston"] and query["target"]==["coho"],link
        assert set(query)<={"activity","mode","month","skill","area","target","from_map"},query
        assert all(t not in link for t in ["48.1234","-123.456","PRIVATE","SECRET"]),link
    loc=page.locator
    loc("#planMode").select_option("shore")
    loc("#planTarget").select_option("coho")
    loc("#planMonth").select_option("mar")
    loc("#planArea").select_option("kingston")
    if width<640:
        hit(loc(".plan-adjust summary"))
    hit(loc('[data-skill="seasoned"]'))
    if width<640:
        hit(loc(".plan-adjust summary"))
        expect(loc(".plan-skill")).to_be_hidden()
    expect(loc("#peekName")).to_have_text("Kingston")
    page.evaluate("window.scrollTo(0,0)")
    page.evaluate("document.fonts.ready")
    if os.getenv("TRIP_PROOF"): page.screenshot(path="../home-"+str(width)+".png")
    if width<640:
        for s in ["#planMap",".peek","#planArea","#planMode"]:
            b=loc(s).bounding_box()
            assert b["y"]+b["height"]<=660,(s,b)
    check(destination("Chart").get_attribute("href"))
    assert page.evaluate("SalishHomePlan.planQuery('?lat=48.12&wp=secret&lon=-122.42', {area:'48.12,-122.42'})")==""
    check(page.evaluate("SalishPlan.url('./map?private=SECRET#wp=SECRET/48.1234/-123.456')"))
    check(loc("#planBook").get_attribute("href"))
    assert loc("#planBook").get_attribute("href").endswith("#ch-salt")
    hit(destination("Chart"))
    expect(loc("html")).to_have_attribute("data-st-activity","shore")
    check(page.url)
    assert page.evaluate("SalishTime.live()")
    # A private fragment on the current page must never be inherited by a destination.
    page.evaluate("history.replaceState(history.state,'',location.pathname+location.search+'#wp=SECRET/48.1234/-123.456')")
    check(destination("Book").get_attribute("href"))
    assert "from_map=1" in destination("Book").get_attribute("href")
    hit(destination("Book"))
    expect(loc("#returnChart")).to_be_visible()
    assert urlsplit(page.url).path.endswith("/read.html")
    expect(loc("#ch-salt")).to_be_visible()
    check(page.url)
    check(loc("#returnChart").get_attribute("href"))
    manual=loc(".colophon .reference")
    check(manual.get_attribute("href"))
    assert "from_map=1" in manual.get_attribute("href")
    manual_url=manual.evaluate("a => a.href")
    hit(manual)
    expect(page).to_have_url(manual_url)
    expect(loc("#h-salt")).to_be_visible()
    assert urlsplit(page.url).path.endswith("/book.html"),page.url
    expect(loc(".bk-back")).to_be_visible()
    page.wait_for_load_state("networkidle")
    check(page.url)
    check(loc(".bk-back").get_attribute("href"))
    expect(loc(".bk-title")).to_contain_text("Shore · Coho · Mar · Kingston · Seasoned")
    assert loc('a[href="./map#map=11/47.63/-122.26"]').count()>0
    assert loc('a[href$="#rigs"]').count()>0
    check(destination("Home").get_attribute("href"))
    hit(destination("Home"))
    expect(loc("#planMonth")).to_have_value("mar")
    page.wait_for_load_state("networkidle")
    expect(loc("#planArea")).to_have_value("kingston")
    expect(loc('[data-skill="seasoned"]')).to_have_attribute("aria-pressed","true")
    hit(destination("Chart"))
    expect(loc("html")).to_have_attribute("data-st-activity","shore")
    page.evaluate("SalishModes.setActivity('boat')")
    assert parse_qs(urlsplit(destination("Book").get_attribute("href")).query)["mode"]==["boat"]
    page.go_back()
    expect(loc("html")).to_have_attribute("data-st-activity","shore")
    check(destination("Book").get_attribute("href"))
    assert not errors, errors
    page.wait_for_load_state("networkidle")
    print("TRIP",width,"PASS",flush=True)
    ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    for width in (390,1440,320): go(browser,width)
    browser.close()
`;
  const output=execFileSync(process.platform==="win32"?"python":"python3",["-B","-c",code],{cwd:fileURLToPath(new URL("../",import.meta.url)),encoding:"utf8",timeout:90000});
  console.log(output);
});
