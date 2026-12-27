// Reference and caption recognition (pure functions, no browser needed).
import test from "node:test";
import assert from "node:assert/strict";
import { findRefsInText, matchCaption } from "../figpeek/locate.mjs";

const REFS = [
  ["as shown in Figure 3, the model", ["figure:3"]],
  ["see Fig. 2b and Table 1.", ["figure:2", "table:1"]],
  ["Figures 3, 4 and 5 show", ["figure:3", "figure:4", "figure:5"]],
  ["Figs. 2-4 show", ["figure:2", "figure:4"]], // the two ends of the range
  ["TABLE IV lists", ["table:4"]],
  ["Figure 3.12 shows", ["figure:3.12"]],
  ["圖 3-1 與表 2-3", ["figure:3.1", "table:2.3"]],
  ["如表3所示", ["table:3"]],
  ["代表3種", []],
  ["the Table. I think", []],
  ["Figure 3, 2015", ["figure:3"]],
  ["subfigure 3", []],
];
for (const [text, keys] of REFS) {
  test(`refs: ${text}`, () => assert.deepEqual(findRefsInText(text).map(r => r.key), keys));
}

const CAPTIONS = [
  ["Figure 1: The Transformer", "figure:1", 3],
  ["Fig. 3. Results", "figure:3", 3],
  ["TABLE II", "table:2", 2],
  ["Figure 3.12 The heat", "figure:3.12", 2],
  ["圖3-1 系統架構", "figure:3.1", 2],
  ["Table 3 Comparison", "table:3", 2],
  ["Figure 3 shows the", null],
  ["Figure 3.1 Heat transfer .......... 87", null],
  ["Figures 3 and 4 show", null],
];
for (const [text, key, score] of CAPTIONS) {
  test(`caption: ${text}`, () => {
    const c = matchCaption(text);
    assert.equal(c?.key ?? null, key);
    if (key) assert.equal(c.score, score);
  });
}
