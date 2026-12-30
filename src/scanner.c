#include "tree_sitter/parser.h"
#include "tokens.h"

#include <string.h>

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool has_character(TSLexer *lexer) {
  return lexer->lookahead >= 0 && !lexer->eof(lexer);
}

static bool take(TSLexer *lexer, int32_t c) {
  if (lexer->lookahead != c || lexer->eof(lexer)) return false;
  advance(lexer);
  return true;
}

static bool accept(TSLexer *lexer, const bool *valid, enum Token token) {
  lexer->result_symbol = (TSSymbol)token;
  return valid[token];
}

static int digit_value(int32_t c) {
  if (c >= '0' && c <= '9') return (int)(c - '0');
  if (c >= 'a' && c <= 'z') return (int)(c - 'a') + 10;
  if (c >= 'A' && c <= 'Z') return (int)(c - 'A') + 10;
  return 36;
}

static bool surrogate(int32_t c) {
  return c >= 0xd800 && c <= 0xdfff;
}

enum {
  INVALID_UNIT = -1,
  OTHER_CHARACTER = 0x110000,
  CHARACTER_MASK = (1 << 22) - 1,
  SHIFT_MODIFIER = 1 << 25,
  CONTROL_MODIFIER = 1 << 26,
  META_MODIFIER = 1 << 27
};

static int32_t hex_value(TSLexer *lexer, unsigned width, uint32_t limit) {
  uint32_t value = 0;
  unsigned count = 0;
  while ((!width || count < width) && digit_value(lexer->lookahead) < 16) {
    unsigned digit = (unsigned)digit_value(lexer->lookahead);
    if (value > (limit - digit) / 16) return INVALID_UNIT;
    value = value * 16 + digit;
    advance(lexer);
    ++count;
  }
  return count && (!width || count == width) ? (int32_t)value : INVALID_UNIT;
}

static int32_t named_value(TSLexer *lexer) {
  static const char *const ascii_names[] = {
    "NULL",
    "START OF HEADING",
    "START OF TEXT",
    "END OF TEXT",
    "END OF TRANSMISSION",
    "ENQUIRY",
    "ACKNOWLEDGE",
    "BELL (BEL)",
    "BACKSPACE",
    "CHARACTER TABULATION",
    "LINE FEED (LF)",
    "LINE TABULATION",
    "FORM FEED (FF)",
    "CARRIAGE RETURN (CR)",
    "SHIFT OUT",
    "SHIFT IN",
    "DATA LINK ESCAPE",
    "DEVICE CONTROL ONE",
    "DEVICE CONTROL TWO",
    "DEVICE CONTROL THREE",
    "DEVICE CONTROL FOUR",
    "NEGATIVE ACKNOWLEDGE",
    "SYNCHRONOUS IDLE",
    "END OF TRANSMISSION BLOCK",
    "CANCEL",
    "END OF MEDIUM",
    "SUBSTITUTE",
    "ESCAPE",
    "INFORMATION SEPARATOR FOUR",
    "INFORMATION SEPARATOR THREE",
    "INFORMATION SEPARATOR TWO",
    "INFORMATION SEPARATOR ONE",
    "SPACE",
    "EXCLAMATION MARK",
    "QUOTATION MARK",
    "NUMBER SIGN",
    "DOLLAR SIGN",
    "PERCENT SIGN",
    "AMPERSAND",
    "APOSTROPHE",
    "LEFT PARENTHESIS",
    "RIGHT PARENTHESIS",
    "ASTERISK",
    "PLUS SIGN",
    "COMMA",
    "HYPHEN-MINUS",
    "FULL STOP",
    "SOLIDUS",
    "DIGIT ZERO",
    "DIGIT ONE",
    "DIGIT TWO",
    "DIGIT THREE",
    "DIGIT FOUR",
    "DIGIT FIVE",
    "DIGIT SIX",
    "DIGIT SEVEN",
    "DIGIT EIGHT",
    "DIGIT NINE",
    "COLON",
    "SEMICOLON",
    "LESS-THAN SIGN",
    "EQUALS SIGN",
    "GREATER-THAN SIGN",
    "QUESTION MARK",
    "COMMERCIAL AT",
    "LATIN CAPITAL LETTER A",
    "LATIN CAPITAL LETTER B",
    "LATIN CAPITAL LETTER C",
    "LATIN CAPITAL LETTER D",
    "LATIN CAPITAL LETTER E",
    "LATIN CAPITAL LETTER F",
    "LATIN CAPITAL LETTER G",
    "LATIN CAPITAL LETTER H",
    "LATIN CAPITAL LETTER I",
    "LATIN CAPITAL LETTER J",
    "LATIN CAPITAL LETTER K",
    "LATIN CAPITAL LETTER L",
    "LATIN CAPITAL LETTER M",
    "LATIN CAPITAL LETTER N",
    "LATIN CAPITAL LETTER O",
    "LATIN CAPITAL LETTER P",
    "LATIN CAPITAL LETTER Q",
    "LATIN CAPITAL LETTER R",
    "LATIN CAPITAL LETTER S",
    "LATIN CAPITAL LETTER T",
    "LATIN CAPITAL LETTER U",
    "LATIN CAPITAL LETTER V",
    "LATIN CAPITAL LETTER W",
    "LATIN CAPITAL LETTER X",
    "LATIN CAPITAL LETTER Y",
    "LATIN CAPITAL LETTER Z",
    "LEFT SQUARE BRACKET",
    "REVERSE SOLIDUS",
    "RIGHT SQUARE BRACKET",
    "CIRCUMFLEX ACCENT",
    "LOW LINE",
    "GRAVE ACCENT",
    "LATIN SMALL LETTER A",
    "LATIN SMALL LETTER B",
    "LATIN SMALL LETTER C",
    "LATIN SMALL LETTER D",
    "LATIN SMALL LETTER E",
    "LATIN SMALL LETTER F",
    "LATIN SMALL LETTER G",
    "LATIN SMALL LETTER H",
    "LATIN SMALL LETTER I",
    "LATIN SMALL LETTER J",
    "LATIN SMALL LETTER K",
    "LATIN SMALL LETTER L",
    "LATIN SMALL LETTER M",
    "LATIN SMALL LETTER N",
    "LATIN SMALL LETTER O",
    "LATIN SMALL LETTER P",
    "LATIN SMALL LETTER Q",
    "LATIN SMALL LETTER R",
    "LATIN SMALL LETTER S",
    "LATIN SMALL LETTER T",
    "LATIN SMALL LETTER U",
    "LATIN SMALL LETTER V",
    "LATIN SMALL LETTER W",
    "LATIN SMALL LETTER X",
    "LATIN SMALL LETTER Y",
    "LATIN SMALL LETTER Z",
    "LEFT CURLY BRACKET",
    "VERTICAL LINE",
    "RIGHT CURLY BRACKET",
    "TILDE",
    "DELETE",
  };
  static const struct {
    const char *name;
    int32_t value;
  } ascii_aliases[] = {
    {"APOSTROPHE-QUOTE", '\''},
    {"OPENING PARENTHESIS", '('},
    {"CLOSING PARENTHESIS", ')'},
    {"PERIOD", '.'},
    {"SLASH", '/'},
    {"OPENING SQUARE BRACKET", '['},
    {"BACKSLASH", '\\'},
    {"CLOSING SQUARE BRACKET", ']'},
    {"SPACING CIRCUMFLEX", '^'},
    {"SPACING UNDERSCORE", '_'},
    {"SPACING GRAVE", '`'},
    {"OPENING CURLY BRACKET", '{'},
    {"VERTICAL BAR", '|'},
    {"CLOSING CURLY BRACKET", '}'},
  };
  if (!take(lexer, '{')) return INVALID_UNIT;
  char name[48];
  size_t length = 0;
  if (take(lexer, 'U')) {
    if (take(lexer, '+')) {
      int32_t value = hex_value(lexer, 0, 0x10ffff);
      if (value >= 0) take(lexer, '.');
      return take(lexer, '}') && !surrogate(value) ? value : INVALID_UNIT;
    }
    name[length++] = 'U';
  }
  bool space = false;
  while (!lexer->eof(lexer) && lexer->lookahead != '}') {
    int32_t c = lexer->lookahead;
    advance(lexer);
    if (c == ' ' || (c >= '\t' && c <= '\r')) {
      if (!length) return INVALID_UNIT;
      space = true;
      continue;
    }
    if (digit_value(c) == 36 && c != '-' && c != '(' && c != ')')
      return INVALID_UNIT;
    if (space && length < sizeof(name)) name[length++] = ' ';
    space = false;
    if (length < sizeof(name))
      name[length++] = (char)(c >= 'a' && c <= 'z' ? c - 'a' + 'A' : c);
  }
  if (!length || space || !take(lexer, '}')) return INVALID_UNIT;
  if (length < sizeof(name)) {
    name[length] = 0;
    for (size_t i = 0; i < sizeof(ascii_names) / sizeof(ascii_names[0]); ++i)
      if (!strcmp(name, ascii_names[i])) return (int32_t)i;
    for (
      size_t i = 0; i < sizeof(ascii_aliases) / sizeof(ascii_aliases[0]); ++i
    )
      if (!strcmp(name, ascii_aliases[i].name)) return ascii_aliases[i].value;
  }
  return OTHER_CHARACTER;
}

static bool
valid_string_character(int32_t value, int32_t modifiers, unsigned controls) {
  int32_t c = value & CHARACTER_MASK;
  modifiers |= value & ~CHARACTER_MASK;
  if (controls) {
    if (c == '?') c = 127;
    else if ((c >= '@' && c <= '_') || (c >= 'a' && c <= 'z')) c &= 31;
    else modifiers |= CONTROL_MODIFIER;
    if (controls > 1) modifiers |= CONTROL_MODIFIER;
  }
  if (modifiers & SHIFT_MODIFIER) {
    if (!(c >= 'a' && c <= 'z') && !(c >= 'A' && c <= 'Z')) return false;
    modifiers &= ~SHIFT_MODIFIER;
  }
  return !modifiers ||
    (modifiers == CONTROL_MODIFIER && c == ' ') ||
    (modifiers == META_MODIFIER && c < 128);
}

static int32_t
base_escape_value(TSLexer *lexer, int32_t c, bool character_escape) {
  switch (c) {
    case 'x':
      return hex_value(lexer, 0, 0xfffffff);
    case 'u':
      return hex_value(lexer, 4, 0x10ffff);
    case 'U':
      return hex_value(lexer, 8, 0x10ffff);
    case 'N':
      return named_value(lexer);
    case '\n':
      return character_escape ? INVALID_UNIT : c;
    case 'a':
      return 7;
    case 'b':
      return 8;
    case 't':
      return 9;
    case 'n':
      return 10;
    case 'v':
      return 11;
    case 'f':
      return 12;
    case 'r':
      return 13;
    case 'e':
      return 27;
    case 's':
      return 32;
    case 'd':
      return 127;
  }
  if (c < '0' || c > '7') return c;
  c -= '0';
  for (unsigned n = 1; n < 3 && digit_value(lexer->lookahead) < 8; ++n) {
    c = c * 8 + digit_value(lexer->lookahead);
    advance(lexer);
  }
  return c;
}

static int32_t take_scalar(TSLexer *lexer) {
  int32_t first = lexer->lookahead;
  advance(lexer);
  if (!surrogate(first)) return first;
  int32_t low = lexer->lookahead;
  if (first > 0xdbff || low < 0xdc00 || low > 0xdfff) return INVALID_UNIT;
  advance(lexer);
  return 0x10000 + ((first - 0xd800) << 10) + (low - 0xdc00);
}

static bool scan_escape(TSLexer *lexer, bool character) {
  unsigned controls = 0;
  int32_t modifiers = 0;
  while (!lexer->eof(lexer)) {
    int32_t c = take_scalar(lexer);
    bool character_escape = character || controls || modifiers;
    if (
      c == '^' ||
      c == 'C' ||
      c == 'M' ||
      c == 'S' ||
      c == 'H' ||
      c == 'A' ||
      (c == 's' && character_escape && lexer->lookahead == '-')
    ) {
      if (c != '^' && !take(lexer, '-')) return false;
      if (!character && (c == 'A' || c == 'H' || c == 's')) return false;
      if (c == '^' || c == 'C') ++controls;
      if (c == 'S') modifiers |= SHIFT_MODIFIER;
      if (c == 'M') modifiers |= META_MODIFIER;
      if (take(lexer, '\\')) continue;
      if (lexer->eof(lexer)) return false;
      c = take_scalar(lexer);
    } else {
      c = base_escape_value(lexer, c, character_escape);
    }
    return c >= 0 &&
      (character || valid_string_character(c, modifiers, controls));
  }
  return false;
}

static bool reader_delimiter(int32_t c) {
  return c <= ' ' ||
    c == '(' ||
    c == ')' ||
    c == '[' ||
    c == ']' ||
    c == '"' ||
    c == '\'' ||
    c == '`' ||
    c == ',' ||
    c == ';' ||
    c == '#';
}

static bool symbol_char(TSLexer *lexer) {
  return !reader_delimiter(lexer->lookahead) && lexer->lookahead != 0xa0;
}

static bool space_char(TSLexer *lexer) {
  return has_character(lexer) &&
    (lexer->lookahead <= ' ' || lexer->lookahead == 0xa0);
}

static bool read_boundary(TSLexer *lexer, bool found) {
  if (lexer->lookahead >= 0x80) take_scalar(lexer);
  return found;
}

static bool comment_ahead(TSLexer *lexer) {
  while (space_char(lexer)) advance(lexer);
  return lexer->lookahead == ';';
}

static bool space(TSLexer *lexer, const bool *valid) {
  enum Token token = comment_ahead(lexer) ? COMMENT_GAP : SPACE;
  lexer->mark_end(lexer);
  return read_boundary(lexer, accept(lexer, valid, token));
}

static bool comment_run_part(TSLexer *lexer, const bool *valid) {
  lexer->mark_end(lexer);
  enum Token token = comment_ahead(lexer) ? COMMENT_RUN_NEXT : COMMENT_RUN_END;
  return read_boundary(lexer, accept(lexer, valid, token));
}

static bool take_digits(TSLexer *lexer, int radix) {
  if (digit_value(lexer->lookahead) >= radix) return false;
  do {
    advance(lexer);
  } while (digit_value(lexer->lookahead) < radix);
  return true;
}

static bool number_ahead(TSLexer *lexer) {
  return lexer->lookahead == '.' ||
    lexer->lookahead == '+' ||
    lexer->lookahead == '-' ||
    digit_value(lexer->lookahead) < 10;
}

static bool number_start(TSLexer *lexer, bool *symbol) {
  enum Token first = take(lexer, '+') ? NUMBER_PLUS
    : take(lexer, '-')                ? NUMBER_MINUS
    : take(lexer, '.')                ? NUMBER_POINT
                                      : NUMBER_DIGITS;
  bool integer = first == NUMBER_DIGITS && take_digits(lexer, 10);
  lexer->mark_end(lexer);
  lexer->result_symbol = (TSSymbol)first;
  bool point = first == NUMBER_POINT;
  if (point) {
    if (lexer->lookahead == ')' || lexer->lookahead == ']') {
      lexer->result_symbol = CLOSING_DOT;
      return true;
    }
    *symbol = lexer->lookahead != '?';
  } else {
    if (!integer) integer = take_digits(lexer, 10);
    point = take(lexer, '.');
  }
  bool fraction = point && take_digits(lexer, 10);
  if (!integer && !fraction) return false;
  if (take(lexer, 'e') || take(lexer, 'E')) {
    bool positive = take(lexer, '+');
    if (!positive) take(lexer, '-');
    if (!take_digits(lexer, 10)) {
      if (!positive) return false;
      if (take(lexer, 'I')) {
        if (!take(lexer, 'N') || !take(lexer, 'F')) return false;
      } else if (!take(lexer, 'N') || !take(lexer, 'a') || !take(lexer, 'N'))
        return false;
    }
  }
  return !symbol_char(lexer);
}

static bool atom_end(TSLexer *lexer, enum Token end) {
  lexer->mark_end(lexer);
  lexer->result_symbol = (TSSymbol)end;
  return !symbol_char(lexer);
}

static bool symbol_part(TSLexer *lexer) {
  if (atom_end(lexer, SYMBOL_END)) return true;
  bool escaped = take(lexer, '\\');
  if (escaped && lexer->eof(lexer)) return true;
  do {
    if (take_scalar(lexer) < 0) return false;
  } while (!escaped && symbol_char(lexer) && lexer->lookahead != '\\');
  lexer->mark_end(lexer);
  lexer->result_symbol = escaped ? SYMBOL_ESCAPE : SYMBOL_TEXT;
  return true;
}

static bool symbol_name(TSLexer *lexer, const bool *valid) {
  if (!symbol_part(lexer)) return false;
  if (lexer->result_symbol == SYMBOL_TEXT && !symbol_char(lexer))
    lexer->result_symbol = SYMBOL_NAME;
  return valid[lexer->result_symbol];
}

static bool spells(TSLexer *lexer, const char *name) {
  while (symbol_char(lexer)) {
    take(lexer, '\\');
    if (!*name || !take(lexer, *name++)) return false;
  }
  return !*name;
}

static bool symbol_start(TSLexer *lexer, bool numeric) {
  if (!numeric && lexer->lookahead == '?') return false;
  bool text = numeric;
  bool keyword = !numeric && lexer->lookahead == ':';
  bool non_ascii = false;
  const char *nil = numeric ? NULL : "nil";
  while (symbol_char(lexer) && lexer->lookahead != '\\') {
    nil = nil && *nil == lexer->lookahead ? nil + 1 : NULL;
    non_ascii |= lexer->lookahead >= 0x80;
    text = true;
    if (take_scalar(lexer) < 0) return false;
  }
  lexer->mark_end(lexer);
  if (lexer->lookahead != '\\') {
    lexer->result_symbol = keyword ? KEYWORD : SYMBOL;
    return non_ascii;
  }
  if (!text) {
    advance(lexer);
    if (lexer->eof(lexer)) return false;
    int32_t c = take_scalar(lexer);
    if (c < 0 || (c == 't' && !symbol_char(lexer))) return false;
    keyword = c == ':';
    nil = c == 'n' ? nil + 1 : NULL;
    lexer->mark_end(lexer);
  }
  enum Token part = text ? SYMBOL_TEXT : SYMBOL_ESCAPE;
  if (keyword) part = text ? KEYWORD_TEXT : KEYWORD_ESCAPE;
  else if (nil && spells(lexer, nil)) part = text ? NIL_TEXT : NIL_ESCAPE;
  lexer->result_symbol = (TSSymbol)part;
  return true;
}

static bool character_start(TSLexer *lexer) {
  lexer->mark_end(lexer);
  if (lexer->eof(lexer)) return false;
  bool raw_blank = lexer->lookahead == ' ' || lexer->lookahead == '\t';
  if (take(lexer, '\\')) {
    if (!scan_escape(lexer, true)) return false;
  } else if (take_scalar(lexer) < 0) return false;
  lexer->result_symbol = CHARACTER_START;
  return raw_blank ||
    reader_delimiter(lexer->lookahead) ||
    lexer->lookahead == '.' ||
    lexer->lookahead == '?';
}

static bool character_part(TSLexer *lexer, const bool *valid) {
  bool escaped = take(lexer, '\\');
  if (lexer->eof(lexer)) return false;
  int32_t c = take_scalar(lexer);
  if (c < 0 || (escaped && c > ' ' && c < 0x80)) return false;
  if (escaped) return accept(lexer, valid, SCANNED_ESCAPE);
  return accept(lexer, valid, CHARACTER_CONTENT) ||
    accept(lexer, valid, ESCAPE_CHARACTER);
}

static bool take_text(TSLexer *lexer, int32_t end, int32_t other_end) {
  bool found = false;
  while (
    has_character(lexer) &&
    lexer->lookahead != end &&
    lexer->lookahead != other_end
  ) {
    if (surrogate(lexer->lookahead)) lexer->mark_end(lexer);
    if (take_scalar(lexer) < 0) return found;
    found = true;
  }
  lexer->mark_end(lexer);
  return found;
}

static bool string_part(TSLexer *lexer) {
  if (lexer->lookahead == '\\') {
    lexer->mark_end(lexer);
    advance(lexer);
    lexer->result_symbol = ESCAPE_START;
    return scan_escape(lexer, false);
  }
  lexer->result_symbol = STRING_CONTENT;
  return take_text(lexer, '"', '\\');
}

static int dispatch_number(TSLexer *lexer) {
  if (digit_value(lexer->lookahead) >= 10) return -1;
  int value = 0;
  do {
    if (value <= 36) value = value * 10 + lexer->lookahead - '0';
    advance(lexer);
  } while (digit_value(lexer->lookahead) < 10);
  return value;
}

static bool comment_part(TSLexer *lexer, const bool *valid) {
  if (lexer->eof(lexer) || lexer->lookahead == '\n')
    return accept(lexer, valid, COMMENT_END);
  return accept(lexer, valid, COMMENT_TEXT) && take_text(lexer, '\n', '\n');
}

static bool skip_part(TSLexer *lexer, const bool *valid) {
  if (lexer->eof(lexer)) return accept(lexer, valid, SKIP_EOF);
  if (accept(lexer, valid, REMAINING_TEXT))
    return take_text(lexer, OTHER_CHARACTER, OTHER_CHARACTER);
  if (valid[SKIP_COUNT] && digit_value(lexer->lookahead) < 10)
    return accept(
      lexer,
      valid,
      dispatch_number(lexer) > 0 ? POSITIVE_SKIP_COUNT : SKIP_COUNT
    );
  if (accept(lexer, valid, COUNTED_TEXT)) {
    if (take_scalar(lexer) < 0) return false;
    take_text(lexer, 0x1f, 0x1f);
    return true;
  }
  if (take(lexer, 0x1f)) return accept(lexer, valid, SKIP_TERMINATOR);
  return accept(lexer, valid, SKIPPED_TEXT) && take_text(lexer, 0x1f, 0x1f);
}

static int radix_prefix(TSLexer *lexer, int base) {
  if (base >= 0) {
    if (base >= 2 && base <= 36 && (take(lexer, 'r') || take(lexer, 'R')))
      return base;
  } else {
    if (take(lexer, 'b') || take(lexer, 'B')) return 2;
    if (take(lexer, 'o') || take(lexer, 'O')) return 8;
    if (take(lexer, 'x') || take(lexer, 'X')) return 16;
  }
  return 0;
}

static void skip_until(TSLexer *lexer, int32_t end) {
  while (has_character(lexer) && lexer->lookahead != end) advance(lexer);
}

static bool skip_data(TSLexer *lexer) {
  if (take(lexer, '0') && take(lexer, '0')) return false;
  if (dispatch_number(lexer) > 0 && has_character(lexer)) advance(lexer);
  skip_until(lexer, 0x1f);
  take(lexer, 0x1f);
  return true;
}

static bool value_ahead(TSLexer *lexer) {
  for (;;) {
    if (space_char(lexer)) advance(lexer);
    else if (take(lexer, ';')) skip_until(lexer, '\n');
    else if (!take(lexer, '#')) break;
    else if (take(lexer, '!')) skip_until(lexer, '\n');
    else if (!take(lexer, '@') || !skip_data(lexer)) return true;
  }
  return lexer->lookahead != ')' && lexer->lookahead != ']';
}

static bool
marker(TSLexer *lexer, const bool *valid, enum Token token, int32_t open) {
  lexer->mark_end(lexer);
  return accept(lexer, valid, token) &&
    (!open || take(lexer, open)) &&
    value_ahead(lexer);
}

static bool name_prefix(TSLexer *lexer, const bool *valid, enum Token token) {
  lexer->mark_end(lexer);
  return accept(lexer, valid, token) &&
    read_boundary(lexer, symbol_char(lexer));
}

static bool dispatch(TSLexer *lexer, const bool *valid) {
  if (take(lexer, '\'')) return marker(lexer, valid, FUNCTION_QUOTE_MARKER, 0);
  if (take(lexer, '!')) return accept(lexer, valid, COMMENT_MARKER);
  if (take(lexer, '@')) {
    lexer->mark_end(lexer);
    if (!take(lexer, '0') || !take(lexer, '0'))
      return accept(lexer, valid, SKIP_MARKER);
    lexer->mark_end(lexer);
    return accept(lexer, valid, SKIP_TO_END_MARKER);
  }
  if (lexer->lookahead == '(' || lexer->lookahead == '[')
    return marker(lexer, valid, COLLECTION_MARKER, lexer->lookahead);
  if (take(lexer, 's')) return marker(lexer, valid, RECORD_MARKER, '(');
  if (take(lexer, '^'))
    return marker(
      lexer,
      valid,
      take(lexer, '^') ? SUB_CHAR_TABLE_MARKER : CHAR_TABLE_MARKER,
      '['
    );
  if (take(lexer, ':')) return name_prefix(lexer, valid, UNINTERNED_PREFIX);
  if (take(lexer, '_')) return name_prefix(lexer, valid, LITERAL_PREFIX);
  if (take(lexer, '&')) {
    lexer->mark_end(lexer);
    take_digits(lexer, 10);
    return accept(lexer, valid, BOOL_MARKER) && lexer->lookahead == '"';
  }

  lexer->mark_end(lexer);
  int base = dispatch_number(lexer);
  if (base >= 0 && (lexer->lookahead == '=' || lexer->lookahead == '#'))
    return accept(lexer, valid, LABEL_MARKER) &&
      (!take(lexer, '=') || value_ahead(lexer));
  int radix = radix_prefix(lexer, base);
  if (base < 0) lexer->mark_end(lexer);
  if (!take(lexer, '+')) take(lexer, '-');
  return accept(lexer, valid, base < 0 ? RADIX_PREFIX : RADIX_MARKER) &&
    take_digits(lexer, radix) &&
    digit_value(lexer->lookahead) == 36;
}

bool tree_sitter_elisp_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  (void)payload;
  if (lexer->lookahead < 0) return false;
  if (!valid[CHARACTER_START]) {
    if (valid[SKIP_EOF]) return skip_part(lexer, valid);
    if (valid[COMMENT_END]) return comment_part(lexer, valid);
    if (valid[SCANNED_ESCAPE]) return character_part(lexer, valid);
    if (valid[ESCAPE_START]) return string_part(lexer);
    if (valid[SYMBOL_END]) return read_boundary(lexer, symbol_part(lexer));
    if (valid[NUMBER_END])
      return read_boundary(lexer, atom_end(lexer, NUMBER_END));
    if (valid[SYMBOL_NAME])
      return read_boundary(lexer, symbol_name(lexer, valid));
    if (valid[COMMENT_RUN_END] && lexer->lookahead != ';')
      return comment_run_part(lexer, valid);
  }
  if (space_char(lexer)) return space(lexer, valid);
  if (take(lexer, '\'')) return marker(lexer, valid, QUOTE_MARKER, 0);
  if (take(lexer, '`')) return marker(lexer, valid, BACKQUOTE_MARKER, 0);
  if (take(lexer, ','))
    return marker(
      lexer,
      valid,
      take(lexer, '@') ? UNQUOTE_SPLICING_MARKER : UNQUOTE_MARKER,
      0
    );
  if (take(lexer, ';')) return accept(lexer, valid, COMMENT_MARKER);
  if (take(lexer, '#')) {
    if ((valid[LABEL_END] || valid[TAIL_END]) && !valid[LABEL_MARKER]) {
      lexer->result_symbol = LABEL_END;
      return true;
    }
    return dispatch(lexer, valid);
  }
  if (valid[CHARACTER_START] && take(lexer, '?')) return character_start(lexer);
  if (!valid[SYMBOL]) return false;
  bool numeric = number_ahead(lexer);
  bool symbol = true;
  return read_boundary(
    lexer,
    (numeric && number_start(lexer, &symbol)) ||
      (symbol && symbol_start(lexer, numeric))
  );
}

void *tree_sitter_elisp_external_scanner_create(void) {
  return NULL;
}
void tree_sitter_elisp_external_scanner_destroy(void *payload) {
  (void)payload;
}

unsigned
tree_sitter_elisp_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}
void tree_sitter_elisp_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}
