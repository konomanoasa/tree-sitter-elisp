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

(defun_form
  head: (symbol) @keyword.function)

(defun_form
  name: [
    (_
      !prefix
      !part) @function
    (_
      part: (symbol_text) @function)
    (_
      name: (symbol_name
        !part) @function)
    (_
      name: (symbol_name
        (symbol_text) @function))
  ])

(defsubst_form
  head: (symbol) @keyword.function)

(defsubst_form
  name: [
    (_
      !prefix
      !part) @function
    (_
      part: (symbol_text) @function)
    (_
      name: (symbol_name
        !part) @function)
    (_
      name: (symbol_name
        (symbol_text) @function))
  ])

(defmacro_form
  head: (symbol) @keyword.function)

(defmacro_form
  name: [
    (_
      !prefix
      !part) @function.macro
    (_
      part: (symbol_text) @function.macro)
    (_
      name: (symbol_name
        !part) @function.macro)
    (_
      name: (symbol_name
        (symbol_text) @function.macro))
  ])

(lambda_form
  head: (symbol) @keyword.function)

(parameter_list
  marker: [
    (_
      !prefix
      !part) @keyword.modifier
    (_
      part: (symbol_text) @keyword.modifier)
    (_
      name: (symbol_name
        !part) @keyword.modifier)
    (_
      name: (symbol_name
        (symbol_text) @keyword.modifier))
  ])

(parameter_list
  parameter: [
    (_
      !prefix
      !part) @variable.parameter
    (_
      part: (symbol_text) @variable.parameter)
    (_
      name: (symbol_name
        !part) @variable.parameter)
    (_
      name: (symbol_name
        (symbol_text) @variable.parameter))
  ])

(parameter_list
  optional_parameter: [
    (_
      !prefix
      !part) @variable.parameter
    (_
      part: (symbol_text) @variable.parameter)
    (_
      name: (symbol_name
        !part) @variable.parameter)
    (_
      name: (symbol_name
        (symbol_text) @variable.parameter))
  ])

(parameter_list
  rest_parameter: [
    (_
      !prefix
      !part) @variable.parameter
    (_
      part: (symbol_text) @variable.parameter)
    (_
      name: (symbol_name
        !part) @variable.parameter)
    (_
      name: (symbol_name
        (symbol_text) @variable.parameter))
  ])

(defvar_form
  head: (symbol) @keyword)

(defvar_form
  name: [
    (_
      !prefix
      !part) @variable
    (_
      part: (symbol_text) @variable)
    (_
      name: (symbol_name
        !part) @variable)
    (_
      name: (symbol_name
        (symbol_text) @variable))
  ])

(defcustom_form
  head: (symbol) @keyword)

(defcustom_form
  name: [
    (_
      !prefix
      !part) @variable
    (_
      part: (symbol_text) @variable)
    (_
      name: (symbol_name
        !part) @variable)
    (_
      name: (symbol_name
        (symbol_text) @variable))
  ])

(defconst_form
  head: (symbol) @keyword)

(defconst_form
  name: [
    (_
      !prefix
      !part) @constant
    (_
      part: (symbol_text) @constant)
    (_
      name: (symbol_name
        !part) @constant)
    (_
      name: (symbol_name
        (symbol_text) @constant))
  ])

(binding_list
  name: [
    (_
      !prefix
      !part) @variable
    (_
      part: (symbol_text) @variable)
    (_
      name: (symbol_name
        !part) @variable)
    (_
      name: (symbol_name
        (symbol_text) @variable))
  ])

(binding
  name: [
    (_
      !prefix
      !part) @variable
    (_
      part: (symbol_text) @variable)
    (_
      name: (symbol_name
        !part) @variable)
    (_
      name: (symbol_name
        (symbol_text) @variable))
  ])

(let_form
  head: (symbol) @keyword)

(let_star_form
  head: (symbol) @keyword)

(function_form
  head: (symbol) @keyword)

(progn_form
  head: (symbol) @keyword)

(if_form
  head: (symbol) @keyword.conditional)

(cond_form
  head: (symbol) @keyword.conditional)

(while_form
  head: (symbol) @keyword.repeat)

(integer
  [
    (number_digits)
    "+"
    "-"
    "."
  ] @number)

(radix_integer
  [
    (radix_prefix
      !base)
    (number_digits)
    "+"
    "-"
  ] @number)

(radix_prefix
  [
    "#"
    (number_digits)
    "r"
    "R"
  ] @number)

(bool_vector
  length: (integer) @number)

(regexp_count
  (regexp_digits) @number)

(regexp_backreference
  (regexp_digit) @string.special.symbol)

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
  [
    "?"
    (character_content)
  ] @character)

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
    (hex_digits)
    (escape_character)
    (character_name)
  ] @string.escape)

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
  "#" @punctuation.special)

(object_reference
  "#" @punctuation.special)

(propertized_string
  "#" @punctuation.special)

(function_object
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
  "="
  (load_file_name)
] @punctuation.special

(regexp_character) @string.regexp

(regexp_operator) @operator

[
  (regexp_class_code)
  (regexp_letters)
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

(regexp_quoted_character
  (regexp_character) @string.escape)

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
