import unittest
from importlib.resources import files
from types import CapsuleType

import tree_sitter_elisp as grammar

from tree_sitter import Language, Parser, Query, QueryCursor


class BindingsTest(unittest.TestCase):
    def test_language_capsule_parses_source(self):
        capsule = grammar.language()
        self.assertIsInstance(capsule, CapsuleType)
        language = Language(capsule)
        self.assertEqual(language.name, "elisp")
        source = b"(list #x2a 'name)\n"
        tree = Parser(language).parse(source)
        self.assertEqual(tree.root_node.type, "source_file")
        self.assertFalse(tree.root_node.has_error)
        self.assertEqual(tree.root_node.text, source)

    def test_packaged_highlights_capture_comment_and_regexp_quantifier(self):
        language = Language(grammar.language())
        tree = Parser(language).parse(b'; hello\n(looking-at "a+")')
        query = Query(language, grammar.HIGHLIGHTS_QUERY)
        captures = QueryCursor(query).captures(tree.root_node)
        self.assertEqual(
            [node.text for node in captures["comment"]], [b";", b" hello"]
        )
        self.assertEqual([node.text for node in captures["operator"]], [b"+"])

    def test_package_contains_python_type_files(self):
        package = files(grammar)
        for filename in ("binding.pyi", "py.typed"):
            with self.subTest(filename=filename):
                self.assertTrue(package.joinpath(filename).is_file())


if __name__ == "__main__":
    unittest.main()
