// Crop regions on the generated PDFs. Run `python3 gen_pdfs.py` first.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { analyzePage, captionRegion } from "../figpeek/locate.mjs";

const cMapUrl = fileURLToPath(new URL("./node_modules/pdfjs-dist/cmaps/", import.meta.url));
// file -> [page, key, [x0, y0, x1, y1]] in PDF points, origin at the top left
const EXPECTED = {
  textbook: [
    [3, "figure:3.1", [64, 137, 547, 413]],
    [4, "table:3.2", [64, 140, 541, 267]],
    [4, "figure:3.2", [64, 336, 541, 706]],
  ],
  ieee: [
    [1, "figure:1", [307, 231, 565, 436]],
    [2, "table:1", [307, 51, 560, 169]],
    [2, "figure:2", [46, 221, 304, 426]],
  ],
  zh: [
    [1, "figure:2.1", [64, 214, 542, 472]],
    [2, "table:2.1", [64, 68, 542, 188]],
  ],
};

for (const [name, expected] of Object.entries(EXPECTED)) {
  const url = new URL(`./out/${name}.pdf`, import.meta.url);
  const skip = !fs.existsSync(url) && `${name}.pdf not generated`;
  test(`layout: ${name}.pdf`, { skip }, async () => {
    const doc = await pdfjs.getDocument({
      data: new Uint8Array(fs.readFileSync(url)), verbosity: 0, cMapUrl, cMapPacked: true,
    }).promise;
    const found = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const info = analyzePage(await page.getTextContent(), page.getViewport({ scale: 1 }));
      for (const c of info.captions) {
        const r = captionRegion(info, c);
        found.push([p, c.key, [r.x0, r.y0, r.x1, r.y1]]);
      }
    }
    assert.deepEqual(found.map(f => f.slice(0, 2)), expected.map(e => e.slice(0, 2)));
    found.forEach(([, key, rect], i) => rect.forEach((v, k) =>
      assert.ok(Math.abs(v - expected[i][2][k]) <= 3, `${key}: ${rect.map(Math.round)} vs ${expected[i][2]}`)));
  });
}
