import assert from "node:assert/strict";
import { test } from "node:test";
import language from "@konomanoasa/tree-sitter-elisp";
import Parser from "tree-sitter";

test("Node.js language parses Lisp forms and exposes node metadata", () => {
  const parser = new Parser();
  parser.setLanguage(language);
  assert.equal(parser.getLanguage(), language);
  const source = "; hello\n(list #x2a 'name)\n";
  const root = parser.parse(source).rootNode;
  assert.equal(root.type, "source_file");
  assert.equal(root.hasError, false);
  assert.equal(root.text, source);
  assert.ok(
    language.nodeTypeInfo.some(
      (node) => node.type === "source_file" && node.named,
    ),
  );
});

test("Node.js packaged highlights capture a Lisp comment and a regexp quantifier", () => {
  const parser = new Parser();
  parser.setLanguage(language);
  const root = parser.parse('; hello\n(looking-at "a+")').rootNode;
  const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .filter(({ name }) => ["comment", "operator"].includes(name))
      .map(({ name, node }) => [name, node.text]),
    [
      ["comment", ";"],
      ["comment", " hello"],
      ["operator", "+"],
    ],
  );
});
