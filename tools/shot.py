import sys, time
from playwright.sync_api import sync_playwright
base = sys.argv[1]; prefix = sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width":390,"height":844}, device_scale_factor=2, is_mobile=True, has_touch=True,
        user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
    pg = ctx.new_page()
    errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append("console:"+m.text) if m.type=="error" else None)
    pg.goto(base, wait_until="domcontentloaded")
    pg.wait_for_selector(".slide[data-key]", timeout=60000)
    time.sleep(9)
    info = pg.evaluate("""() => ({tab: document.querySelector('.tabs [aria-selected=true]').textContent, slides: document.querySelectorAll('.slide[data-key]').length, keys:[...document.querySelectorAll('.slide[data-key]')].slice(0,12).map(s=>s.dataset.key), playing: document.querySelectorAll('.slide.is-playing').length, iframes: document.querySelectorAll('iframe').length})""")
    print(info)
    try: pg.click("#install-dismiss", timeout=1500)
    except Exception: pass
    time.sleep(1)
    pg.screenshot(path=f"{prefix}_foryou_390x844.png")
    # scroll forever test
    for i in range(14):
        pg.evaluate("document.getElementById('feed').scrollBy(0, document.getElementById('feed').clientHeight)")
        time.sleep(0.5)
    print("after scroll", pg.evaluate("document.querySelectorAll('.slide[data-key]').length"))
    pg.evaluate("document.getElementById('feed').scrollTo(0,0)")
    pg.click("#search")
    time.sleep(0.5)
    pg.fill(".search-form input", "lamborghini")
    pg.press(".search-form input", "Enter")
    pg.wait_for_selector(".vrow", timeout=30000)
    time.sleep(4)
    print("rows", pg.evaluate("document.querySelectorAll('.sheet .vrow').length"), pg.evaluate("[...document.querySelectorAll('.sheet .vrow strong')].slice(0,6).map(e=>e.textContent)"))
    pg.screenshot(path=f"{prefix}_search_390x844.png")
    # play first result
    pg.click(".sheet .vrow:not(.arow)")
    time.sleep(8)
    print("after open", pg.evaluate("({n:document.querySelectorAll('.slide[data-key]').length, playing:document.querySelectorAll('.slide.is-playing').length, scope:document.getElementById('scope-label').textContent})"))
    print("errors", errs[:8])
    b.close()
