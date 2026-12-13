import assert from "node:assert/strict";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { root, runTreeSitter } from "../scripts/tree-sitter.js";

test("final highlights distinguish regexp operators, Lisp escapes, string contents and comments", () => {
  using scratch = mkdtempDisposableSync(join(tmpdir(), "elisp-highlight-"));
  const captureNames = Object.keys(
    JSON.parse(readFileSync(join(root, ".tsqueryrc.json"), "utf8"))
      .valid_captures.highlights,
  );
  const config = join(scratch.path, "config.json");
  const captures = join(scratch.path, "captures.txt");
  const input = join(scratch.path, "sample.el");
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
  writeFileSync(
    input,
    String.raw`(looking-at "\056+") ; comment
(message ";") (looking-at "[")
(looking-at "[a-z]")
(looking-at "^\\(x\\)\\1\\{2\\}$")`,
  );
  const result = runTreeSitter([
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
  const spans = [
    ...result.stdout.matchAll(/<span class='([^']*)'>([^<]*)<\/span>/g),
  ].map(([, cls, text]) => [text, cls.replaceAll(" ", ".")]);
  for (const [text, expected] of [
    [String.raw`\056`, "string.escape"],
    ["+", "operator"],
    ["; comment", "comment"],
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
