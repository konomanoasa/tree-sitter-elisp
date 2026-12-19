import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createTreeSitter, root } from "../scripts/tree-sitter.js";

function highlightedSpans(source) {
  using runner = createTreeSitter();
  const captureNames = Object.keys(
    JSON.parse(readFileSync(join(root, ".tsqueryrc.json"), "utf8"))
      .valid_captures.highlights,
  );
  const config = join(runner.directory, "highlight.json");
  const captures = join(runner.directory, "captures.txt");
  const input = join(runner.directory, "sample.el");
  writeFileSync(
    config,
    JSON.stringify({
      "parser-directories": [],
      theme: Object.fromEntries(
        captureNames.map((name, index) => [name, index + 16]),
      ),
    }),
  );
  writeFileSync(captures, captureNames.join("\n"));
  writeFileSync(input, source);
  const result = runner.run([
    "highlight",
    "--grammar-path",
    root,
    "--config-path",
    config,
    "--scope",
    "source.elisp",
    "--check",
    "--captures-path",
    captures,
    "--html",
    "--style",
    "classes",
    "--layout",
    "fragment",
    input,
  ]);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return [
    ...result.stdout.matchAll(/<span class='([^']*)'>([^<]*)<\/span>/g),
  ].map(([, cls, text]) => [text, cls.replaceAll(" ", ".")]);
}

test("final highlights distinguish regexp operators, Lisp escapes, string contents and comments", () => {
  const spans = highlightedSpans(String.raw`(looking-at "\056+") ; comment
(message ";") (looking-at "[")
t nil :key
(looking-at "[a-z]")
(looking-at "^\\(x\\)\\1\\{2\\}$")`);
  for (const [text, expected] of [
    [String.raw`\056`, "string.escape"],
    ["+", "operator"],
    ["; comment", "comment"],
    ["t", "constant.builtin"],
    ["nil", "constant.builtin"],
    [":key", "keyword"],
    [";", "string"],
    ["a", "string.regexp"],
    ["-", "operator"],
    ["z", "string.regexp"],
    ["^", "operator"],
    ["$", "operator"],
    ["1", "string.special.symbol"],
    ["{", "punctuation.bracket"],
    ["2", "number"],
  ])
    assert.deepEqual(
      spans.filter(([value]) => value === text),
      [[text, expected]],
    );
  assert.deepEqual(
    spans.filter(([value]) => value === "["),
    [
      ["[", "string"],
      ["[", "punctuation.bracket"],
    ],
  );
});

test("definition, binding and control captures apply only in confirmed positions", () => {
  const spans = highlightedSpans(`(defun same (same &optional opt &rest rest)
  (let (bare (local same)) (if local (while opt rest) (cond (bare)))))
'(defun same (arg) same)
(m (defun same (arg) same))
(defmacro make () (progn)) (defvar setting) (defconst limit 3)`);
  const captures = (name) =>
    spans.filter(([text]) => text === name).map(([, capture]) => capture);
  assert.deepEqual(captures("same"), [
    "function",
    "variable.parameter",
    "string.special.symbol",
    "string.special.symbol",
    "string.special.symbol",
    "string.special.symbol",
    "string.special.symbol",
  ]);
  assert.deepEqual(captures("defun"), [
    "keyword.function",
    "string.special.symbol",
    "string.special.symbol",
  ]);
  for (const name of ["opt", "rest"])
    assert.deepEqual(captures(name), [
      "variable.parameter",
      "string.special.symbol",
    ]);
  for (const name of ["local", "bare"])
    assert.deepEqual(captures(name), ["variable", "string.special.symbol"]);
  for (const [name, capture] of [
    ["if", "keyword.conditional"],
    ["cond", "keyword.conditional"],
    ["while", "keyword.repeat"],
    ["make", "function.macro"],
    ["setting", "variable"],
    ["limit", "constant"],
    ["&amp;optional", "keyword.modifier"],
    ["&amp;rest", "keyword.modifier"],
  ])
    assert.deepEqual(captures(name), [capture], name);
});
