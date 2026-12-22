use konomanoasa_tree_sitter_elisp as grammar;
use std::ops::ControlFlow;
use tree_sitter::{
  InputEdit, ParseOptions, Parser, Point, Query, QueryCursor, StreamingIterator,
};

#[test]
fn invalid_utf8_is_not_a_nul_or_a_replacement_character() {
  let mut parser = Parser::new();
  parser.set_language(&grammar::LANGUAGE.into()).unwrap();
  for (source, has_error) in [
    (&b"a\0b"[..], false),
    ("a\u{fffd}b".as_bytes(), false),
    (b"a\xffb", true),
    (b" \x80 ", true),
    (b"\xc0\x80", true),
    (b"\xed\xa0\x80", true),
    (b"\xf0\x9f\x98", true),
    (b"a\\\xffb", true),
    (b"#_a\\\xffb", true),
    (b"?\0", false),
    (b"?\xff", true),
    (b"?\\\xff", true),
    (b"\"a\0b\"", false),
    (b"\"a\xffb\"", true),
    (b"\"a\\\xffb\"", true),
    (b"(looking-at \"a\xffb\")", true),
    (b";a\xffb\nx", true),
    (b"#@1\xff\x1fx", true),
    (b"#@1 \xffb\x1fx", true),
    (b"#@00a\xffb", true),
  ] {
    let tree = parser.parse(source, None).unwrap();
    assert_eq!(tree.root_node().has_error(), has_error, "{source:?}");
  }
}

#[test]
fn recovery_leaves_an_undecodable_byte_after_a_backslash_in_an_error() {
  let mut parser = Parser::new();
  parser.set_language(&grammar::LANGUAGE.into()).unwrap();
  for (source, invalid) in
    [(&b"\"a\\e\\\xff\""[..], 5..6), (b"?\"\xc0\\\xc0:", 4..5)]
  {
    let tree = parser.parse(source, None).unwrap();
    let node = tree
      .root_node()
      .descendant_for_byte_range(invalid.start, invalid.end)
      .unwrap();
    assert!(node.is_error(), "{source:?}");
  }
}

#[test]
fn breaking_and_repairing_a_utf8_space_rechecks_symbol_boundaries() {
  let mut parser = Parser::new();
  parser.set_language(&grammar::LANGUAGE.into()).unwrap();
  let source = b"a\xc2\xa0b";
  let mut tree = parser.parse(source, None).unwrap();
  assert!(!tree.root_node().has_error());
  for (old_end, new_end, bytes, has_error) in
    [(3, 2, &b"a\xc2b"[..], true), (2, 3, source, false)]
  {
    tree.edit(&InputEdit {
      start_byte: 2,
      old_end_byte: old_end,
      new_end_byte: new_end,
      start_position: Point::new(0, 2),
      old_end_position: Point::new(0, old_end),
      new_end_position: Point::new(0, new_end),
    });
    tree = parser.parse(bytes, Some(&tree)).unwrap();
    assert_eq!(tree.root_node().has_error(), has_error);
  }
  let root = tree.root_node();
  assert_eq!(root.to_sexp(), "(source_file (symbol) (symbol))");
  assert_eq!(root.named_child(0).unwrap().byte_range(), 0..1);
  assert_eq!(root.named_child(1).unwrap().byte_range(), 3..4);
}

#[test]
fn resuming_a_parse_keeps_both_definition_candidates() {
  let source = "(m (defun f (a) a) (defun g (b) b))";
  let expected = concat!(
    "(source_file (list (symbol) ",
    "(defun_or_list (symbol) (symbol) (list (symbol)) (symbol)) ",
    "(defun_or_list (symbol) (symbol) (list (symbol)) (symbol))))"
  );
  let mut parser = Parser::new();
  parser.set_language(&grammar::LANGUAGE.into()).unwrap();
  let fresh = parser.parse(source, None).unwrap();
  assert_eq!(fresh.root_node().to_sexp(), expected);
  let paused = parser.parse_with_options(
    &mut |offset, _| &source.as_bytes()[offset..],
    None,
    Some(
      ParseOptions::new().progress_callback(&mut |_| ControlFlow::Break(())),
    ),
  );
  assert!(paused.is_none());
  let resumed = parser.parse(source, None).unwrap();
  assert_eq!(resumed.root_node().to_sexp(), expected);
}

#[test]
fn parses_source_and_exposes_node_types_and_highlights() {
  let source = "; hello\n(list #x2a 'name)\n(looking-at \"a+\")\n";
  let language = grammar::LANGUAGE.into();
  let mut parser = Parser::new();
  parser.set_language(&language).unwrap();
  assert_eq!(language.name(), Some("elisp"));
  let tree = parser.parse(source, None).unwrap();
  let root = tree.root_node();
  assert_eq!(root.kind(), "source_file");
  assert_eq!(root.byte_range(), 0..source.len());
  assert!(!root.has_error());
  assert!(grammar::NODE_TYPES.contains("\"source_file\""));
  let query = Query::new(&language, grammar::HIGHLIGHTS_QUERY).unwrap();
  let mut cursor = QueryCursor::new();
  let mut captures = cursor.captures(&query, root, source.as_bytes());
  let mut highlights = Vec::new();
  while let Some((matched, index)) = captures.next() {
    let capture = matched.captures()[*index];
    let name = query.capture_names()[capture.index as usize];
    if matches!(name, "comment" | "operator") {
      highlights
        .push((name, capture.node.utf8_text(source.as_bytes()).unwrap()));
    }
  }
  assert_eq!(
    highlights,
    [("comment", ";"), ("comment", " hello"), ("operator", "+")]
  );
}
