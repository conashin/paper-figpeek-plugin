// End-to-end test in Chromium >= 147 with Playwright:
//   scripts/build.sh && python3 tests/gen_pdfs.py && node tests/e2e_chrome.cjs
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "tests", "out");
const EXT = path.join(ROOT, "dist", "chrome");

(async () => {
  const pdf = fs.readFileSync(path.join(OUT, "textbook.pdf"));
  const server = http.createServer((_, res) => res.writeHead(200, { "Content-Type": "application/pdf" }).end(pdf));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "figpeek-"));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
    const viewer = `chrome-extension://${new URL(sw.url()).host}/pdfjs/web/viewer.html`;
    const loaded = () => window.PDFViewerApplication?.pdfDocument && document.querySelector(".textLayer");
    const page = await ctx.newPage();

    await page.goto(viewer);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click(".fp-banner-primary")]);
    await chooser.setFiles(path.join(OUT, "ieee.pdf"));
    await page.waitForFunction(loaded);
    assert.equal(await page.locator(".fp-banner").count(), 0);
    console.log("ok   file picker");

    await page.goto(`http://127.0.0.1:${server.address().port}/textbook.pdf`);
    await page.waitForFunction(loaded);
    assert.ok(page.url().startsWith(viewer));
    await page.evaluate(() => (PDFViewerApplication.page = 2));
    const ref = page.locator('.page[data-page-number="2"] .fp-ref[data-label="Figure 3.1"]').first();
    await ref.waitFor({ state: "attached" });
    await page.waitForTimeout(800);
    const b = await ref.boundingBox();
    await page.mouse.click(b.x + 4, b.y + b.height / 2);
    await page.waitForSelector(".fp-popup canvas");
    assert.match(await page.locator(".fp-popup .fp-head").textContent(), /Figure 3\.1/);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, "chrome-popup.png") });
    console.log("ok   redirect and popup\nall passed");
  } finally {
    await ctx.close();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
