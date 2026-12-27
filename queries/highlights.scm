[
  (symbol
    !part)
  (symbol_name
    !part)
] @string.special.symbol

(symbol
  (symbol_text) @string.special.symbol)

(symbol_name
  (symbol_text) @string.special.symbol)

(symbol_escape) @string.escape

[
  (t)
  (nil
    !part)
] @constant.builtin

(nil
  (symbol_text) @constant.builtin)

(keyword
  !part) @keyword

(keyword
  (symbol_text) @keyword)

(integer
  [
    (number_digits)
    "+"
    "-"
    "."
  ] @number)

(radix_integer
  [
    (number_digits)
    "+"
    "-"
  ] @number)

(radix_prefix
  !base) @number

(radix_prefix
  [
    "#"
    (number_digits)
    "r"
    "R"
  ] @number)

(bool_vector
  length: (number_digits) @number)

(float
  [
    (number_digits)
    (special_value)
    "+"
    "-"
    "."
    "e"
    "E"
  ] @number.float)

(character
  "?" @character)

(character_content) @character

(string_content) @string

(escape_sequence
  !value
  !name
  !digits) @string.escape

(escape_sequence
  [
    "\\"
    "\\x"
    "\\u"
    "\\U"
    "\\N"
    "\\H-"
    "\\A-"
    "\\s-"
    "\\C-"
    "\\M-"
    "\\S-"
    "\\^"
    "U+"
    "."
    "{"
    "}"
    (octal_digits)
  ] @string.escape)

[
  (hex_digits)
  (character_name)
  (escape_character)
] @string.escape

[
  (comment_marker)
  (comment_text)
  (skip_marker)
  (skip_count)
  (skipped_text)
  (skip_terminator)
] @comment

(label) @label

[
  "("
  ")"
  "["
  "]"
] @punctuation.bracket

"\"" @punctuation.delimiter

(list
  "." @punctuation.delimiter)

(object_definition
  [
    "#"
    "="
  ] @punctuation.special)

(object_reference
  "#" @punctuation.special)

(propertized_string
  .
  "#" @punctuation.special)

(function_object
  .
  "#" @punctuation.special)

[
  "'"
  "`"
  ","
  ",@"
  "#'"
  "#s"
  "#^"
  "#^^"
  "#:"
  "#_"
  "#&"
  (load_file_name)
] @punctuation.special
