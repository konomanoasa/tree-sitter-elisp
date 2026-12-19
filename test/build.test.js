import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  configuration,
  execute,
  referencePlatform,
  root,
  run,
  unpackNpmArchive,
} from "./support/build.js";

function checkGenerated(directory, expectedStatus) {
  return execute(
    process.execPath,
    ["scripts/check-generated.js"],
    directory,
    expectedStatus,
  ).stderr;
}

test("generation reports stale and missing files without rewriting them", {
  skip: !referencePlatform,
}, () => {
  const cache = join(root, "node_modules", ".cache");
  mkdirSync(cache, { recursive: true });
  using scratch = mkdtempDisposableSync(join(cache, "generated-check-"));
  for (const path of [
    "grammar.js",
    "package.json",
    "scripts",
    "src",
    "tree-sitter.json",
  ])
    cpSync(join(root, path), join(scratch.path, path), { recursive: true });

  checkGenerated(scratch.path, 0);
  const stalePath = join("src", "node-types.json");
  const missingPath = join("src", "parser.c");
  const expected = `${readFileSync(join(scratch.path, stalePath), "utf8")}\n`;
  appendFileSync(join(scratch.path, stalePath), "\n");
  unlinkSync(join(scratch.path, missingPath));
  const diagnostic = checkGenerated(scratch.path, 1);
  assert.ok(diagnostic.includes(stalePath), diagnostic);
  assert.ok(diagnostic.includes(missingPath), diagnostic);
  assert.equal(readFileSync(join(scratch.path, stalePath), "utf8"), expected);
  assert.equal(existsSync(join(scratch.path, missingPath)), false);
});

test("npm metadata matches the grammar, lockfile and license", {
  skip: !referencePlatform,
}, () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const lock = JSON.parse(
    readFileSync(join(root, "package-lock.json"), "utf8"),
  );
  assert.equal(pkg.name, "@konomanoasa/tree-sitter-elisp");
  for (const key of ["version", "description", "license"])
    assert.equal(pkg[key], configuration.metadata[key], key);
  assert.equal(
    pkg.repository,
    `git+${configuration.metadata.links.repository}.git`,
  );
  assert.equal(lock.packages[""].name, pkg.name);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.ok(
    readFileSync(join(root, "LICENSE"), "utf8").startsWith(
      `${pkg.license} License`,
    ),
  );
});

test("Grammar names, scopes, paths and file types match the supported languages", () => {
  assert.deepEqual(
    configuration.grammars.map(
      ({ name, scope, path, "file-types": fileTypes }) => [
        name,
        scope,
        path,
        fileTypes,
      ],
    ),
    [["elisp", "source.elisp", ".", ["el"]]],
  );
});

test("fuzz-all fails when an Elisp corpus expectation is wrong", () => {
  using scratch = mkdtempDisposableSync(join(tmpdir(), "elisp-fuzz-test-"));
  for (const path of [
    "package.json",
    "scripts/tree-sitter.js",
    "src",
    "tree-sitter.json",
  ])
    cpSync(join(root, path), join(scratch.path, path), { recursive: true });
  symlinkSync(
    join(root, "node_modules"),
    join(scratch.path, "node_modules"),
    "junction",
  );
  const corpus = join(scratch.path, "test", "corpus");
  mkdirSync(corpus, { recursive: true });
  writeFileSync(
    join(corpus, "atoms.txt"),
    "==================\nA symbol is incorrectly expected to be an integer\n==================\nname\n---\n\n(source_file (integer))\n",
  );
  const result = spawnSync(
    process.execPath,
    ["scripts/tree-sitter.js", "fuzz-all", "--iterations", "0"],
    {
      cwd: scratch.path,
      encoding: "utf8",
    },
  );
  assert.ifError(result.error);
  assert.match(result.stderr, /1 elisp corpus tests failed fuzzing/);
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

function assertArchiveGrammars(source, directory) {
  const generated = join(directory, "generated");
  const cliPackage = dirname(
    fileURLToPath(import.meta.resolve("tree-sitter-cli/package.json")),
  );
  const modules = join(directory, "node_modules");
  mkdirSync(modules);
  symlinkSync(cliPackage, join(modules, "tree-sitter-cli"), "junction");
  run(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      "import { generateParser } from './scripts/tree-sitter.js'; generateParser(process.argv[1]);",
      generated,
    ],
    source,
  );
  for (const { path } of configuration.grammars) {
    for (const file of [
      "grammar.json",
      "node-types.json",
      "parser.c",
      "tokens.h",
    ]) {
      const relative = join(path, "src", file);
      assert.ok(
        readFileSync(join(generated, relative)).equals(
          readFileSync(join(source, relative)),
        ),
        `npm archive differs after generation: ${relative}`,
      );
    }
  }
}

test("the npm archive regenerates the grammar", {
  skip: !referencePlatform,
}, () => {
  using scratch = mkdtempDisposableSync(join(tmpdir(), "elisp-archive-"));
  const source = unpackNpmArchive(scratch.path);
  assertArchiveGrammars(source, scratch.path);
});
