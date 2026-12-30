#include "../src/tree_sitter/parser.h"

#include <assert.h>
#include <string.h>

typedef struct {
  TSLexer lexer;
  const char *source;
  size_t length;
  size_t position;
  size_t end;
} Input;

static bool mock_eof(const TSLexer *lexer) {
  const Input *input = (const Input *)lexer;
  return input->position == input->length;
}

static void mock_advance(TSLexer *lexer, bool skip) {
  Input *input = (Input *)lexer;
  assert(!skip && !mock_eof(lexer));
  ++input->position;
  lexer->lookahead = (unsigned char)input->source[input->position];
}

static void mock_mark_end(TSLexer *lexer) {
  Input *input = (Input *)lexer;
  input->end = input->position;
}

static Input input_for(const char *source, size_t length) {
  return (Input){
    .lexer =
      {.lookahead = (unsigned char)*source,
        .advance = mock_advance,
        .mark_end = mock_mark_end,
        .eof = mock_eof},
    .source = source,
    .length = length,
    .end = SIZE_MAX,
  };
}

#include "../src/scanner.c"

static size_t
check_scan(const char *source, size_t length, enum Token token, int end) {
  Input input = input_for(source, length);
  bool valid[TOKEN_COUNT] = {[SYMBOL] = true};
  valid[token] = true;
  bool accepted =
    tree_sitter_elisp_external_scanner_scan(NULL, &input.lexer, valid);
  assert(accepted == (end >= 0));
  if (accepted) {
    assert(input.lexer.result_symbol == token);
    assert((input.end == SIZE_MAX ? input.position : input.end) == (size_t)end);
  }
  return input.position;
}

static void check_boundary_lookahead(void) {
  assert(check_scan("' \nx", 4, QUOTE_MARKER, 1) == 3);
  assert(check_scan("#' ;note\nx", 10, FUNCTION_QUOTE_MARKER, 2) == 9);
  assert(check_scan("` #!a\n#@1 b\x1f x", 14, BACKQUOTE_MARKER, 1) == 13);
  assert(check_scan(",@  x", 5, UNQUOTE_SPLICING_MARKER, 2) == 4);
  assert(check_scan("#[ x", 4, COLLECTION_MARKER, 1) == 3);
  assert(check_scan(" \0\xa0\xa1", 4, SPACE, 3) == 4);
  assert(check_scan("", 0, SPACE, -1) == 0);
  assert(check_scan("\n\xa1", 2, COMMENT_RUN_END, 0) == 2);
  assert(check_scan(" \xa0\xa1", 3, SYMBOL, -1) == 3);
  assert(check_scan("ab\xa0", 3, SYMBOL, -1) == 3);
  assert(check_scan("\\a\xa0", 3, SYMBOL_ESCAPE, 2) == 3);
  assert(check_scan("12\xa0", 3, NUMBER_DIGITS, 2) == 3);
  assert(check_scan("\xa0", 1, NUMBER_END, 0) == 1);
  assert(check_scan("#_\xa0", 3, LITERAL_PREFIX, -1) == 3);
  assert(check_scan("#:\x80", 3, UNINTERNED_PREFIX, 2) == 3);
  assert(check_scan("#^^[1\xa1", 6, SUB_CHAR_TABLE_MARKER, 3) == 4);
  assert(check_scan("#2=\t;a\n\xa0x", 9, LABEL_MARKER, 1) == 8);

  static const struct {
    const char *source;
    enum Token token;
    size_t end;
  } parts[] = {
    {"\xa0", SYMBOL_END, 0},
    {"ab\xa0", SYMBOL_TEXT, 2},
    {"\\a\xa0", SYMBOL_ESCAPE, 2},
  };
  for (size_t i = 0; i < sizeof(parts) / sizeof(parts[0]); ++i) {
    size_t length = strlen(parts[i].source);
    Input input = input_for(parts[i].source, length);
    const bool valid[TOKEN_COUNT] =
      {[SYMBOL_TEXT] = true, [SYMBOL_ESCAPE] = true, [SYMBOL_END] = true};
    assert(tree_sitter_elisp_external_scanner_scan(NULL, &input.lexer, valid));
    assert(input.lexer.result_symbol == parts[i].token);
    assert(input.end == parts[i].end && input.position == length);
  }
}

static void check_comment_run(void) {
  Input input = input_for("\n;a", 3);
  const bool valid[TOKEN_COUNT] = {
    [COMMENT_RUN_NEXT] = true,
    [COMMENT_RUN_END] = true
  };
  assert(tree_sitter_elisp_external_scanner_scan(NULL, &input.lexer, valid));
  assert(input.lexer.result_symbol == COMMENT_RUN_NEXT);
  assert(input.end == 0 && input.position == 1);
}

static void check_stateless_lifecycle(void) {
  void *scanner = tree_sitter_elisp_external_scanner_create();
  assert(scanner == NULL);
  char saved = 1;
  assert(tree_sitter_elisp_external_scanner_serialize(scanner, &saved) == 0);
  assert(saved == 1);
  tree_sitter_elisp_external_scanner_deserialize(scanner, &saved, 1);
  tree_sitter_elisp_external_scanner_destroy(scanner);
}

int main(void) {
  static const struct {
    const char *source;
    enum Token token;
    int end;
  } cases[] = {
    {"')", QUOTE_MARKER, -1},
    {"` ]", BACKQUOTE_MARKER, -1},
    {"#'\t\n)", FUNCTION_QUOTE_MARKER, -1},
    {",\xa0)", UNQUOTE_MARKER, -1},
    {"' ;a\n#!b\n#@2 c\x1f)", QUOTE_MARKER, -1},
    {"'#@00)", QUOTE_MARKER, 1},
    {"'#)", QUOTE_MARKER, 1},
    {",@]", UNQUOTE_SPLICING_MARKER, -1},
    {",@x", UNQUOTE_MARKER, -1},
    {", @", UNQUOTE_MARKER, 1},
    {".)", CLOSING_DOT, 1},
    {". ]", CLOSING_DOT, -1},
    {"?\\M-\\C-x.", CHARACTER_START, 1},
    {"?xa", CHARACTER_START, -1},
    {"\\u0041x", ESCAPE_START, 0},
    {"\\u041", ESCAPE_START, -1},
    {"#x+ff.", RADIX_PREFIX, 2},
    {"#016r+ff.", RADIX_MARKER, 1},
    {"1.2e-3 ", NUMBER_DIGITS, 1},
    {"12.e+INF ", NUMBER_DIGITS, 2},
    {"-10. ", NUMBER_MINUS, 1},
    {"+.5 ", NUMBER_PLUS, 1},
    {".5 ", NUMBER_POINT, 1},
    {"12abc ", NUMBER_DIGITS, -1},
    {"+2e- ", NUMBER_PLUS, -1},
    {"1+\\ 2 ", SYMBOL_TEXT, 2},
    {"&opt\\ional ", SYMBOL_TEXT, 4},
    {"\\&rest)", SYMBOL_ESCAPE, 2},
    {":a\\ ", KEYWORD_TEXT, 2},
    {"\\:a ", KEYWORD_ESCAPE, 2},
    {"ni\\l ", NIL_TEXT, 2},
    {"\\nil ", NIL_ESCAPE, 2},
    {"n\\ils ", SYMBOL_TEXT, 1},
    {"\\t ", SYMBOL_ESCAPE, -1},
    {"#2r2", RADIX_MARKER, -1},
    {"#12=(x)", LABEL_MARKER, 1},
    {"#12 =", LABEL_MARKER, -1},
    {"#(", COLLECTION_MARKER, 1},
    {"#[", COLLECTION_MARKER, 1},
    {"#(\n)", COLLECTION_MARKER, -1},
    {"#[]", COLLECTION_MARKER, -1},
    {"#[;a\n]", COLLECTION_MARKER, -1},
    {"#", COLLECTION_MARKER, -1},
    {"#s(", RECORD_MARKER, 2},
    {"#s( )", RECORD_MARKER, -1},
    {"#s#@0\x1f(", RECORD_MARKER, -1},
    {"#^[", CHAR_TABLE_MARKER, 2},
    {"#^[]", CHAR_TABLE_MARKER, -1},
    {"#^", CHAR_TABLE_MARKER, -1},
    {"#^^[", SUB_CHAR_TABLE_MARKER, 3},
    {"#^^[]", SUB_CHAR_TABLE_MARKER, -1},
    {"#^^ [", SUB_CHAR_TABLE_MARKER, -1},
    {"#&0001\"\"", BOOL_MARKER, 2},
    {"#&1 ;", BOOL_MARKER, -1},
    {";a", COMMENT_MARKER, 1},
    {"\n \xa0;a", COMMENT_GAP, 3},
    {"\nx", COMMENT_GAP, -1},
    {"\n;a", SPACE, -1},
    {"\n;a", COMMENT_RUN_END, -1},
    {"\n#!a", COMMENT_RUN_END, 0},
    {"", COMMENT_RUN_END, 0},
    {"#!a", COMMENT_MARKER, 2},
    {"#@1", SKIP_MARKER, 2},
    {"#@0a", SKIP_MARKER, 2},
    {"#@00a", SKIP_TO_END_MARKER, 4},
    {"#1=", LABEL_MARKER, 1},
    {"#1=)", LABEL_MARKER, -1},
    {"#1#)", LABEL_MARKER, 1},
  };
  for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); ++i)
    check_scan(
      cases[i].source,
      strlen(cases[i].source),
      cases[i].token,
      cases[i].end
    );
  check_scan("?\0", 2, CHARACTER_START, 1);
  check_scan("?", 1, CHARACTER_START, -1);
  check_scan("\\\0", 2, SCANNED_ESCAPE, 2);
  check_scan("\\", 1, SCANNED_ESCAPE, -1);
  check_boundary_lookahead();
  check_comment_run();
  check_stateless_lifecycle();
  return 0;
}
