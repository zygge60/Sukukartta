"""Sukukartan selaintesti 3: sukuhaarat (vanhempien ja isovanhempien mukaan), haararajaus ja juuren vaihto."""
import os
import sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KUVAT", "/tmp/sk_kuvat")
TAUSTA = os.environ.get("TAUSTA")          # valinnainen taustakuva kartalle (testiympäristössä ei ole karttatiiliä)
files = sys.argv[1:]
errors = []
with sync_playwright() as p:
    exe = "/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1680, "height": 860})
    pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    pg.goto("file://" + os.path.join(ROOT, "sukukartta.html"))
    if TAUSTA:
        pg.add_style_tag(content=f"#map{{background:url(file://{TAUSTA}) -670px -53px no-repeat !important}}")
    pg.set_input_files("#fileIn", files)
    pg.wait_for_function("SUKUKARTTA.S.tapahtumat.length > 0 && document.querySelector('#busy').hidden")
    pg.click(".vtabs button[data-v=suodata]")
    pg.check("#fJako input[value='1']"); pg.wait_for_timeout(400)
    print("juuri:", pg.eval_on_selector_all("#fJuuret select", "els => els.map(e => e.options[e.selectedIndex].text)"))
    print("haarat (vanhemmat):", pg.inner_text("#fHaarat").replace("\n", " | "))
    pg.evaluate("() => { MAP.setView([61.9, 25.2], 6, {animate:false}); }"); pg.wait_for_timeout(400)
    pg.screenshot(path=f"{OUT}/30_vanhemmat.png")
    pg.check("#fJako input[value='2']"); pg.wait_for_timeout(400)
    print("haarat (isovanhemmat):", pg.inner_text("#fHaarat").replace("\n", " | "))
    print("selite:", pg.inner_text("#legend"))
    pg.screenshot(path=f"{OUT}/31_isovanhemmat.png")
    pg.click("#fHaarat button[data-vain='AI']"); pg.wait_for_timeout(600)
    n = pg.evaluate("() => [SUKUKARTTA.S.nakyvat.length, SUKUKARTTA.S.merkit.length, [...SUKUKARTTA.S.haara.piilo].join(',')]")
    print("vain äidin isän haara:", n)
    pg.screenshot(path=f"{OUT}/32_vain_ai.png")
    pg.click("#fHaarat button[data-kaikkihaarat]"); pg.wait_for_timeout(300)
    pg.uncheck("#fHaaraVari"); pg.wait_for_timeout(300)
    print("lajivärit, selite:", pg.inner_text("#legend"))
    pg.check("#fHaaraVari")
    # juuren vaihto henkilön tiedoista
    pg.click(".vtabs button[data-v=henkilot]"); pg.fill("#hSearch", "Otto Valdemar"); pg.wait_for_timeout(400)
    pg.click("#hList .hl:first-child"); pg.wait_for_timeout(300)
    print("henkilö:", pg.inner_text("#hDetail").split("\n")[1:4])
    pg.click("#hDetail button[data-juurihenk]:not([data-puoliso])"); pg.wait_for_timeout(500)
    pg.click(".vtabs button[data-v=suodata]"); pg.wait_for_timeout(300)
    print("uusi juuri:", pg.eval_on_selector_all("#fJuuret select", "els => els.map(e => e.options[e.selectedIndex].text)"))
    print("haarat:", pg.inner_text("#fHaarat").replace("\n", " | "))
    with pg.expect_download() as dl:
        pg.click("#saveBtn"); pg.click("#saveMenu button[data-exp=csv]")
    dl.value.save_as(f"{OUT}/haarat.csv")
    b.close()
print("\n".join(errors) if errors else "ei virheitä")
