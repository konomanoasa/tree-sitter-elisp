import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

test("fresh parses of an unclosed quoted list agree on recovery and ranges", () => {
  const source = "'(猫";
  const first = createParser().parse(source).rootNode;
  const second = createParser().parse(source).rootNode;
  assert.equal(first.hasError, true);
  assert.equal(second.hasError, true);
  assert.deepEqual(snapshot(first), snapshot(second));
});

test("a field lookup ignores the fields of a child", () => {
  for (const [source, ownerType, childType, field, text] of [
    ["#16r1f", "radix_integer", "radix_prefix", "base", "16"],
    ["#:a\\ b", "uninterned_symbol", "symbol_name", "part", "a"],
    ["#_a\\ b", "literal_symbol", "symbol_name", "part", "a"],
    ["[(if x . y)]", "vector", "list", "tail", "y"],
    ["?\\C-a", "character", "escape_sequence", "value", "a"],
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const [owner] = root.descendantsOfType(ownerType);
    const [child] = owner.descendantsOfType(childType);
    assert.equal(child.childForFieldName(field)?.text, text, source);
    assert.equal(owner.childForFieldName(field), null, source);
  }
});
