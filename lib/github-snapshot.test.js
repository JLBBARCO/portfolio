import test from "node:test";
import assert from "node:assert/strict";

import { findPreviewImagePath } from "./github-snapshot.js";

test("finds the highest-priority preview image independent of tree order", () => {
  const tree = [
    { type: "blob", path: ".github/banner.png" },
    { type: "blob", path: "assets/screenshot.webp" },
    { type: "blob", path: "assets/preview.png" },
    { type: "blob", path: "assets/preview.webp" },
  ];

  assert.equal(findPreviewImagePath(tree), "assets/preview.webp");
});

test("checks filename priority before lower-priority image names", () => {
  const tree = [
    { type: "blob", path: "assets/screenshot.webp" },
    { type: "blob", path: "assets/preview.png" },
  ];

  assert.equal(findPreviewImagePath(tree), "assets/preview.png");
});

test("ignores unsupported extensions and non-file tree entries", () => {
  const tree = [
    { type: "tree", path: "assets/preview.webp" },
    { type: "blob", path: "assets/preview.jpg" },
  ];

  assert.equal(findPreviewImagePath(tree), "");
});
