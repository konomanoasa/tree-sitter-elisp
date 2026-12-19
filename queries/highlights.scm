[
  (symbol)
  (uninterned_symbol)
  (literal_symbol)
] @string.special.symbol

[
  (t)
  (nil)
] @constant.builtin

(keyword) @keyword

(defun_form
  head: (symbol) @keyword.function
  name: (_) @function)

(defsubst_form
  head: (symbol) @keyword.function
  name: (_) @function)

(defmacro_form
  head: (symbol) @keyword.function
  name: (_) @function.macro)

(lambda_form
  head: (symbol) @keyword.function)

(parameter_list
  marker: (symbol) @keyword.modifier)

(parameter_list
  parameter: (_) @variable.parameter)

(parameter_list
  optional_parameter: (_) @variable.parameter)

(parameter_list
  rest_parameter: (_) @variable.parameter)

(defvar_form
  head: (symbol) @keyword
  name: (_) @variable)

(defcustom_form
  head: (symbol) @keyword
  name: (_) @variable)

(defconst_form
  head: (symbol) @keyword
  name: (_) @constant)

(binding_list
  name: (_) @variable)

(binding
  name: (_) @variable)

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
