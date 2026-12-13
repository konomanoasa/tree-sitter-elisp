[
  (symbol)
  (uninterned_symbol)
  (literal_symbol)
] @string.special.symbol

[
  (integer)
  (radix_integer)
] @number

(regexp_count
  (regexp_digit) @number)

(regexp_backreference
  (regexp_digit) @string.special.symbol)

(float) @number.float

(character) @character

(string_content) @string

(escape_sequence) @string.escape

[
  (comment)
  (skipped_data)
  (skip_to_end)
] @comment

(label) @label

[
  "("
  ")"
  "["
  "]"
  "#("
  "#s("
  "#["
  "#^["
  "#^^["
] @punctuation.bracket

"\"" @punctuation.delimiter

(list
  "." @punctuation.delimiter)

[
  "'"
  "`"
  ","
  ",@"
  "#'"
  "#"
  "#&"
  "="
  (load_file_name)
] @punctuation.special

(regexp_character) @string.regexp

(regexp_operator) @operator

[
  (regexp_class_code)
  (regexp_letter)
] @character.special

(regexp_wildcard
  "." @character.special)

(regexp_line_start
  "^" @operator)

(regexp_line_end
  "$" @operator)

(regexp_buffer_start
  "`" @operator)

(regexp_assertion
  [
    "_"
    (regexp_assertion_code)
  ] @operator)

(regexp_character_class
  code: (regexp_character) @character.special)

(regexp_bracket
  "^" @operator)

(regexp_range
  "-" @operator)

(regexp_alternation
  "|" @operator)

(regexp_interval
  [
    "{"
    "}"
  ] @punctuation.bracket)

(regexp_quantifier
  "?" @operator)

(regexp_interval
  "," @punctuation.delimiter)

(regexp_group
  "?" @punctuation.special)

(regexp_group
  ":" @punctuation.delimiter)

(regexp_named_class
  ":" @punctuation.delimiter)
