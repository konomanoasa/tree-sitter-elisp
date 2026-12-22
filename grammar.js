const delimiters = String.raw`()\[\]"'\x60,;#\\`;
const symbolUnit = (exclude = "") =>
  String.raw`(?:[\x21-\x7f&&[^${delimiters}${exclude}]]|\\[\x01-\x7f])`;
const symbolPattern = new RustRegex(
  `(?:${symbolUnit(".?")}|\\.${symbolUnit("?")})${symbolUnit()}*`,
);
const keywordPattern = new RustRegex(String.raw`\\?:${symbolUnit()}*`);
const symbolThroughBackslash = seq(optional(choice(".", symbolPattern)), "\\");
const integerPattern = /[+-]?[0-9]+\.?/;
const floatPattern =
  /[+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)[eE](?:[+-]?[0-9]+|\+(?:INF|NaN))|[0-9]*\.[0-9]+)/;
const modifiedEscape = ($, nested, extra) =>
  seq(
    choice(
      ...["\\C-", "\\M-", "\\S-", "\\^", ...extra].map((x) =>
        token.immediate(x),
      ),
    ),
    field("value", choice(nested, $.escape_character)),
  );
const sign = () => optional(choice(token.immediate("+"), token.immediate("-")));
const prefix = (marker, value) => seq(marker, field("value", value));
const template = ($, start) =>
  seq("`", start, field("value", $._form), $._end_backquote);
function comma($, marker, outer, argument, nested) {
  return choice(
    prefix(marker, $._form),
    seq(prefix(alias(argument, marker), $._argument), $._end_argument_unquote),
    seq(
      choice(
        prefix(alias(outer, marker), $._expression),
        prefix(alias(nested, marker), $._form),
      ),
      $._end_unquote,
    ),
  );
}
const copies = (count, rule) => seq(...Array(count).fill(rule));
const definition = ($, value) =>
  seq(
    alias($._label_marker, "#"),
    field("label", $.label),
    token.immediate("="),
    field("value", value),
  );

const symbolName = ($) =>
  field("name", choice($.symbol_name, alias($._escaped_name, $.symbol_name)));

const prefixedName = ($, spelling, marker) =>
  choice(
    field("prefix", spelling),
    seq(field("prefix", alias(marker, spelling)), symbolName($)),
  );

const stringLiteral = ($, open) =>
  seq(
    open,
    repeat(choice($.string_content, seq($._escape_start, $._escape_body))),
    token.immediate('"'),
  );

const stringValue = ($) => choice($.string, $.propertized_string);
const headerList = ($, name, args) =>
  prec.dynamic(1, seq("(", alias(name, $.symbol), args, ")"));
const functionBody = ($, declare, interactive) => {
  const doc = field("documentation", $._documentation);
  const declaration = field("declaration", alias($._declaration, $.list));
  const command = field("interactive", alias($._interactive, $.list));
  const body = repeat1(field("body", $._expression));
  const header =
    declare && interactive
      ? choice(seq(declaration, optional(command)), command)
      : declare
        ? declaration
        : command;
  return choice(
    body,
    seq(doc, body),
    seq(optional(doc), header, optional(body)),
  );
};

const functionDefinition =
  (kind) =>
  ({ $, role, expression, candidate }) => {
    const parameters = candidate
      ? alias($._parameter_names, $.list)
      : $.parameter_list;
    const signature = role(
      "parameters",
      choice(parameters, $._nil, $._rejected_symbol),
    );
    return seq(
      kind === "lambda" ? signature : seq(role("name", $._name), signature),
      candidate ? repeat(expression) : optional($[`_${kind}_body`]),
    );
  };
const variableDefinition =
  (optionalValue) =>
  ({ $, role, expression }) => {
    const value = seq(
      role("value", expression),
      optional(role("documentation", $._argument)),
    );
    return seq(role("name", $._name), optionalValue ? optional(value) : value);
  };

function letForm({ $, role, expression, candidate }) {
  const bindings = candidate
    ? alias($._possible_bindings, $.list)
    : $.binding_list;
  return seq(
    choice(
      seq($._bindings_ahead, role("bindings", bindings)),
      role("bindings", $._nil),
    ),
    repeat(role("body", expression)),
  );
}

const binding = ($, role, expression) =>
  seq("(", role("name", $._name), optional(role("value", expression)), ")");

const forms = {
  if: ({ role, expression }) =>
    seq(
      role("condition", expression),
      role("then", expression),
      repeat(role("else", expression)),
    ),
  cond: ({ $, role, candidate }) =>
    optional(
      seq(
        $._clauses_ahead,
        repeat1(
          role(
            "clause",
            candidate ? alias($._possible_clause, $.list) : $.cond_clause,
          ),
        ),
      ),
    ),
  while: ({ role, expression }) =>
    seq(role("condition", expression), repeat(role("body", expression))),
  progn: ({ role, expression }) => repeat(role("body", expression)),
  let: letForm,
  "let*": letForm,
  defun: functionDefinition("function"),
  defsubst: functionDefinition("function"),
  defmacro: functionDefinition("macro"),
  lambda: functionDefinition("lambda"),
  function: ({ $, role, candidate }) =>
    role(
      "value",
      choice($._name, candidate ? $.lambda_or_list : $.lambda_form),
    ),
  defvar: variableDefinition(true),
  defconst: variableDefinition(false),
  defcustom: ({ $, role, expression }) =>
    seq(
      role("name", $._name),
      role("value", expression),
      role("documentation", $._argument),
      repeat(
        seq(role("option", $._keyword), role("option_value", $._argument)),
      ),
    ),
};

const parameterMarker = ($, start, literal) =>
  choice(
    seq(start, choice($.symbol, alias($._escaped_symbol, $.symbol))),
    alias(literal, $.literal_symbol),
  );

const literalMarker = ($, start) =>
  seq(field("prefix", alias($._literal_prefix, "#_")), start, symbolName($));

function parameters($, role) {
  return seq(
    "(",
    repeat(role("parameter", $._name)),
    optional(
      seq(
        role("marker", $._optional_marker),
        repeat(
          role("optional_parameter", choice($._name, $._rejected_optional)),
        ),
      ),
    ),
    optional(
      seq(
        role("marker", $._rest_marker),
        role(
          "rest_parameter",
          choice($._name, $._rejected_optional, $._rejected_rest),
        ),
      ),
    ),
    ")",
  );
}

const formType = (name, suffix) =>
  `${name === "let*" ? "let_star" : name}_${suffix}`;

const sequenceForms = ["if", "while", "progn"];
const formRules = {};
const formConflicts = [];
const unclassified = (_, rule) => rule;
for (const [name, contents] of Object.entries(forms)) {
  for (const candidate of [false, true]) {
    const rule = formType(name, candidate ? "or_list" : "form");
    const sequence = sequenceForms.includes(name);
    if (!sequence || !candidate) {
      formConflicts.push(($) => [
        sequence ? $._sequence_head : $._form_head,
        $[rule],
      ]);
    }
    formRules[rule] = ($) => {
      const role = candidate ? unclassified : field;
      return prec.dynamic(
        candidate ? 0 : 1,
        seq(
          "(",
          role("head", alias(name, $.symbol)),
          contents({
            $,
            role,
            expression: candidate ? $._argument : $._expression,
            candidate,
          }),
          ")",
        ),
      );
    };
  }
}

const nonList = ($, suffix) =>
  choice(
    $._literal,
    alias(suffix === "form" ? $._template : $._argument_template, $.backquote),
    alias(
      suffix === "form" ? $._function_quote : $._argument_quote,
      $.function_quote,
    ),
    alias(
      suffix === "form" ? $._expression_definition : $._argument_definition,
      $.object_definition,
    ),
  );

function application($, candidate) {
  const head = candidate
    ? $._argument
    : choice($._non_lambda_argument, $.lambda_form);
  const args = repeat($._argument);
  const tail = listTail($, $._form);
  const items = choice(
    seq(choice($._form_head, head), args),
    seq($._data_head, repeat($._form)),
  );
  const sequence = candidate
    ? choice(
        seq(alias("if", $.symbol), optional($._argument), optional(tail)),
        seq(alias("while", $.symbol), optional(tail)),
        ...sequenceForms.map((name) =>
          seq(
            alias(name, $.symbol),
            forms[name]({ role: unclassified, expression: $._argument }),
            tail,
          ),
        ),
      )
    : seq($._sequence_head, args, optional(tail));
  return seq("(", optional(choice(seq(items, optional(tail)), sequence)), ")");
}

const listTail = ($, value) =>
  seq(".", field("tail", value), optional($._tail_end));

function propertyList($, parity) {
  const evenTail = listTail($, $._properties);
  const oddTail = listTail($, $._odd_property_tail);
  const items = choice(
    seq($._even_property_items, parity === 0 ? optional(evenTail) : oddTail),
    seq($._odd_property_items, parity === 1 ? optional(evenTail) : oddTail),
  );
  return seq("(", parity === 0 ? optional(items) : items, ")");
}

export default grammar({
  name: "elisp",
  inline: ($) => [$._non_list_form, $._literal],
  conflicts: ($) => [
    ...formConflicts.map((rule) => rule($)),
    [$._data_head, $._declaration],
    [$._data_head, $._interactive],
    [$._documentation, $._expression],
  ],
  extras: ($) => [$._space, $.comment, $.skipped_data, $._extra_boundary],
  externals: ($) => [
    $._closing_dot,
    $._tail_end,
    $._character_start,
    $.character_content,
    $.escape_character,
    $._escape_start,
    $._scanned_escape,
    $.radix_prefix,
    $._radix_marker,
    $._integer_start,
    $._dotted_integer_start,
    $._float_start,
    $._scientific_start,
    $._label_marker,
    $._label_end,
    $._bool_marker,
    $._collection_marker,
    $._record_marker,
    $._char_table_marker,
    $._subtable_1,
    $._subtable_2,
    $._subtable_3,
    $._subtable_other,
    $.symbol,
    $.keyword,
    $._escaped_symbol_start,
    $._escaped_keyword_start,
    $._escaped_nil_start,
    $._escaped_name_start,
    $._optional_start,
    $._rest_start,
    $.symbol_text,
    $.symbol_escape,
    $._symbol_end,
    $._uninterned_prefix,
    $._literal_prefix,
    $.symbol_name,
    $.string_content,
    $.comment_marker,
    $.comment_text,
    $._comment_end,
    $.skip_marker,
    $._skip_to_end_marker,
    $.skip_count,
    $._positive_skip_count,
    $.skipped_text,
    $._counted_text,
    $._remaining_text,
    $.skip_terminator,
    $._skip_eof,
    $._extra_boundary,
    $._space,
    $._clauses_ahead,
    $._bindings_ahead,
    $._before_list,
    $._resolve_list,
    $._after_list,
    $._open_backquote,
    $._argument_backquote,
    $._nested_backquote,
    $._open_unquote,
    $._argument_unquote,
    $._nested_unquote,
    $._open_splice,
    $._argument_splice,
    $._nested_splice,
    $._end_backquote,
    $._end_unquote,
    $._end_argument_unquote,
  ],

  rules: {
    source_file: ($) => repeat(choice($._expression, $._top_level_list)),
    _top_level_list: ($) =>
      seq($._before_list, $._resolved_list, $._after_list),
    _resolved_list: ($) => seq($._expression, $._resolve_list),
    _expression: ($) =>
      choice(
        nonList($, "form"),
        alias($._application, $.list),
        ...Object.keys(forms).map((name) => $[formType(name, "form")]),
      ),
    _template: ($) => template($, $._open_backquote),
    _argument_template: ($) => template($, $._argument_backquote),
    _non_lambda_argument: ($) =>
      choice(
        nonList($, "or_list"),
        alias($._possible_application, $.list),
        ...Object.keys(forms)
          .filter((name) => name !== "lambda")
          .map((name) => $[formType(name, "or_list")]),
      ),
    _argument: ($) => choice($._non_lambda_argument, $.lambda_or_list),
    _application: ($) => application($, false),
    _possible_application: ($) => application($, true),
    _sequence_head: ($) =>
      choice(...sequenceForms.map((name) => alias(name, $.symbol))),
    _form_head: ($) =>
      prec.dynamic(
        -1,
        choice(
          ...Object.keys(forms)
            .filter((name) => !sequenceForms.includes(name))
            .map((name) => alias(name, $.symbol)),
        ),
      ),
    _data_head: ($) =>
      choice(
        ...["quote", "declare", "interactive"].map((name) =>
          alias(name, $.symbol),
        ),
      ),
    ...formRules,
    cond_clause: ($) =>
      seq(
        "(",
        field("condition", $._expression),
        repeat(field("body", $._expression)),
        ")",
      ),
    _possible_clause: ($) => seq("(", repeat1($._argument), ")"),
    binding_list: ($) =>
      seq("(", repeat(choice(field("name", $._name), $.binding)), ")"),
    binding: ($) => binding($, field, $._expression),
    _possible_bindings: ($) =>
      seq(
        "(",
        repeat(choice($._name, alias($._possible_binding, $.list))),
        ")",
      ),
    _possible_binding: ($) => binding($, unclassified, $._argument),
    _function_quote: ($) => prefix("#'", choice($._form, $.lambda_form)),
    _argument_quote: ($) => prefix("#'", choice($._form, $.lambda_or_list)),
    _parameter_names: ($) => parameters($, unclassified),
    parameter_list: ($) => parameters($, field),
    _optional_marker: ($) =>
      parameterMarker($, $._optional_start, $._literal_optional),
    _rest_marker: ($) => parameterMarker($, $._rest_start, $._literal_rest),
    _literal_optional: ($) => literalMarker($, $._optional_start),
    _literal_rest: ($) => literalMarker($, $._rest_start),
    _function_body: ($) => functionBody($, true, true),
    _macro_body: ($) => functionBody($, true, false),
    _lambda_body: ($) => functionBody($, false, true),
    _documentation: ($) => prec.dynamic(1, stringValue($)),
    _declaration: ($) => headerList($, "declare", repeat($._form)),
    _interactive: ($) =>
      headerList(
        $,
        "interactive",
        optional(seq($._expression, repeat($._form))),
      ),
    comment: ($) =>
      seq($.comment_marker, optional($.comment_text), $._comment_end),
    skipped_data: ($) =>
      seq(
        $.skip_marker,
        choice(
          seq(
            optional(field("count", $.skip_count)),
            optional(field("body", $.skipped_text)),
          ),
          seq(
            field("count", alias($._positive_skip_count, $.skip_count)),
            optional(field("body", alias($._counted_text, $.skipped_text))),
          ),
        ),
        choice($.skip_terminator, $._skip_eof),
      ),
    skip_to_end: ($) =>
      seq(
        alias($._skip_to_end_marker, $.skip_marker),
        optional(field("body", alias($._remaining_text, $.skipped_text))),
        $._skip_eof,
      ),
    character: ($) =>
      seq(
        alias($._character_start, "?"),
        choice($.character_content, $._character_escape),
      ),
    _character_escape: ($) =>
      choice($._plain_escape, alias($._modified_character, $.escape_sequence)),
    _modified_character: ($) =>
      modifiedEscape($, $._character_escape, ["\\A-", "\\H-", "\\s-"]),
    _escape_body: ($) => choice($._plain_escape, $.escape_sequence),
    _plain_escape: ($) =>
      choice(
        alias(
          token.immediate(seq("\\", /[!-/8-BD-LO-RTV-\]_-tv-wy-\x7f]/)),
          $.escape_sequence,
        ),
        alias($._scanned_escape, $.escape_sequence),
        alias($._numeric_or_named_escape, $.escape_sequence),
      ),
    escape_sequence: ($) => modifiedEscape($, $._escape_body, []),
    _numeric_or_named_escape: ($) =>
      choice(
        seq(token.immediate("\\"), field("digits", $.octal_digits)),
        seq(token.immediate("\\x"), field("digits", $.hex_digits)),
        seq(
          token.immediate("\\u"),
          field(
            "digits",
            alias(token.immediate(/[0-9A-Fa-f]{4}/), $.hex_digits),
          ),
        ),
        seq(
          token.immediate("\\U"),
          field(
            "digits",
            alias(token.immediate(/[0-9A-Fa-f]{8}/), $.hex_digits),
          ),
        ),
        seq(
          token.immediate("\\N"),
          field("opening", token.immediate("{")),
          choice(
            field("name", $.character_name),
            seq(
              token.immediate("U+"),
              field("digits", $.hex_digits),
              optional(token.immediate(".")),
            ),
          ),
          field("closing", token.immediate("}")),
        ),
      ),
    octal_digits: () => token.immediate(/[0-7]{1,3}/),
    hex_digits: () => token.immediate(/[0-9a-fA-F]+/),
    character_name: () => token.immediate(/[A-Za-z0-9 \t\n\v\f\r()-]+/),
    _form: ($) => choice($._non_list_form, $.list, $.object_definition),
    _name: ($) => choice($._symbol, $._rejected_number),
    _rejected_number: ($) =>
      seq(alias($._number_spelling, $.symbol), $._unmatchable),
    _rejected_symbol: ($) =>
      seq(alias($._symbol_spelling, $.nil), $._unmatchable),
    _rejected_optional: ($) => seq($._optional_marker, $._unmatchable),
    _rejected_rest: ($) => seq($._rest_marker, $._unmatchable),
    _symbol: ($) =>
      choice(
        $.symbol,
        alias($._escaped_symbol, $.symbol),
        $.uninterned_symbol,
        $.literal_symbol,
        alias("##", $.symbol),
        alias($._closing_dot, $.symbol),
        $.t,
        $._nil,
        $._keyword,
      ),
    uninterned_symbol: ($) => prefixedName($, "#:", $._uninterned_prefix),
    literal_symbol: ($) => prefixedName($, "#_", $._literal_prefix),
    _keyword: ($) => choice($.keyword, alias($._escaped_keyword, $.keyword)),
    _nil: ($) => choice($.nil, alias($._escaped_nil, $.nil)),
    _escaped_symbol: ($) => seq($._escaped_symbol_start, $._symbol_parts),
    _escaped_keyword: ($) => seq($._escaped_keyword_start, $._symbol_parts),
    _escaped_nil: ($) => seq($._escaped_nil_start, $._symbol_parts),
    _escaped_name: ($) => seq($._escaped_name_start, $._symbol_parts),
    _symbol_parts: ($) =>
      seq(
        repeat1(field("part", choice($.symbol_text, $.symbol_escape))),
        $._symbol_end,
      ),
    _non_list_form: ($) => choice($._literal, $.function_quote),
    _literal: ($) =>
      choice(
        $.integer,
        $.radix_integer,
        $._symbol,
        $.object_reference,
        $.propertized_string,
        $.record,
        $.bool_vector,
        $.char_table,
        $.sub_char_table,
        $.function_object,
        $.load_file_name,
        $.skip_to_end,
        $.float,
        $.character,
        $.string,
        $.vector,
        $.quote,
        $.backquote,
        $.unquote,
        $.unquote_splicing,
      ),
    list: ($) =>
      seq(
        "(",
        optional(
          seq(
            choice($._form, $._form_head, $._sequence_head, $._data_head),
            repeat($._form),
            optional(listTail($, $._form)),
          ),
        ),
        ")",
      ),
    vector: ($) => seq("[", repeat($._form), "]"),
    quote: ($) => prefix("'", $._form),
    backquote: ($) =>
      choice(
        prefix("`", $._form),
        seq(prefix(alias($._nested_backquote, "`"), $._form), $._end_backquote),
      ),
    unquote: ($) =>
      comma($, ",", $._open_unquote, $._argument_unquote, $._nested_unquote),
    unquote_splicing: ($) =>
      comma($, ",@", $._open_splice, $._argument_splice, $._nested_splice),
    function_quote: ($) => prefix("#'", $._form),
    load_file_name: () => "#$",
    object_definition: ($) => definition($, $._form),
    _expression_definition: ($) => definition($, $._expression),
    _argument_definition: ($) => definition($, $._argument),
    _string_definition: ($) => definition($, $._string_value),
    object_reference: ($) =>
      seq(
        alias($._label_marker, "#"),
        field("label", $.label),
        alias($._label_end, "#"),
      ),
    label: () => token.immediate(/[0-9]+/),
    record: ($) =>
      seq(
        alias($._record_marker, "#s"),
        token.immediate("("),
        field("type", $._form),
        repeat($._form),
        ")",
      ),
    propertized_string: ($) =>
      seq(
        alias($._collection_marker, "#"),
        token.immediate("("),
        field("text", $._string_value),
        repeat($.text_property),
        ")",
      ),
    _string_value: ($) =>
      choice(
        $.string,
        $.propertized_string,
        alias($._string_definition, $.object_definition),
        $.object_reference,
      ),
    text_property: ($) =>
      seq(
        field("start", $._form),
        field("end", $._form),
        field("properties", $._properties),
      ),
    _properties: ($) =>
      choice(
        $._non_list_form,
        alias($._even_property_list, $.list),
        alias($._property_definition, $.object_definition),
      ),
    _property_definition: ($) => definition($, $._properties),
    _even_property_items: ($) => repeat1(seq($._form, $._form)),
    _odd_property_items: ($) => seq(optional($._even_property_items), $._form),
    _even_property_list: ($) => propertyList($, 0),
    _odd_property_list: ($) => propertyList($, 1),
    _odd_property_tail: ($) =>
      choice(
        alias($._odd_property_list, $.list),
        $.object_reference,
        alias($._odd_tail_definition, $.object_definition),
      ),
    _odd_tail_definition: ($) => definition($, $._odd_property_tail),
    bool_vector: ($) =>
      seq(
        alias($._bool_marker, "#&"),
        optional(field("length", alias(token.immediate(/[0-9]+/), $.integer))),
        field("data", alias($._adjacent_string, $.string)),
      ),
    _adjacent_string: ($) => stringLiteral($, token.immediate('"')),
    _table_slots_16: ($) => copies(16, $._form),
    char_table: ($) =>
      seq(
        alias($._char_table_marker, "#^"),
        token.immediate("["),
        copies(4, $._form),
        copies(4, $._table_slots_16),
        repeat($._form),
        "]",
      ),
    sub_char_table: ($) => {
      const slots16 = $._table_slots_16;
      const slots32 = copies(2, slots16);
      const slots128 = copies(8, slots16);
      const table = (open, slots) =>
        seq(
          alias(open, "#^^"),
          token.immediate("["),
          field("depth", $._form),
          field("minimum", $._form),
          slots,
          "]",
        );
      return choice(
        table($._subtable_1, slots16),
        table($._subtable_2, slots32),
        table($._subtable_3, slots128),
        table($._subtable_other, choice(slots16, slots32, slots128)),
      );
    },
    function_object: ($) =>
      seq(
        alias($._collection_marker, "#"),
        token.immediate("["),
        copies(3, $._form),
        optional(seq($._form, optional(seq($._form, optional($._form))))),
        "]",
      ),
    integer: ($) =>
      choice(
        seq($._integer_start, sign(), $.number_digits),
        seq(
          $._dotted_integer_start,
          sign(),
          $.number_digits,
          token.immediate("."),
        ),
      ),
    radix_integer: ($) =>
      seq(
        choice($.radix_prefix, alias($._explicit_radix_prefix, $.radix_prefix)),
        sign(),
        alias(token.immediate(/[0-9a-zA-Z]+/), $.number_digits),
      ),
    _explicit_radix_prefix: ($) =>
      seq(
        alias($._radix_marker, "#"),
        field("base", $.number_digits),
        choice(token.immediate("r"), token.immediate("R")),
      ),
    number_digits: () => token.immediate(/[0-9]+/),
    float: ($) =>
      choice(
        seq($._float_start, sign(), $._fractional),
        seq(
          $._scientific_start,
          sign(),
          choice(
            $._fractional,
            seq($.number_digits, optional(token.immediate("."))),
          ),
          $._exponent,
        ),
      ),
    _fractional: ($) =>
      seq(optional($.number_digits), token.immediate("."), $.number_digits),
    _exponent: ($) =>
      seq(
        choice(token.immediate("e"), token.immediate("E")),
        choice(
          seq(sign(), $.number_digits),
          seq(token.immediate("+"), $.special_value),
        ),
      ),
    special_value: () => token.immediate(choice("INF", "NaN")),
    _number_spelling: () => token(choice(integerPattern, floatPattern)),
    t: () => /\\?t/,
    nil: () => /\\?n\\?i\\?l/,
    keyword: () => keywordPattern,
    symbol: () => symbolPattern,
    _symbol_spelling: () =>
      token(choice(symbolPattern, symbolThroughBackslash)),
    _unmatchable: () => token(seq(/[\s\S]/, /[^\s\S]/)),
    string: ($) => stringLiteral($, '"'),
  },
});
