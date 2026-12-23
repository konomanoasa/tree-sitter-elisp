#include "../src/tree_sitter/parser.h"

#include <assert.h>
#include <string.h>

#ifdef TREE_SITTER_REUSE_ALLOCATOR
#include <stdlib.h>
void *(*ts_current_calloc)(size_t, size_t) = calloc;
void (*ts_current_free)(void *) = free;
#endif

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
  bool valid[TOKEN_COUNT] = {0};
  valid[token] = true;
  Scanner scanner = {0};
  bool accepted =
    tree_sitter_elisp_external_scanner_scan(&scanner, &input.lexer, valid);
  assert(accepted == (end >= 0));
  if (accepted) {
    assert(input.lexer.result_symbol == token);
    assert((input.end == SIZE_MAX ? input.position : input.end) == (size_t)end);
  }
  return input.position;
}

static void check_extra_lookahead(void) {
  assert(check_scan(";a\n;b", 5, COMMENT_MARKER, 1) == 2);
  assert(check_scan("#!b\n;c", 6, COMMENT_MARKER, 2) == 3);
  assert(check_scan("#@1\x1fx\x1f#@a", 9, SKIP_MARKER, 2) == 6);
  assert(check_scan("#@00abc", 7, SKIP_TO_END_MARKER, 4) == 4);
}

static void check_boundary_lookahead(void) {
  assert(check_scan(" \0\xa0\xa1", 4, SPACE, 3) == 4);
  assert(check_scan("", 0, SPACE, -1) == 0);
  assert(check_scan(" \xa0\xa1", 3, ESCAPED_SYMBOL_START, -1) == 3);
  assert(check_scan("ab\xa0", 3, ESCAPED_SYMBOL_START, -1) == 3);
  assert(check_scan("ab\xa0", 3, SYMBOL_TEXT, 2) == 3);
  assert(check_scan("12\xa0", 3, INTEGER_START, 0) == 3);
  assert(check_scan("#_\xa0", 3, LITERAL_PREFIX, -1) == 3);
  assert(check_scan("#:\x80", 3, UNINTERNED_PREFIX, 2) == 3);
  assert(check_scan("#^^[1\xa1", 6, SUB_CHAR_TABLE_MARKER, 3) == 3);

  Input input = input_for("\xa0", 1);
  Scanner scanner = {0};
  const bool valid[TOKEN_COUNT] = {[SYMBOL_TEXT] = true, [SYMBOL_END] = true};
  assert(
    tree_sitter_elisp_external_scanner_scan(&scanner, &input.lexer, valid)
  );
  assert(input.lexer.result_symbol == SYMBOL_END);
  assert(input.end == 0 && input.position == 1);
}

static void
check_extra_boundary(const char *source, enum Token end, size_t position) {
  Input input = input_for(source, strlen(source));
  Scanner scanner = {0};
  bool valid[TOKEN_COUNT] = {[SKIP_EOF] = end == SKIP_TERMINATOR};
  valid[end] = true;
  assert(
    tree_sitter_elisp_external_scanner_scan(&scanner, &input.lexer, valid)
  );
  assert(input.lexer.result_symbol == end && input.position == position);

  char saved[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
  unsigned length =
    tree_sitter_elisp_external_scanner_serialize(&scanner, saved);
  assert(length == 1);
  tree_sitter_elisp_external_scanner_deserialize(&scanner, NULL, 0);
  assert(!scanner.after_extra);
  tree_sitter_elisp_external_scanner_deserialize(&scanner, saved, length);
  const bool next[TOKEN_COUNT] = {[EXTRA_BOUNDARY] = true};
  assert(tree_sitter_elisp_external_scanner_scan(&scanner, &input.lexer, next));
  assert(
    input.lexer.result_symbol == EXTRA_BOUNDARY && input.position == position
  );
  assert(tree_sitter_elisp_external_scanner_serialize(&scanner, saved) == 0);
  assert(
    !tree_sitter_elisp_external_scanner_scan(&scanner, &input.lexer, next)
  );
}

int main(void) {
  static const struct {
    const char *source;
    enum Token token;
    int end;
  } cases[] = {
    {".)", CLOSING_DOT, 1},
    {". ]", CLOSING_DOT, -1},
    {"?\\M-\\C-x.", CHARACTER_START, 1},
    {"?xa", CHARACTER_START, -1},
    {"\\u0041x", ESCAPE_START, 0},
    {"\\u041", ESCAPE_START, -1},
    {"#x+ff.", RADIX_PREFIX, 2},
    {"#016r+ff.", RADIX_MARKER, 1},
    {"1.2e-3 ", SCIENTIFIC_START, 0},
    {"1.e+INF ", SCIENTIFIC_START, 0},
    {"-10. ", DOTTED_INTEGER_START, 0},
    {"12abc ", INTEGER_START, -1},
    {"+2e- ", FLOAT_START, -1},
    {"&opt\\ional ", ESCAPED_SYMBOL_START, 0},
    {"\\&rest)", ESCAPED_SYMBOL_START, 0},
    {"n\\il ", ESCAPED_NIL_START, 0},
    {"n\\ils ", ESCAPED_SYMBOL_START, 0},
    {"#2r2", RADIX_MARKER, -1},
    {"#12=(x)", LABEL_MARKER, 1},
    {"#12 =", LABEL_MARKER, -1},
    {"#(", COLLECTION_MARKER, 1},
    {"#[", COLLECTION_MARKER, 1},
    {"#", COLLECTION_MARKER, -1},
    {"#s(", RECORD_MARKER, 2},
    {"#s#@0\x1f(", RECORD_MARKER, -1},
    {"#^[", CHAR_TABLE_MARKER, 2},
    {"#^", CHAR_TABLE_MARKER, -1},
    {"#^^[", SUB_CHAR_TABLE_MARKER, 3},
    {"#^^ [", SUB_CHAR_TABLE_MARKER, -1},
    {"#&0001\"\"", BOOL_MARKER, 2},
    {"#&1 ;", BOOL_MARKER, -1},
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
  check_extra_lookahead();
  check_boundary_lookahead();
  check_extra_boundary("\n", COMMENT_END, 0);
  check_extra_boundary("\x1f;x", SKIP_TERMINATOR, 1);
  Input input = input_for("?", 1);
  const bool valid[TOKEN_COUNT] = {[CHARACTER_START] = true};
  char saved = 1;
  tree_sitter_elisp_external_scanner_deserialize(NULL, &saved, 1);
  assert(tree_sitter_elisp_external_scanner_serialize(NULL, &saved) == 0);
  assert(!tree_sitter_elisp_external_scanner_scan(NULL, &input.lexer, valid));
  tree_sitter_elisp_external_scanner_destroy(NULL);
  return 0;
}
