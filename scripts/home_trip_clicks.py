"""Click Home on the checked-out site in disposable browser contexts. No external traffic."""
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

SITE = Path(__file__).resolve().parents[1] / "site"
URL = "https://salish.test/SalishTides/"


def serve(route):
    url = route.request.url
    if not url.startswith(URL):
        return route.abort()
    rel = urlsplit(url).path[len("/SalishTides/"):] or "index.html"
    if rel == "map":
        return route.fulfill(content_type="text/html", body="<title>Map route probe</title>")
    path = (SITE / rel).resolve()
    if not path.is_relative_to(SITE) or not path.is_file():
        return route.fulfill(status=404, body="")
    return route.fulfill(path=path)


def check(browser, width, theme):
    ctx = browser.new_context(viewport={"width": width, "height": 870}, has_touch=width < 640,
                              service_workers="block", reduced_motion="reduce")
    ctx.route("**/*", serve)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(4000)
    page.goto(URL)
    loc = page.locator
    def hit(selector):
        el = loc(selector)
        if width < 640:
            el.tap()
        else:
            el.click()

    initial = urlsplit(loc("#planBook").get_attribute("href"))
    assert initial.path == "./read.html" and initial.fragment == "ch-salt"
    assert not initial.query, initial  # Home's preview must not override saved Home Water via Book.
    for element in loc('.qa-chip[href^="./read.html"], .qa-chip[href^="./map"]').all():
        assert not urlsplit(element.get_attribute("href")).query
    if width <= 640:
        expect(loc(".plan-skill")).to_be_hidden()
        hit(".plan-adjust summary")
        expect(loc(".plan-skill")).to_be_visible()
    if page.get_by_role("button", name=theme + " theme").is_visible():
        page.get_by_role("button", name=theme + " theme").click()
    else:
        page.get_by_role("button", name="Menu", exact=True).click()
        page.get_by_role("button", name=theme + " theme").click()
        page.keyboard.press("Escape")
    expect(loc("html")).to_have_attribute("data-theme", theme.lower())
    hit("#showPlan")
    expect(loc("#tripTitle")).to_contain_text("Coho in")
    hit("#showPlan")
    expect(loc("#tripResult")).to_be_hidden()
    loc("#planTarget").select_option("chinook")
    loc("#planMonth").select_option("aug")
    expect(loc("#tripTitle")).to_have_text("Chinook in August · Edmonds")
    expect(loc("#tripTiming")).to_contain_text("Summer kings")
    expect(loc("#tripTiming")).to_contain_text("Marine Area 9")
    loc("#planMonth").select_option("may")
    expect(loc("#tripTiming")).to_contain_text("Try June")
    loc("#planTarget").select_option("coho")
    loc("#planMonth").select_option("sep")
    expect(loc("#tripTiming")).to_contain_text("Ocean coho (typical peak)")
    loc("#planMonth").select_option("dec")
    expect(loc("#tripTiming")).to_contain_text("No run listed")
    loc("#planArea").select_option("alki")
    expect(loc("#tripTiming")).to_contain_text("Resident coho")
    for mode in ["pier", "boat", "clam-beach", "shore"]:
        loc("#planMode").select_option(mode)
        for skill in ["seasoned", "pro", "first-day", "weekend"]:
            hit('[data-skill="' + skill + '"]')
            expect(loc('[data-skill="' + skill + '"]')).to_have_attribute("aria-pressed", "true")
    for target, match in [("salmon", "Marine Area 10"), ("shellfish", "beach"), ("crab", "crab area"),
                          ("walleye", "Banks Lake"), ("lake-trout", "Lake Chelan"), ("steelhead", "steelhead")]:
        loc("#planTarget").select_option(target)
        expect(loc("#tripTiming")).to_contain_text(match)
        assert loc("#tripHealth").is_visible() == (target == "shellfish")
    for month in loc("#planMonth option").all_text_contents():
        loc("#planMonth").select_option(label=month)
        expect(loc("#tripTitle")).to_contain_text("Steelhead in " + month)
    loc("#planMode").select_option("pier")
    hit('[data-skill="pro"]')
    loc("#planMonth").select_option("mar")
    expect(loc("#tripTiming")).to_contain_text("freshwater")
    trip = "mode=pier&target=steelhead&month=mar&area=alki&skill=pro&activity=shore"
    expect(loc("#planBook")).to_have_attribute("href", "./read.html?" + trip + "#ch-rivers")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    for link in loc('a[href*="map"]').all():
        params = urlsplit(link.get_attribute("href")).query
        assert parse_qs(params) == parse_qs(trip), params
    hit("#planBook")
    expect(page).to_have_url(URL + "read.html?" + trip + "#ch-rivers")
    expect(loc("#ch-rivers")).to_be_visible()
    page.go_back()
    expect(loc('[data-skill="pro"]')).to_have_attribute("aria-pressed", "true")
    page.go_forward()
    expect(page).to_have_url(URL + "read.html?" + trip + "#ch-rivers")
    page.go_back()
    page.reload()  # Exercise a fresh Home document, even if Back used the in-memory page.
    for field, value in [("Mode", "pier"), ("Target", "steelhead"), ("Month", "mar"), ("Area", "alki")]:
        expect(loc("#plan" + field)).to_have_value(value)
    expect(loc('.plan-skill [aria-pressed="true"]')).to_have_attribute("data-skill", "pro")
    expect(loc("#tripNote")).to_contain_text("Regional timing only")
    expect(loc("#tripTitle")).to_have_text("Steelhead in March · Alki")
    expect(loc("#planBook")).to_have_attribute("href", "./read.html?" + trip + "#ch-rivers")
    hit("#planMap")
    expect(page).to_have_url(URL + "map?" + trip)
    # Fish-first after a freshwater plan must replace the Sound preview and
    # generate explicit saltwater links, with no claim that a season is open.
    page.go_back()
    loc("#planWater").select_option("fresh")
    loc("#planTarget").select_option("halibut")
    expect(loc("#planArea")).to_have_value("neah-bay")
    expect(loc("#planWater")).to_have_value("salt")
    expect(loc("#planMode")).to_have_value("boat")
    expect(loc("#coastPorts")).to_be_visible()
    expect(loc(".pulse")).to_be_hidden()
    expect(loc("#peekSvg")).to_be_hidden()
    neah_scope = "Access point for Marine Area 4 · North Coast. Check your exact fishing ground, subarea and current WDFW rules."
    expect(loc("#tripTiming")).to_have_text(neah_scope)
    expect(loc('#coastPorts a[data-port="neah-bay"] span')).to_have_text(neah_scope)
    expect(loc("#coastPlan a")).to_have_attribute("href", "https://wdfw.wa.gov/fishing/regulations/halibut")
    expect(loc("#tripRules")).to_have_attribute("href", "https://wdfw.wa.gov/fishing/regulations/halibut/north-coast")
    expect(loc("#tripNote")).to_contain_text("emergency rules")
    loc("#planDate").fill("2027-05-22")
    expect(loc("#planMonth")).to_have_value("may")
    for port in ["neah-bay", "westport"]:
        link = loc(f'#coastPorts a[data-port="{port}"]')
        expect(link).to_be_visible()
        params = parse_qs(urlsplit(link.get_attribute("href")).query)
        assert params == dict(mode=["boat"],target=["halibut"],month=["may"],area=[port],skill=["pro"],
                              water=["salt"],access=["boat"],activity=["boat"],date=["2027-05-22"]), params
    search = urlsplit(loc("#coastSearch").get_attribute("href"))
    assert search.fragment == "search" and parse_qs(search.query) == {k:v for k,v in params.items() if k != "area"}
    loc("#planArea").select_option("westport")
    expect(loc("#tripTiming")).to_contain_text("Marine Area 2")
    expect(loc("#tripRules")).to_have_attribute("href", "https://wdfw.wa.gov/fishing/regulations/halibut/south-coast")
    assert loc("#tripMap").get_attribute("href") == loc('#coastPorts a[data-port="westport"]').get_attribute("href")
    assert loc("#planBook").get_attribute("href").endswith("#ch-coast")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expected_url = URL + loc("#tripMap").get_attribute("href")[2:]
    hit("#tripMap")
    expect(page).to_have_url(expected_url, timeout=4000)
    assert parse_qs(urlsplit(page.url).query) == params
    page.go_back()
    expect(loc("#planDate")).to_have_value("2027-05-22")
    expect(loc("#planArea")).to_have_value("westport")
    loc("#planDate").fill("")
    assert "date=" not in loc("#tripMap").get_attribute("href")
    loc("#planDate").fill("2027-05-22")
    loc("#planMonth").select_option("jun")
    expect(loc("#planDate")).to_have_value("")
    assert "date=" not in loc("#tripMap").get_attribute("href")
    loc("#planTarget").select_option("coho")
    expect(loc("#coastPorts")).to_be_hidden()
    expect(loc("#planWater")).to_be_enabled()
    expect(loc("#planMode")).to_be_enabled()
    expect(loc("#peekSvg")).to_be_visible()
    assert not errors, errors
    print(f"HOME PASS {width}px {theme} | 9 targets, 12 months, 4 modes × 4 skills, Book and both coastal routes")
    ctx.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width, theme in [(390, "Light"), (1440, "Dark"), (390, "Dark"), (1440, "Light")]:
        check(browser, width, theme)
    browser.close()
