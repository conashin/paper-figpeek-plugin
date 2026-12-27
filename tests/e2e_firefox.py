"""End-to-end test in a real, headless Firefox (>= 144).

  scripts/build.sh && python3 tests/gen_pdfs.py
  python3 tests/e2e_firefox.py            # without the native helper
  python3 tests/e2e_firefox.py --helper   # after native-host/install.sh

Environment: FIREFOX_BIN and GECKODRIVER (optional; Selenium looks for both).
"""
import functools, http.server, json, os, pathlib, sys, threading, time

os.environ["MOZ_REMOTE_ALLOW_SYSTEM_ACCESS"] = "1"  # lets Selenium script moz-extension:// pages
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "out"
HELPER = "--helper" in sys.argv
UUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
VIEWER = f"moz-extension://{UUID}/pdfjs/web/viewer.html"
XPI = sorted((ROOT / "dist").glob("figpeek-firefox-*.xpi"))[-1]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(OUT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
HTTP = f"http://127.0.0.1:{server.server_port}/"

opts = Options()
opts.add_argument("-headless")
if os.environ.get("FIREFOX_BIN"):
    opts.binary_location = os.environ["FIREFOX_BIN"]
opts.set_preference("extensions.webextensions.uuids", json.dumps({"figpeek@figpeek.local": UUID}))
opts.set_preference("layout.css.devPixelsPerPx", "2.0")
d = webdriver.Firefox(options=opts, service=Service(os.environ.get("GECKODRIVER")))


def wait(js, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if v := d.execute_script(js):
                return v
        except Exception:
            pass
        time.sleep(0.2)
    return None


LOADED = "return window.PDFViewerApplication?.pdfDocument && document.querySelector('.textLayer') ? PDFViewerApplication.pdfDocument.numPages : 0"
BANNER = "return document.querySelector('.fp-banner p')?.textContent ?? null"


def check(name, ok, info=""):
    print("ok  " if ok else "FAIL", name, info)
    if not ok:
        raise SystemExit(1)


def in_viewer():
    return d.current_url.startswith(VIEWER)


def click_ref(page, label):
    d.execute_script("PDFViewerApplication.page = arguments[0]", page)
    sel = f'.page[data-page-number="{page}"] .fp-ref[data-label="{label}"]'
    wait(f"return !!document.querySelector('{sel}')")
    time.sleep(0.8)
    m = d.find_element(By.CSS_SELECTOR, sel)
    ActionChains(d).move_to_element(m).click().perform()
    wait("return !!document.querySelector('.fp-popup canvas')")
    time.sleep(0.5)
    return d.execute_script("return document.querySelector('.fp-popup:has(canvas) .fp-head')?.textContent.replace(/\\s+/g, ' ').trim() ?? ''")


try:
    d.set_window_size(1280, 900)
    d.install_addon(str(XPI), temporary=True)
    time.sleep(1.5)

    d.get(HTTP + "textbook.pdf")
    check("http PDF is redirected to FigPeek", wait(LOADED) == 4 and in_viewer())
    title = click_ref(2, "Figure 3.1")
    check("click shows Figure 3.1", "Figure 3.1" in title, title)
    d.save_screenshot(str(OUT / "firefox-popup.png"))

    d.get(VIEWER)
    check("empty viewer offers the file picker", bool(wait("return !!document.querySelector('.fp-banner-primary')")))
    d.find_element(By.ID, "fileInput").send_keys(str(OUT / "ieee.pdf"))
    check("picked file loads and hides the notice", wait(LOADED) == 2 and d.execute_script(BANNER) is None)

    local = (OUT / "textbook.pdf").as_uri()
    d.get(HTTP)
    d.get(local)
    if HELPER:
        check("local PDF opens in FigPeek", bool(wait(f"return location.href.startsWith('{VIEWER}')")) and wait(LOADED) == 4)
        d.back()
        time.sleep(1.5)
        check("Back skips the file:// entry", d.current_url == HTTP, d.current_url)
        d.get(VIEWER + "?src=" + (OUT / "ieee.pdf").as_uri().replace(":", "%3A").replace("/", "%2F"))
        wait("return !!document.querySelector('.fp-banner')")
        check("crafted ?src=file: URL reads nothing", d.execute_script("return !PDFViewerApplication.pdfDocument"))

        def shows(name, pages):
            return bool(wait(f"return location.href.startsWith('{VIEWER}') && location.href.includes('{name}')"
                             f" && window.PDFViewerApplication?.pdfDocument?.numPages === {pages}"))

        d.get(local)
        check("first local PDF in the tab", shows("textbook.pdf", 4))
        d.get((OUT / "ieee.pdf").as_uri())
        check("second local PDF in the tab", shows("ieee.pdf", 2))
        d.back()
        check("Back reopens the earlier local PDF", shows("textbook.pdf", 4))

        d.switch_to.new_window("tab")
        d.get(VIEWER + "?src=" + local.replace(":", "%3A").replace("/", "%2F"))
        wait("return !!document.querySelector('.fp-banner')")
        check("another tab cannot read this tab's files", d.execute_script("return !PDFViewerApplication.pdfDocument"))
    else:
        time.sleep(3)
        check("without the helper, local PDFs stay in Firefox's viewer", not in_viewer(), "(helper installed? use --helper)")
    print("all passed")
finally:
    d.quit()
