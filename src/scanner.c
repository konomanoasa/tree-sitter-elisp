#include "tree_sitter/alloc.h"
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

static int digit_value(int32_t c) {
  if (c >= '0' && c <= '9') return (int)(c - '0');
  if (c >= 'a' && c <= 'z') return (int)(c - 'a') + 10;
  if (c >= 'A' && c <= 'Z') return (int)(c - 'A') + 10;
  return 36;
}

enum {
  INVALID_UNIT = -1,
  SKIPPED_UNIT = -2,
  STRING_END = -3,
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
      if (!take(lexer, '}') || (value >= 0xd800 && value <= 0xdfff))
        return INVALID_UNIT;
      return value;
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

static int32_t
string_character(int32_t value, int32_t modifiers, unsigned controls) {
  int32_t c = value & CHARACTER_MASK;
  modifiers |= value & ~CHARACTER_MASK;
  if (controls) {
    if (c == '?') c = 127;
    else if ((c >= '@' && c <= '_') || (c >= 'a' && c <= 'z')) c &= 31;
    else modifiers |= CONTROL_MODIFIER;
    if (controls > 1) modifiers |= CONTROL_MODIFIER;
  }
  if (modifiers & SHIFT_MODIFIER) {
    if (c >= 'a' && c <= 'z') c -= 'a' - 'A';
    else if (c < 'A' || c > 'Z') return INVALID_UNIT;
    modifiers &= ~SHIFT_MODIFIER;
  }
  if (modifiers == CONTROL_MODIFIER && c == ' ') return 0;
  if (modifiers == META_MODIFIER && c < 128) return c + 128;
  return modifiers ? INVALID_UNIT : c;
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
      return character_escape ? INVALID_UNIT : SKIPPED_UNIT;
    case ' ':
      return character_escape ? ' ' : SKIPPED_UNIT;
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
  if (first < 0xd800 || first > 0xdbff) return first;
  int32_t low = lexer->lookahead;
  if (low < 0xdc00 || low > 0xdfff) return first;
  advance(lexer);
  return 0x10000 + ((first - 0xd800) << 10) + (low - 0xdc00);
}

static int32_t escape_value(TSLexer *lexer, bool character) {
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
      if (c != '^' && !take(lexer, '-')) return INVALID_UNIT;
      if (!character && (c == 'A' || c == 'H' || c == 's')) return INVALID_UNIT;
      if ((c == '^' || c == 'C') && controls < 2) ++controls;
      if (c == 'S') modifiers |= SHIFT_MODIFIER;
      if (c == 'M') modifiers |= META_MODIFIER;
      if (take(lexer, '\\')) continue;
      if (lexer->eof(lexer)) return INVALID_UNIT;
      c = take_scalar(lexer);
    } else {
      c = base_escape_value(lexer, c, character_escape);
    }
    if (c < 0 || character) return c;
    return string_character(c, modifiers, controls);
  }
  return INVALID_UNIT;
}

static int32_t string_unit(TSLexer *lexer) {
  if (lexer->eof(lexer) || lexer->lookahead == '"') return STRING_END;
  if (take(lexer, '\\')) return escape_value(lexer, false);
  return take_scalar(lexer);
}

static int32_t next_unit(TSLexer *lexer) {
  int32_t c;
  do {
    c = string_unit(lexer);
  } while (c == SKIPPED_UNIT);
  return c;
}

static bool interval_bounds(TSLexer *lexer) {
  unsigned minimum = 0, maximum = 0;
  int32_t c = next_unit(lexer);
  while (c >= '0' && c <= '9') {
    minimum = minimum * 10 + (unsigned)(c - '0');
    if (minimum > 65535) return false;
    c = next_unit(lexer);
  }
  if (c == ',') {
    c = next_unit(lexer);
    if (c >= '0' && c <= '9') {
      do {
        maximum = maximum * 10 + (unsigned)(c - '0');
        if (maximum > 65535) return false;
        c = next_unit(lexer);
      } while (c >= '0' && c <= '9');
      if (maximum < minimum) return false;
    }
  }
  return c == '\\' && next_unit(lexer) == '}';
}

static enum Token group_kind(TSLexer *lexer) {
  if (next_unit(lexer) != '?') return RX_SLASH_GROUP;
  int32_t c = next_unit(lexer);
  if (c == ':') return RX_SLASH_SPECIAL_GROUP;
  if (c < '1' || c > '9') return TOKEN_COUNT;
  do {
    c = next_unit(lexer);
  } while (c >= '0' && c <= '9');
  return c == ':' ? RX_SLASH_SPECIAL_GROUP : TOKEN_COUNT;
}

static enum Token slash_kind(TSLexer *lexer, const bool *valid) {
  int32_t code = next_unit(lexer);
  switch (code) {
    case '(':
      return group_kind(lexer);
    case ')':
      return RX_SLASH_CLOSE;
    case '|':
      return RX_SLASH_OR;
    case '{':
      if (!interval_bounds(lexer)) return TOKEN_COUNT;
      return valid[RX_SLASH_INTERVAL] ? RX_SLASH_INTERVAL : RX_SLASH_QUOTED;
    case '}':
      return valid[RX_SLASH_INTERVAL_END] ? RX_SLASH_INTERVAL_END
                                          : RX_SLASH_QUOTED;
    case 'w':
    case 'W':
      return RX_SLASH_WORD;
    case 'c':
    case 'C':
    case 's':
    case 'S':
      return RX_SLASH_SYNTAX;
    case 'b':
    case 'B':
    case '=':
    case '<':
    case '>':
    case '\'':
      return RX_SLASH_ASSERTION;
    case '`':
      return RX_SLASH_BUFFER_START;
    case '_':
      code = next_unit(lexer);
      return code == '<' || code == '>' ? RX_SLASH_SYMBOL_BOUNDARY
                                        : TOKEN_COUNT;
    default:
      if (code < 0) return TOKEN_COUNT;
      return code >= '1' && code <= '9' ? RX_SLASH_BACKREF : RX_SLASH_QUOTED;
  }
}

static bool at_branch_end(TSLexer *lexer) {
  int32_t next = next_unit(lexer);
  if (next == STRING_END) return true;
  if (next != '\\') return false;
  next = next_unit(lexer);
  return next == ')' || next == '|';
}

static enum Token bracket_class(TSLexer *lexer, bool *no_class_end) {
  static const char *const names[] = {
    "alnum",
    "alpha",
    "ascii",
    "blank",
    "cntrl",
    "digit",
    "graph",
    "lower",
    "multibyte",
    "nonascii",
    "print",
    "punct",
    "space",
    "unibyte",
    "upper",
    "word",
    "xdigit",
  };
  char name[10];
  size_t length = 0;
  int32_t c = next_unit(lexer);
  while (c >= 0) {
    int32_t next = next_unit(lexer);
    if (c == ':' && next == ']') {
      if (length == sizeof(name)) return TOKEN_COUNT;
      name[length] = 0;
      for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); ++i)
        if (!strcmp(name, names[i])) return RX_CLASS_OPEN;
      return TOKEN_COUNT;
    }
    if (length < sizeof(name))
      name[length++] = c >= 'a' && c <= 'z' ? (char)c : '?';
    c = next;
  }
  if (c == STRING_END) *no_class_end = true;
  return RX_SET_CHAR;
}

static bool scan_regexp(TSLexer *lexer, const bool *valid, bool *no_class_end) {
  bool escaped = lexer->lookahead == '\\';
  if (escaped) lexer->mark_end(lexer);
  int32_t c = string_unit(lexer);
  if (c == SKIPPED_UNIT) {
    lexer->mark_end(lexer);
    lexer->result_symbol = RX_SKIP;
    return valid[RX_SKIP];
  }
  if (c < 0) return false;
  if (!escaped) lexer->mark_end(lexer);

  enum Token kind = RX_LITERAL;
  if (valid[RX_CODE]) kind = RX_CODE;
  else if (c == ':' && valid[RX_COLON]) kind = RX_COLON;
  else if (c == '?' && valid[RX_QUESTION]) kind = RX_QUESTION;
  else if (c == ',' && valid[RX_COMMA]) kind = RX_COMMA;
  else if (c >= '0' && c <= '9' && valid[RX_DIGIT]) kind = RX_DIGIT;
  else if (c >= 'a' && c <= 'z' && valid[RX_LETTER]) kind = RX_LETTER;
  else if ((c == '<' || c == '>') && valid[RX_ANGLE]) kind = RX_ANGLE;
  else if (c == ']' && valid[RX_SET_CLOSE]) kind = RX_SET_CLOSE;
  else if (valid[RX_SET_CHAR]) {
    kind = RX_SET_CHAR;
    if (c == '^' && valid[RX_NEGATE]) kind = RX_NEGATE;
    else if (c == '-' && valid[RX_DASH] && next_unit(lexer) != ']')
      kind = RX_DASH;
    else if (
      c == '[' &&
      valid[RX_CLASS_OPEN] &&
      !*no_class_end &&
      next_unit(lexer) == ':'
    ) {
      kind = bracket_class(lexer, no_class_end);
      if (kind == TOKEN_COUNT) return false;
    }
  } else if (c == '\\') {
    kind = slash_kind(lexer, valid);
    if (kind == TOKEN_COUNT || !valid[kind]) return false;
    lexer->result_symbol = (TSSymbol)kind;
    return true;
  } else if (c == '[') kind = RX_SET_OPEN;
  else if (c == '.') kind = RX_ANY;
  else if (c == '^' && valid[RX_START]) kind = RX_START;
  else if (c == '$' && valid[RX_END] && at_branch_end(lexer)) kind = RX_END;
  else if (c == '?' && valid[RX_LAZY]) kind = RX_LAZY;
  else if ((c == '*' || c == '+' || c == '?') && valid[RX_OPERATOR])
    kind = RX_OPERATOR;

  if (!escaped && (kind == RX_DIGIT || kind == RX_LETTER)) {
    const int32_t first = kind == RX_DIGIT ? '0' : 'a';
    const int32_t last = kind == RX_DIGIT ? '9' : 'z';
    while (lexer->lookahead >= first && lexer->lookahead <= last)
      advance(lexer);
    lexer->mark_end(lexer);
  }
  // Each escaped token must follow its plain counterpart.
  lexer->result_symbol = (TSSymbol)(kind + (escaped ? 1 : 0));
  return valid[lexer->result_symbol];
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

// Tree-sitter may keep a token after an edit inside the multibyte character
// that decided its boundary, so the scanner reads that character whole.
static bool read_boundary(TSLexer *lexer, bool found) {
  if (lexer->lookahead >= 0x80) advance(lexer);
  return found;
}

static bool decimal_digits(TSLexer *lexer) {
  if (digit_value(lexer->lookahead) >= 10) return false;
  do {
    advance(lexer);
  } while (digit_value(lexer->lookahead) < 10);
  return true;
}

static enum Token number_kind(TSLexer *lexer, bool *symbol) {
  bool signed_value = take(lexer, '+') || take(lexer, '-');
  bool integer = decimal_digits(lexer);
  bool dot = take(lexer, '.');
  if (!signed_value && !integer && dot) {
    // The reader takes a leading dot before `?` as the dotted pair separator.
    if (lexer->lookahead == ')' || lexer->lookahead == ']') return CLOSING_DOT;
    *symbol = lexer->lookahead != '?' && symbol_char(lexer);
  }
  bool fraction = dot && decimal_digits(lexer);
  if (!integer && !fraction) return TOKEN_COUNT;
  bool exponent = take(lexer, 'e') || take(lexer, 'E');
  if (exponent) {
    bool positive = take(lexer, '+');
    if (!positive) take(lexer, '-');
    if (!decimal_digits(lexer)) {
      if (!positive) return TOKEN_COUNT;
      if (take(lexer, 'I')) {
        if (!take(lexer, 'N') || !take(lexer, 'F')) return TOKEN_COUNT;
      } else if (!take(lexer, 'N') || !take(lexer, 'a') || !take(lexer, 'N'))
        return TOKEN_COUNT;
    }
  }
  if (symbol_char(lexer)) return TOKEN_COUNT;
  return exponent ? SCIENTIFIC_START
    : fraction    ? FLOAT_START
    : dot         ? DOTTED_INTEGER_START
                  : INTEGER_START;
}

static bool number_start(TSLexer *lexer, const bool *valid, bool *symbol) {
  lexer->mark_end(lexer);
  enum Token kind = number_kind(lexer, symbol);
  if (kind == TOKEN_COUNT || !valid[kind]) return false;
  if (kind == CLOSING_DOT) lexer->mark_end(lexer);
  lexer->result_symbol = (TSSymbol)kind;
  return true;
}

static bool symbol_part(TSLexer *lexer, const bool *valid) {
  lexer->mark_end(lexer);
  if (!symbol_char(lexer)) {
    lexer->result_symbol = SYMBOL_END;
    return valid[SYMBOL_END];
  }
  if (take(lexer, '\\')) {
    if (lexer->lookahead < 0) return false;
    if (lexer->eof(lexer)) {
      lexer->result_symbol = SYMBOL_END;
      return valid[SYMBOL_END];
    }
    take_scalar(lexer);
    lexer->result_symbol = SYMBOL_ESCAPE;
  } else {
    do {
      advance(lexer);
    } while (symbol_char(lexer) && lexer->lookahead != '\\');
    lexer->result_symbol = SYMBOL_TEXT;
  }
  lexer->mark_end(lexer);
  return true;
}

static const char *match_next(const char *name, int32_t c) {
  return name && *name && *name == c ? name + 1 : NULL;
}

static bool
symbol_start(TSLexer *lexer, const bool *valid, bool prefixed, bool numeric) {
  if (!numeric) lexer->mark_end(lexer);
  // Without a reader prefix, `?` starts a character literal.
  if (!prefixed && !numeric && lexer->lookahead == '?') return false;
  bool escaped = false;
  bool keyword = false;
  const char *nil = !numeric && !prefixed ? "nil" : NULL;
  const char *optional = !numeric && valid[OPTIONAL_START] ? "&optional" : NULL;
  const char *rest = !numeric && valid[REST_START] ? "&rest" : NULL;
  bool first = true;
  while (symbol_char(lexer)) {
    if (take(lexer, '\\')) {
      if (lexer->eof(lexer)) {
        if (!prefixed || first) return false;
        escaped = true;
        break;
      }
      escaped = true;
    }
    if (first && !numeric) {
      keyword = lexer->lookahead == ':';
      if (escaped && !prefixed && lexer->lookahead == 't') {
        advance(lexer);
        if (!symbol_char(lexer)) return false;
        nil = NULL;
        break;
      }
    }
    nil = match_next(nil, lexer->lookahead);
    optional = match_next(optional, lexer->lookahead);
    rest = match_next(rest, lexer->lookahead);
    first = false;
    advance(lexer);
    if (escaped && !nil && !optional && !rest) break;
  }
  if ((optional && !*optional) || (rest && !*rest)) {
    lexer->result_symbol = optional ? OPTIONAL_START : REST_START;
    return true;
  }
  if (!escaped) {
    if (!prefixed || first) return false;
    lexer->mark_end(lexer);
    lexer->result_symbol = SYMBOL_NAME;
    return true;
  }
  enum Token kind = prefixed ? ESCAPED_NAME_START
    : keyword                ? ESCAPED_KEYWORD_START
    : nil && !*nil           ? ESCAPED_NIL_START
                             : ESCAPED_SYMBOL_START;
  lexer->result_symbol = (TSSymbol)kind;
  return valid[kind];
}

static bool in_string_content(TSLexer *lexer) {
  return has_character(lexer) &&
    lexer->lookahead != '"' &&
    lexer->lookahead != '\\';
}

static void skip_comment(TSLexer *lexer) {
  while (has_character(lexer) && lexer->lookahead != '\n') advance(lexer);
}

static bool comment_marker(TSLexer *lexer) {
  // Reading to the line end lets edits in the comment recheck the node before it.
  lexer->mark_end(lexer);
  skip_comment(lexer);
  lexer->result_symbol = COMMENT_MARKER;
  return true;
}

static int64_t decimal_value(TSLexer *lexer, int64_t limit) {
  int64_t value = 0;
  while (lexer->lookahead >= '0' && lexer->lookahead <= '9') {
    int digit = lexer->lookahead - '0';
    if (value > (limit - digit) / 10) return -1;
    value = value * 10 + digit;
    advance(lexer);
  }
  return value;
}

static void skip_text(TSLexer *lexer, bool positive_count) {
  if (positive_count && has_character(lexer)) advance(lexer);
  while (has_character(lexer) && lexer->lookahead != 0x1f) advance(lexer);
}

static enum Token skip_directive(TSLexer *lexer) {
  if (take(lexer, '0') && take(lexer, '0')) return SKIP_TO_END_MARKER;
  int64_t count = decimal_value(lexer, INT64_MAX);
  if (count < 0) return TOKEN_COUNT;
  skip_text(lexer, count > 0);
  take(lexer, 0x1f);
  return SKIP_MARKER;
}

static bool skip_part(TSLexer *lexer, const bool *valid) {
  if (lexer->eof(lexer)) {
    lexer->result_symbol = SKIP_EOF;
  } else if (valid[REMAINING_TEXT]) {
    while (has_character(lexer)) advance(lexer);
    lexer->result_symbol = REMAINING_TEXT;
  } else if (valid[SKIP_COUNT] && digit_value(lexer->lookahead) < 10) {
    int64_t count = decimal_value(lexer, INT64_MAX);
    if (count < 0) return false;
    lexer->result_symbol = count ? POSITIVE_SKIP_COUNT : SKIP_COUNT;
  } else if (
    !valid[COUNTED_TEXT] && valid[SKIP_TERMINATOR] && take(lexer, 0x1f)
  ) {
    lexer->result_symbol = SKIP_TERMINATOR;
  } else {
    if (!valid[SKIPPED_TEXT] && !valid[COUNTED_TEXT]) return false;
    skip_text(lexer, valid[COUNTED_TEXT]);
    lexer->result_symbol = valid[COUNTED_TEXT] ? COUNTED_TEXT : SKIPPED_TEXT;
  }
  return true;
}

static unsigned radix_prefix(TSLexer *lexer, int64_t base) {
  if (base >= 0) {
    if (base >= 2 && base <= 36 && (take(lexer, 'r') || take(lexer, 'R')))
      return (unsigned)base;
  } else {
    if (take(lexer, 'b') || take(lexer, 'B')) return 2;
    if (take(lexer, 'o') || take(lexer, 'O')) return 8;
    if (take(lexer, 'x') || take(lexer, 'X')) return 16;
  }
  return 0;
}

// The let fallback may reinterpret a binding as a form. Check only the
// outer slot shape, leaving the syntax of each initializer to the grammar.
enum BindingUnit {
  BINDING_END,
  BINDING_NAME,
  BINDING_ATOM,
  BINDING_PREFIX,
  BINDING_OPEN,
  BINDING_CLOSE,
  BINDING_DOT,
};

static void skip_symbol(TSLexer *lexer) {
  while (symbol_char(lexer)) {
    if (take(lexer, '\\') && lexer->eof(lexer)) break;
    advance(lexer);
  }
}

static enum BindingUnit binding_unit(TSLexer *lexer, bool name) {
  for (;;) {
    while (space_char(lexer)) advance(lexer);
    if (!has_character(lexer)) return BINDING_END;
    if (take(lexer, ';')) {
      skip_comment(lexer);
      continue;
    }
    if (take(lexer, '(')) return BINDING_OPEN;
    if (take(lexer, '[')) return name ? BINDING_END : BINDING_OPEN;
    if (take(lexer, ')') || take(lexer, ']')) return BINDING_CLOSE;
    if (take(lexer, '\'') || take(lexer, '`')) return BINDING_PREFIX;
    if (take(lexer, ',')) {
      take(lexer, '@');
      return BINDING_PREFIX;
    }
    if (take(lexer, '?')) {
      if (lexer->eof(lexer)) return BINDING_END;
      if (take(lexer, '\\')) escape_value(lexer, true);
      else take_scalar(lexer);
      return BINDING_ATOM;
    }
    if (take(lexer, '"')) {
      while (!lexer->eof(lexer) && lexer->lookahead != '"') string_unit(lexer);
      if (!take(lexer, '"')) return BINDING_END;
      return BINDING_ATOM;
    }
    if (take(lexer, '#')) {
      if (take(lexer, '!')) {
        skip_comment(lexer);
        continue;
      }
      if (take(lexer, '@')) {
        if (skip_directive(lexer) != SKIP_MARKER) return BINDING_END;
        continue;
      }
      if (take(lexer, '#')) return BINDING_NAME;
      if (take(lexer, ':') || take(lexer, '_')) {
        skip_symbol(lexer);
        return BINDING_NAME;
      }
      if (take(lexer, '$')) return BINDING_ATOM;
      if (take(lexer, '\'')) return BINDING_PREFIX;
      if (take(lexer, '&')) {
        decimal_digits(lexer);
        return BINDING_PREFIX;
      }
      if (take(lexer, '^')) {
        take(lexer, '^');
        return BINDING_PREFIX;
      }
      if (
        take(lexer, 's') || lexer->lookahead == '(' || lexer->lookahead == '['
      )
        return BINDING_PREFIX;
      if (decimal_digits(lexer)) {
        if (take(lexer, '=')) return BINDING_PREFIX;
        if (take(lexer, '#')) return BINDING_ATOM;
      }
      if (!symbol_char(lexer)) return BINDING_END;
      advance(lexer);
      if (!take(lexer, '-')) take(lexer, '+');
      while (digit_value(lexer->lookahead) < 36) advance(lexer);
      return BINDING_ATOM;
    }
    if (
      lexer->lookahead == '.' ||
      (name &&
        (digit_value(lexer->lookahead) < 10 ||
          lexer->lookahead == '+' ||
          lexer->lookahead == '-'))
    ) {
      bool symbol = true;
      enum Token kind = number_kind(lexer, &symbol);
      if (kind == CLOSING_DOT) return BINDING_NAME;
      if (kind != TOKEN_COUNT) return BINDING_ATOM;
      if (!symbol) return BINDING_DOT;
    }
    skip_symbol(lexer);
    return BINDING_NAME;
  }
}

static bool binding_list_ahead(TSLexer *lexer) {
  advance(lexer);
  for (;;) {
    enum BindingUnit item = binding_unit(lexer, true);
    if (item == BINDING_CLOSE) return true;
    if (item == BINDING_NAME) continue;
    if (item != BINDING_OPEN || binding_unit(lexer, true) != BINDING_NAME)
      return false;
    enum BindingUnit value = binding_unit(lexer, false);
    if (value == BINDING_CLOSE) continue;
    while (value == BINDING_PREFIX) value = binding_unit(lexer, false);
    if (value == BINDING_END || value == BINDING_DOT) return false;
    unsigned depth = value == BINDING_OPEN;
    while (depth) {
      enum BindingUnit unit = binding_unit(lexer, false);
      if (unit == BINDING_END) return false;
      if (unit == BINDING_OPEN) depth++;
      if (unit == BINDING_CLOSE) depth--;
    }
    if (binding_unit(lexer, false) != BINDING_CLOSE) return false;
  }
}

static enum Token subtable_open(TSLexer *lexer) {
  unsigned radix = 10;
  bool prefixed = false;
  for (;;) {
    while (space_char(lexer)) advance(lexer);
    if (take(lexer, ';')) {
      skip_comment(lexer);
      continue;
    }
    if (!take(lexer, '#')) break;
    if (take(lexer, '!')) {
      skip_comment(lexer);
      continue;
    }
    if (take(lexer, '@')) {
      enum Token kind = skip_directive(lexer);
      if (kind == SKIP_TO_END_MARKER) return SUBTABLE_OTHER;
      if (kind == TOKEN_COUNT) return TOKEN_COUNT;
      continue;
    }
    int64_t base =
      digit_value(lexer->lookahead) < 10 ? decimal_value(lexer, INT64_MAX) : -1;
    radix = radix_prefix(lexer, base);
    if (!radix) return SUBTABLE_OTHER;
    prefixed = true;
    break;
  }

  bool negative = take(lexer, '-');
  if (!negative) take(lexer, '+');
  if ((unsigned)digit_value(lexer->lookahead) >= radix) return SUBTABLE_OTHER;
  unsigned depth = 0;
  do {
    if (depth <= 3)
      depth = depth * radix + (unsigned)digit_value(lexer->lookahead);
    advance(lexer);
  } while ((unsigned)digit_value(lexer->lookahead) < radix);
  if (!prefixed) {
    take(lexer, '.');
    if (symbol_char(lexer)) return SUBTABLE_OTHER;
  }
  if (negative || depth < 1 || depth > 3) return TOKEN_COUNT;
  return (enum Token)(SUBTABLE_1 + depth - 1);
}

static bool dispatch(TSLexer *lexer, const bool *valid) {
  static const int64_t most_positive_fixnum = (INT64_C(1) << 61) - 1;
  if (valid[COMMENT_MARKER] && take(lexer, '!')) return comment_marker(lexer);
  if (take(lexer, '@')) {
    lexer->mark_end(lexer);
    enum Token kind = skip_directive(lexer);
    if (kind == TOKEN_COUNT || !valid[kind]) return false;
    if (kind == SKIP_TO_END_MARKER) lexer->mark_end(lexer);
    lexer->result_symbol = (TSSymbol)kind;
    return true;
  }
  if (lexer->lookahead == '(' || lexer->lookahead == '[') {
    lexer->result_symbol = COLLECTION_MARKER;
    return valid[COLLECTION_MARKER];
  }
  if (take(lexer, 's')) {
    lexer->result_symbol = RECORD_MARKER;
    return valid[RECORD_MARKER] && lexer->lookahead == '(';
  }
  if (take(lexer, '^')) {
    if (lexer->lookahead == '[') {
      lexer->result_symbol = CHAR_TABLE_MARKER;
      return valid[CHAR_TABLE_MARKER];
    }
    if (!valid[SUBTABLE_OTHER] || !take(lexer, '^')) return false;
    lexer->mark_end(lexer);
    if (!take(lexer, '[')) return false;
    enum Token kind = subtable_open(lexer);
    lexer->result_symbol = (TSSymbol)kind;
    return read_boundary(lexer, kind != TOKEN_COUNT && valid[kind]);
  }
  if (lexer->lookahead == ':' || lexer->lookahead == '_') {
    enum Token prefix =
      lexer->lookahead == ':' ? UNINTERNED_PREFIX : LITERAL_PREFIX;
    if (!valid[prefix]) return false;
    advance(lexer);
    lexer->mark_end(lexer);
    lexer->result_symbol = (TSSymbol)prefix;
    return read_boundary(lexer, symbol_char(lexer));
  }
  if (take(lexer, '&')) {
    if (!valid[BOOL_MARKER]) return false;
    lexer->mark_end(lexer);
    if (decimal_value(lexer, most_positive_fixnum) < 0) return false;
    lexer->result_symbol = BOOL_MARKER;
    return lexer->lookahead == '"';
  }

  int64_t base = -1;
  if (digit_value(lexer->lookahead) < 10) {
    lexer->mark_end(lexer);
    base = decimal_value(lexer, most_positive_fixnum);
    if (base < 0) return false;
    if (lexer->lookahead == '=' || lexer->lookahead == '#') {
      lexer->result_symbol = LABEL_MARKER;
      return valid[LABEL_MARKER];
    }
  }
  unsigned radix = radix_prefix(lexer, base);
  enum Token prefix = base < 0 ? RADIX_PREFIX : RADIX_MARKER;
  if (!radix || !valid[prefix]) return false;
  if (prefix == RADIX_PREFIX) lexer->mark_end(lexer);
  if (lexer->lookahead == '+' || lexer->lookahead == '-') advance(lexer);
  if ((unsigned)digit_value(lexer->lookahead) >= radix) return false;
  do {
    advance(lexer);
  } while ((unsigned)digit_value(lexer->lookahead) < radix);
  lexer->result_symbol = (TSSymbol)prefix;
  return digit_value(lexer->lookahead) == 36;
}

typedef struct {
  uint32_t depth;
  bool argument_template;
  bool no_class_end;
  bool after_extra;
} Scanner;

static bool
template_marker(Scanner *scanner, TSLexer *lexer, const bool *valid) {
  if (valid[END_BACKQUOTE] && valid[END_UNQUOTE]) return false;
  if (valid[END_BACKQUOTE] && scanner->depth) {
    if (!--scanner->depth) scanner->argument_template = false;
    lexer->result_symbol = END_BACKQUOTE;
    return true;
  }
  if (valid[END_UNQUOTE] || valid[END_ARGUMENT_UNQUOTE]) {
    // At depth zero the grammar remembers the enclosing template.
    if (!scanner->depth)
      scanner->argument_template = valid[END_ARGUMENT_UNQUOTE];
    ++scanner->depth;
    lexer->result_symbol =
      valid[END_ARGUMENT_UNQUOTE] ? END_ARGUMENT_UNQUOTE : END_UNQUOTE;
    return true;
  }
  if (valid[OPEN_BACKQUOTE] || valid[ARGUMENT_BACKQUOTE]) {
    scanner->argument_template = valid[ARGUMENT_BACKQUOTE];
    ++scanner->depth;
    lexer->result_symbol =
      valid[ARGUMENT_BACKQUOTE] ? ARGUMENT_BACKQUOTE : OPEN_BACKQUOTE;
    return true;
  }
  if (valid[NESTED_BACKQUOTE] && scanner->depth && take(lexer, '`')) {
    ++scanner->depth;
    lexer->result_symbol = NESTED_BACKQUOTE;
    return true;
  }
  if (scanner->depth && valid[OPEN_UNQUOTE] && take(lexer, ',')) {
    bool splice = take(lexer, '@');
    if (--scanner->depth) {
      lexer->result_symbol = splice ? NESTED_SPLICE : NESTED_UNQUOTE;
    } else if (scanner->argument_template) {
      scanner->argument_template = false;
      lexer->result_symbol = splice ? ARGUMENT_SPLICE : ARGUMENT_UNQUOTE;
    } else {
      lexer->result_symbol = splice ? OPEN_SPLICE : OPEN_UNQUOTE;
    }
    return true;
  }
  return false;
}

bool tree_sitter_elisp_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  if (!payload) return false;
  Scanner *scanner = payload;
  // A separate extra lets edits after a comment or skipped data recheck the form head.
  if (scanner->after_extra && valid[EXTRA_BOUNDARY]) {
    scanner->after_extra = false;
    lexer->result_symbol = EXTRA_BOUNDARY;
    return true;
  }
  if (!(valid[RESOLVE_LIST] && valid[AFTER_LIST])) {
    if (valid[BEFORE_LIST] && lexer->lookahead == '(') {
      lexer->result_symbol = BEFORE_LIST;
      return true;
    }
    if (valid[RESOLVE_LIST] || valid[AFTER_LIST]) {
      lexer->result_symbol = valid[RESOLVE_LIST] ? RESOLVE_LIST : AFTER_LIST;
      return true;
    }
  }
  if (valid[BINDINGS_AHEAD] && !valid[AFTER_LIST] && lexer->lookahead == '(') {
    lexer->mark_end(lexer);
    if (!binding_list_ahead(lexer)) return false;
    lexer->result_symbol = BINDINGS_AHEAD;
    return true;
  }
  if (template_marker(scanner, lexer, valid)) return true;
  if (lexer->lookahead < 0) return false;
  if (valid[STRING_QUOTE] && take(lexer, '"')) {
    scanner->no_class_end = false;
    lexer->result_symbol = STRING_QUOTE;
    return true;
  }
  // Only continue a token where no form starts; recovery marks all valid.
  if (!valid[CHARACTER_START]) {
    if (valid[SKIP_EOF]) {
      if (!skip_part(lexer, valid)) return false;
      scanner->after_extra = lexer->result_symbol == SKIP_TERMINATOR;
      return true;
    }
    if (valid[COMMENT_END]) {
      if (lexer->eof(lexer) || lexer->lookahead == '\n') {
        scanner->after_extra = lexer->lookahead == '\n';
        lexer->result_symbol = COMMENT_END;
        return true;
      }
      if (!valid[COMMENT_TEXT]) return false;
      skip_comment(lexer);
      lexer->result_symbol = COMMENT_TEXT;
      return true;
    }
    if (valid[SCANNED_ESCAPE] && take(lexer, '\\')) {
      // The generated lexer reads EOF as NUL and may split a UTF-16 pair.
      if (lexer->eof(lexer)) return false;
      if (!lexer->lookahead) advance(lexer);
      else if (take_scalar(lexer) <= 0xffff) return false;
      lexer->result_symbol = SCANNED_ESCAPE;
      return true;
    }
    if (valid[CHARACTER_CONTENT] || valid[ESCAPE_CHARACTER]) {
      if (lexer->eof(lexer) || lexer->lookahead == '\\') return false;
      take_scalar(lexer);
      lexer->result_symbol =
        valid[CHARACTER_CONTENT] ? CHARACTER_CONTENT : ESCAPE_CHARACTER;
      return true;
    }
    if (valid[SYMBOL_TEXT])
      return read_boundary(lexer, symbol_part(lexer, valid));
    if (valid[SYMBOL_NAME])
      return read_boundary(lexer, symbol_start(lexer, valid, true, false));
    for (unsigned i = RX_SKIP; i < TOKEN_COUNT; ++i)
      if (valid[i]) return scan_regexp(lexer, valid, &scanner->no_class_end);
    if (valid[STRING_CONTENT] && in_string_content(lexer)) {
      do {
        advance(lexer);
      } while (in_string_content(lexer));
      lexer->result_symbol = STRING_CONTENT;
      return true;
    }
  }
  if (valid[COMMENT_MARKER] && take(lexer, ';')) return comment_marker(lexer);
  if (take(lexer, '#')) {
    if ((valid[LABEL_END] || valid[TAIL_END]) && !valid[LABEL_MARKER]) {
      lexer->result_symbol = LABEL_END;
      return true;
    }
    return dispatch(lexer, valid);
  }
  if (
    (valid[INTEGER_START] ||
      valid[FLOAT_START] ||
      valid[CLOSING_DOT] ||
      valid[DOTTED_INTEGER_START] ||
      valid[SCIENTIFIC_START]) &&
    (lexer->lookahead == '.' ||
      lexer->lookahead == '+' ||
      lexer->lookahead == '-' ||
      digit_value(lexer->lookahead) < 10)
  ) {
    bool symbol = true;
    return read_boundary(
      lexer,
      number_start(lexer, valid, &symbol) ||
        (symbol &&
          valid[ESCAPED_SYMBOL_START] &&
          symbol_start(lexer, valid, false, true))
    );
  }
  if (valid[CHARACTER_START] && take(lexer, '?')) {
    lexer->mark_end(lexer);
    if (lexer->eof(lexer)) return false;
    bool raw_blank = lexer->lookahead == ' ' || lexer->lookahead == '\t';
    if (take(lexer, '\\')) {
      if (escape_value(lexer, true) < 0) return false;
    } else {
      take_scalar(lexer);
    }
    lexer->result_symbol = CHARACTER_START;
    return raw_blank ||
      reader_delimiter(lexer->lookahead) ||
      lexer->lookahead == '.' ||
      lexer->lookahead == '?';
  }
  if (valid[ESCAPE_START] && lexer->lookahead == '\\') {
    lexer->mark_end(lexer);
    advance(lexer);
    if (escape_value(lexer, false) == INVALID_UNIT) return false;
    lexer->result_symbol = ESCAPE_START;
    return true;
  }
  if (space_char(lexer)) {
    while (space_char(lexer)) advance(lexer);
    lexer->mark_end(lexer);
    lexer->result_symbol = SPACE;
    return read_boundary(lexer, valid[SPACE]);
  }
  if (
    !valid[ESCAPED_SYMBOL_START] &&
    !valid[ESCAPED_KEYWORD_START] &&
    !valid[ESCAPED_NIL_START] &&
    !valid[OPTIONAL_START] &&
    !valid[REST_START]
  )
    return false;
  return read_boundary(lexer, symbol_start(lexer, valid, false, false));
}

void *tree_sitter_elisp_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}
void tree_sitter_elisp_external_scanner_destroy(void *payload) {
  ts_free(payload);
}

enum { NO_CLASS_END = 1, AFTER_EXTRA = 2 };

unsigned
tree_sitter_elisp_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *scanner = payload;
  if (!scanner) return 0;
  const char flags = (scanner->no_class_end ? NO_CLASS_END : 0) |
    (scanner->after_extra ? AFTER_EXTRA : 0);
  if (!scanner->depth && !flags) return 0;
  buffer[0] = flags;
  if (!scanner->depth) return 1;
  buffer[1] = scanner->argument_template;
  memcpy(buffer + 2, &scanner->depth, sizeof(scanner->depth));
  return 2 + sizeof(scanner->depth);
}
void tree_sitter_elisp_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  if (!payload) return;
  Scanner *scanner = payload;
  scanner->no_class_end = length && (buffer[0] & NO_CLASS_END);
  scanner->after_extra = length && (buffer[0] & AFTER_EXTRA);
  scanner->depth = 0;
  scanner->argument_template = false;
  if (length == 2 + sizeof(scanner->depth)) {
    scanner->argument_template = buffer[1];
    memcpy(&scanner->depth, buffer + 2, sizeof(scanner->depth));
  }
}
