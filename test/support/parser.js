import assert from "node:assert/strict";
import Parser from "tree-sitter";
import language from "../../bindings/node/index.js";
import { buildParser } from "../../scripts/tree-sitter.js";

export function createParser() {
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}

export function createUtf8Parser(runner) {
  const library = buildParser(runner);
  return (input, status, ...edits) => {
    const result = runner.run(
      [
        "parse",
        "--lib-path",
        library,
        "--lang-name",
        "elisp",
        "--encoding",
        "utf8",
        "--cst",
        ...edits.flatMap((edit) => ["--edits", edit]),
      ],
      { input, timeout: 10_000 },
    );
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    const context = [
      input.toString("hex"),
      ...edits,
      result.stdout,
      result.stderr,
    ].join("\n");
    assert.equal(result.status, status, context);
    if (status === 1)
      assert.match(result.stdout, /\b(?:ERROR|MISSING)\b/, context);
    return result.stdout.split(/\r?\nstdin\b/, 1)[0];
  };
}
