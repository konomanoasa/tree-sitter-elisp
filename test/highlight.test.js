import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createTreeSitter, root } from "../scripts/tree-sitter.js";

let runner;
let captures;
before(() => {
  runner = createTreeSitter();
  captures = join(runner.directory, "captures.txt");
  const captureNames = Object.keys(
    JSON.parse(readFileSync(join(root, ".tsqueryrc.json"), "utf8"))
      .valid_captures.highlights,
  );
  const config = JSON.parse(readFileSync(runner.configPath, "utf8"));
  config.theme = Object.fromEntries(
    captureNames.map((name, index) => [name, index + 16]),
  );
  writeFileSync(runner.configPath, JSON.stringify(config));
  writeFileSync(captures, captureNames.join("\n"));
});
after(() => runner?.close());

function highlightedSpans(source) {
  const input = join(runner.directory, "sample.el");
  writeFileSync(input, source);
  const result = runner.run([
    "highlight",
    "--check",
    "--captures-path",
    captures,
    "--config-path",
    runner.configPath,
    "--html",
    "--layout",
    "fragment",
    "--style",
    "classes",
    "--scope",
    "source.emacs.lisp",
    input,
  ]);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return [
    ...result.stdout.matchAll(/<span class='([^']*)'>([^<]*)<\/span>/g),
  ].map(([, cls, text]) => [text, cls.replaceAll(" ", ".")]);
}

test("string arguments highlight only Lisp escapes within the text", () => {
  const spans = highlightedSpans(String.raw`(looking-at "\056+") ; comment
(message ";") (looking-at "[") [t nil :key]
(string-match "a+\\.[a-z]" text)`);
  for (const [text, expected] of [
    ["\\", "string.escape"],
    ["056", "string.escape"],
    ["+", "string"],
    [" comment", "comment"],
    ["t", "constant.builtin"],
    ["nil", "constant.builtin"],
    [":key", "keyword"],
    ["a+", "string"],
    ["\\\\", "string.escape"],
    [".[a-z]", "string"],
  ])
    assert.deepEqual(
      spans.filter(([value]) => value === text),
      [[text, expected]],
    );
  assert.deepEqual(
    spans.filter(([value]) => value === ";"),
    [
      [";", "comment"],
      [";", "string"],
    ],
  );
  assert.deepEqual(
    spans.filter(([value]) => value === "["),
    [
      ["[", "string"],
      ["[", "punctuation.bracket"],
    ],
  );
});

test("list heads and elements keep their lexical captures", () => {
  const spans = highlightedSpans(
    "(defun f (x &optional y &rest xs) (let ((z x)) (if z y))) '(if p . q) (if .)",
  );
  assert.deepEqual(
    spans.filter(([, capture]) => capture !== "punctuation.bracket"),
    [
      ["defun", "string.special.symbol"],
      ["f", "string.special.symbol"],
      ["x", "string.special.symbol"],
      ["&amp;optional", "string.special.symbol"],
      ["y", "string.special.symbol"],
      ["&amp;rest", "string.special.symbol"],
      ["xs", "string.special.symbol"],
      ["let", "string.special.symbol"],
      ["z", "string.special.symbol"],
      ["x", "string.special.symbol"],
      ["if", "string.special.symbol"],
      ["z", "string.special.symbol"],
      ["y", "string.special.symbol"],
      ["&#39;", "punctuation.special"],
      ["if", "string.special.symbol"],
      ["p", "string.special.symbol"],
      [".", "punctuation.delimiter"],
      ["q", "string.special.symbol"],
      ["if", "string.special.symbol"],
      [".", "string.special.symbol"],
    ],
  );
});

test("reader prefixes and symbol escapes keep their own captures in nested lists", () => {
  const spans = highlightedSpans(
    "(lambda (#:&rest \\&optional x #_&r\\est xs) #_&optional)",
  );
  assert.deepEqual(
    spans.filter(([, capture]) => capture !== "punctuation.bracket"),
    [
      ["lambda", "string.special.symbol"],
      ["#:", "punctuation.special"],
      ["&amp;rest", "string.special.symbol"],
      ["\\&amp;", "string.escape"],
      ["optional", "string.special.symbol"],
      ["x", "string.special.symbol"],
      ["#_", "punctuation.special"],
      ["&amp;r", "string.special.symbol"],
      ["\\e", "string.escape"],
      ["st", "string.special.symbol"],
      ["xs", "string.special.symbol"],
      ["#_", "punctuation.special"],
      ["&amp;optional", "string.special.symbol"],
    ],
  );
});

test("numeric roles, characters and comment markers have individual captures", () => {
  assert.deepEqual(highlightedSpans('123.45e-67 #x+f #&003"7" ?a ;text'), [
    ["123", "number.float"],
    [".", "number.float"],
    ["45", "number.float"],
    ["e", "number.float"],
    ["-", "number.float"],
    ["67", "number.float"],
    ["#x", "number"],
    ["+", "number"],
    ["f", "number"],
    ["#&amp;", "punctuation.special"],
    ["003", "number"],
    ["&quot;", "punctuation.delimiter"],
    ["7", "string"],
    ["&quot;", "punctuation.delimiter"],
    ["?", "character"],
    ["a", "character"],
    [";", "comment"],
    ["text", "comment"],
  ]);
});

test("leaves whose type decides their role keep their captures inside an error", () => {
  for (const { source, expected } of [
    {
      source: String.raw`"\C-a\M-猫" #xf )b +.5`,
      expected: [
        ["a", "string.escape"],
        ["#x", "number"],
      ],
    },
    {
      source: String.raw`(?a ?\N{U+41) ?\N{SPACE!`,
      expected: [
        ["a", "character"],
        ["41", "string.escape"],
        ["SPACE", "string.escape"],
      ],
    },
  ]) {
    const texts = expected.map(([text]) => text);
    assert.deepEqual(
      highlightedSpans(source).filter(([text]) => texts.includes(text)),
      expected,
    );
  }
});

test("an equals sign outside a label definition is not highlighted as its sign", () => {
  assert.deepEqual(
    highlightedSpans("(a . b = c)").filter(
      ([, capture]) => capture === "punctuation.special",
    ),
    [],
  );
});

test("each skip directive leaf has a comment capture through the actual terminator or EOF", () => {
  assert.deepEqual(highlightedSpans("#@3 abc\x1fx #@00(1)"), [
    ["#@", "comment"],
    ["3", "comment"],
    [" abc", "comment"],
    ["\x1f", "comment"],
    ["x", "string.special.symbol"],
    ["#@00", "comment"],
    ["(1)", "comment"],
  ]);
});

test("the hash in an explicit radix belongs to the number even between label markers", () => {
  assert.deepEqual(highlightedSpans("#16=#016R-ff #16#"), [
    ["#", "punctuation.special"],
    ["16", "label"],
    ["=", "punctuation.special"],
    ["#", "number"],
    ["016", "number"],
    ["R", "number"],
    ["-", "number"],
    ["ff", "number"],
    ["#", "punctuation.special"],
    ["16", "label"],
    ["#", "punctuation.special"],
  ]);
});

test("a reader hash and its opening bracket have separate highlights", () => {
  const spans = highlightedSpans('#("") #[nil (a) nil]');
  assert.deepEqual(
    spans.filter(([, capture]) =>
      ["punctuation.special", "punctuation.bracket"].includes(capture),
    ),
    [
      ["#", "punctuation.special"],
      ["(", "punctuation.bracket"],
      [")", "punctuation.bracket"],
      ["#", "punctuation.special"],
      ["[", "punctuation.bracket"],
      ["(", "punctuation.bracket"],
      [")", "punctuation.bracket"],
      ["]", "punctuation.bracket"],
    ],
  );
});
