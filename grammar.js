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

const regexpFunctions = [
  {
    positions: [1],
    names: [
      "string-match",
      "string-match-p",
      "posix-string-match",
      "looking-at",
      "looking-at-p",
      "posix-looking-at",
      "looking-back",
      "re-search-forward",
      "re-search-backward",
      "search-forward-regexp",
      "search-backward-regexp",
      "posix-search-forward",
      "posix-search-backward",
      "replace-regexp-in-string",
      "replace-regexp",
      "query-replace-regexp",
      "flush-lines",
      "keep-lines",
      "delete-matching-lines",
      "delete-non-matching-lines",
      "how-many",
      "count-matches",
    ],
  },
  {
    positions: [2],
    names: [
      "directory-files-recursively",
      "string-trim-left",
      "string-trim-right",
    ],
  },
  {
    positions: [3],
    names: ["directory-files", "directory-files-and-attributes"],
  },
  { positions: [2, 4], names: ["split-string", "string-split"] },
  { positions: [2, 3], names: ["string-trim"] },
];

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
      seq(optional($._bindings_ahead), role("bindings", bindings)),
      role("bindings", $._nil),
    ),
    repeat(role("body", expression)),
  );
}

const binding = ($, role, expression) =>
  seq(
    "(",
    choice(
      seq(
        role("name", choice($._name, $._pattern_name)),
        optional(role("value", expression)),
      ),
      prec.dynamic(
        1,
        seq(
          role("name", $._binding_pattern),
          role("value", alias($._regexp_string, $.string)),
        ),
      ),
    ),
    ")",
  );

const forms = {
  if: ({ role, expression }) =>
    seq(
      role("condition", expression),
      role("then", expression),
      repeat(role("else", expression)),
    ),
  cond: ({ $, role, candidate }) =>
    repeat(
      role(
        "clause",
        candidate ? alias($._possible_clause, $.list) : $.cond_clause,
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

// A cond clause or a binding can look like a complete form. Keep those
// fallback lists separate so their children cannot outscore the outer form.
function fallbackHead(name) {
  if (name === "cond") return "_cond_head";
  if (forms[name] === letForm) return "_let_head";
  return "_form_head";
}
const namesFor = ($, head) =>
  choice(
    ...Object.keys(forms)
      .filter((name) => fallbackHead(name) === head)
      .map((name) => alias(name, $.symbol)),
  );

const formRules = {};
const formConflicts = [];
const unclassified = (_, rule) => rule;
for (const [name, contents] of Object.entries(forms)) {
  for (const candidate of [false, true]) {
    const rule = formType(name, candidate ? "or_list" : "form");
    formConflicts.push(($) => [$[fallbackHead(name)], $[rule]]);
    formRules[rule] = ($) => {
      const role = candidate ? unclassified : field;
      // Candidate counts must not outweigh a matching outer form.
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

const callRules = {};
const callConflicts = [];

function callPrefixes(context, role = unclassified) {
  const prefixes = [];
  for (const { positions, names } of regexpFunctions) {
    const after = (count) =>
      `_regexp${context}_${positions.join("_")}_after_${count}`;
    const last = Math.max(...positions);
    callRules[after(0)] = ($) =>
      role("condition", choice(...names.map((name) => alias(name, $.symbol))));
    for (let position = 1; position <= last; ++position) {
      const before = after(position - 1);
      const next = after(position);
      prefixes.push({ name: before, count: position, extend: false });
      if (positions.includes(position)) {
        const beforePattern = `${before}_pattern`;
        callRules[beforePattern] = ($) => $[before];
        callRules[next] = ($) =>
          choice(
            seq($[before], role("body", $[context])),
            prec.dynamic(
              1,
              seq(
                $[beforePattern],
                role("body", alias($._regexp_string, $.string)),
              ),
            ),
          );
        callConflicts.push(($) => [$[beforePattern], $[next]]);
      } else {
        callRules[next] = ($) => seq($[before], role("body", $[context]));
      }
    }
    prefixes.push({ name: after(last), count: last + 1, extend: true });
  }

  return prefixes;
}

const clausePrefixes = callPrefixes("_expression", field);
const argumentPrefixes = callPrefixes("_argument");
const listPrefixes = [
  { name: "_form", count: 1, extend: true },
  { name: "_form_head", count: 1, extend: true },
  { name: "_let_head", count: 1, extend: true },
  { name: "_data_head", count: 1, extend: true },
  ...callPrefixes("_form"),
];

function listItems($, parity) {
  const items = [];
  for (const { name, count, extend } of listPrefixes) {
    if (parity === undefined) {
      items.push(extend ? seq($[name], repeat($._form)) : $[name]);
    } else if (extend) {
      const pairs = repeat(seq($._form, $._form));
      items.push(
        count % 2 === parity
          ? seq($[name], pairs)
          : seq($[name], pairs, $._form),
      );
    } else if (count % 2 === parity) {
      items.push($[name]);
    }
  }
  return choice(...items);
}

function withArguments($, prefixes, args) {
  return prefixes.map(({ name, extend }) =>
    extend ? seq($[name], args) : $[name],
  );
}

function clause($, expression, role, prefixes) {
  const body = repeat(role("body", expression));
  return seq(
    "(",
    choice(
      seq(role("condition", expression), body),
      ...withArguments($, prefixes, body),
    ),
    ")",
  );
}

function application($, head, dotted) {
  const args = repeat($._argument);
  const ordinary = choice(
    seq(choice($._form_head, head), args),
    seq($._data_head, repeat($._form)),
    ...withArguments($, argumentPrefixes, args),
  );
  // A proper cond falls back only after a non-clause. A dotted tail always
  // permits the ordinary reading, even after a complete clause or binding list.
  const afterClauses = seq($._non_clause, args);
  const items = choice(
    ordinary,
    seq(
      dotted ? seq($._let_head, optional($._bindings_ahead)) : $._let_head,
      args,
    ),
    seq(
      $._cond_head,
      repeat($._clause_argument),
      dotted ? optional(afterClauses) : afterClauses,
    ),
  );
  return seq("(", dotted ? seq(items, listTail($, $._form)) : items, ")");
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

const regexpUnits = [
  "literal",
  "any",
  "start",
  "end",
  "operator",
  "lazy",
  "set_open",
  "set_close",
  "negate",
  "set_char",
  "dash",
  "class_open",
  "letter",
  "code",
  "digit",
  "comma",
  "question",
  "colon",
  "angle",
];
const regexpSlashes = [
  "group",
  "special_group",
  "close",
  "or",
  "interval",
  "interval_end",
  "assertion",
  "buffer_start",
  "symbol_boundary",
  "word",
  "syntax",
  "backref",
  "quoted",
];

const skips = ($) => repeat(alias($._rx_skip, $.escape_sequence));
function unit($, key, spelling, fieldName = "") {
  const leaf = choice(
    alias($[`_rx_${key}`], spelling),
    seq($[`_rx_escaped_${key}`], $._escape_body),
  );
  return seq(fieldName ? field(fieldName, leaf) : leaf, skips($));
}
const escapedCode = ($, kind, code, fieldName = "") =>
  seq(
    $[`_rx_slash_${kind}`],
    $._escape_body,
    skips($),
    unit($, "code", code, fieldName),
  );
const classChar = ($, fieldName = "") =>
  unit($, "set_char", $.regexp_character, fieldName);

export default grammar({
  name: "elisp",
  inline: ($) => [$._non_list_form, $._literal],
  conflicts: ($) => [
    ...callConflicts.map((rule) => rule($)),
    ...formConflicts.map((rule) => rule($)),
    [$._data_head, $._declaration],
    [$._data_head, $._interactive],
    [$._documentation, $._expression],
    [$.binding, $._binding_pattern],
    [$._possible_binding, $._binding_pattern],
  ],
  extras: ($) => [$._space, $.comment, $.skipped_data, $._extra_boundary],
  externals: ($) => [
    $._string_quote,
    $._closing_dot,
    // State marker only. The scanner never emits it.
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
    $._rx_skip,
    ...regexpUnits.flatMap((key) => [$[`_rx_${key}`], $[`_rx_escaped_${key}`]]),
    ...regexpSlashes.map((key) => $[`_rx_slash_${key}`]),
  ],

  rules: {
    source_file: ($) => repeat(choice($._expression, $._top_level_list)),
    // Merge competing list parses before reducing the reusable top-level unit.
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
    // A nonempty proper list can be a cond clause regardless of its head.
    _non_clause: ($) =>
      choice(nonList($, "or_list"), alias($._empty_or_dotted, $.list)),
    _non_lambda_list: ($) =>
      choice(
        alias($._proper_application, $.list),
        ...Object.keys(forms)
          .filter((name) => name !== "lambda")
          .map((name) => $[formType(name, "or_list")]),
      ),
    _clause_argument: ($) => choice($._non_lambda_list, $.lambda_or_list),
    _argument: ($) => choice($._non_clause, $._clause_argument),
    _call_head: ($) => choice($._non_clause, $._non_lambda_list, $.lambda_form),
    _application: ($) =>
      choice(
        seq("(", ")"),
        application($, $._call_head, true),
        application($, $._call_head, false),
      ),
    _proper_application: ($) => application($, $._argument, false),
    _empty_or_dotted: ($) =>
      choice(seq("(", ")"), application($, $._argument, true)),
    _let_head: ($) => prec.dynamic(-1, namesFor($, "_let_head")),
    _cond_head: ($) => namesFor($, "_cond_head"),
    _form_head: ($) => prec.dynamic(-1, namesFor($, "_form_head")),
    _data_head: ($) =>
      choice(
        ...["quote", "declare", "interactive"].map((name) =>
          alias(name, $.symbol),
        ),
      ),
    ...formRules,
    cond_clause: ($) => clause($, $._expression, field, clausePrefixes),
    _possible_clause: ($) =>
      clause($, $._argument, unclassified, argumentPrefixes),
    _pattern_name: ($) =>
      choice(
        ...regexpFunctions
          .filter(({ positions }) => positions.includes(1))
          .flatMap(({ names }) => names.map((name) => alias(name, $.symbol))),
      ),
    _binding_pattern: ($) => $._pattern_name,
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
    ...callRules,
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
        // The scanner reads a blank or non-ASCII character after a backslash.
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
    _regexp_string: ($) =>
      seq(
        alias($._string_quote, '"'),
        skips($),
        optional(field("pattern", $.regexp)),
        alias($._string_quote, '"'),
      ),
    regexp: ($) =>
      choice(
        seq(
          $.regexp_branch,
          repeat(seq($.regexp_alternation, optional($.regexp_branch))),
        ),
        repeat1(seq($.regexp_alternation, optional($.regexp_branch))),
      ),
    regexp_alternation: ($) => escapedCode($, "or", "|"),
    regexp_branch: ($) =>
      choice(
        seq($.regexp_line_start, repeat($._regexp_piece)),
        repeat1($._regexp_piece),
      ),
    _regexp_piece: ($) =>
      choice($.regexp_buffer_start, $._regexp_atom, $.regexp_repetition),
    _regexp_atom: ($) =>
      choice(
        $.regexp_literal,
        $.regexp_wildcard,
        $.regexp_group,
        $.regexp_bracket,
        $.regexp_line_end,
        $.regexp_assertion,
        $.regexp_character_class,
        $.regexp_backreference,
        $.regexp_quoted_character,
      ),
    regexp_literal: ($) => unit($, "literal", $.regexp_character),
    regexp_wildcard: ($) => unit($, "any", "."),
    regexp_line_start: ($) => unit($, "start", "^"),
    regexp_buffer_start: ($) => escapedCode($, "buffer_start", "`"),
    regexp_line_end: ($) => unit($, "end", "$"),
    regexp_group: ($) =>
      seq(
        choice(
          escapedCode($, "group", "(", "opening"),
          seq(
            escapedCode($, "special_group", "(", "opening"),
            $._regexp_group_kind,
          ),
        ),
        optional(field("body", $.regexp)),
        escapedCode($, "close", ")", "closing"),
      ),
    // Splitting long regexp rules limits parser states.
    _regexp_group_kind: ($) =>
      seq(
        unit($, "question", "?"),
        optional(field("number", $.regexp_count)),
        unit($, "colon", ":"),
      ),
    regexp_repetition: ($) =>
      prec.left(
        seq(
          field("operand", $._regexp_atom),
          repeat1(field("quantifier", $.regexp_quantifier)),
        ),
      ),
    regexp_quantifier: ($) =>
      choice(
        $.regexp_interval,
        prec.right(
          seq(
            unit($, "operator", $.regexp_operator, "operator"),
            repeat(unit($, "lazy", "?", "modifier")),
          ),
        ),
      ),
    regexp_interval: ($) =>
      seq(
        escapedCode($, "interval", "{", "opening"),
        optional(
          choice(
            field("count", $.regexp_count),
            seq(
              optional(field("minimum", $.regexp_count)),
              $._regexp_interval_rest,
            ),
          ),
        ),
        escapedCode($, "interval_end", "}", "closing"),
      ),
    _regexp_interval_rest: ($) =>
      seq(unit($, "comma", ","), optional(field("maximum", $.regexp_count))),
    regexp_count: ($) => repeat1(unit($, "digit", $.regexp_digits)),
    regexp_bracket: ($) =>
      seq(
        unit($, "set_open", "[", "opening"),
        optional(unit($, "negate", "^")),
        repeat1(choice(classChar($), $.regexp_range, $.regexp_named_class)),
        unit($, "set_close", "]", "closing"),
      ),
    regexp_range: ($) =>
      seq(
        classChar($, "start"),
        unit($, "dash", "-", "operator"),
        classChar($, "end"),
      ),
    regexp_named_class: ($) =>
      seq(
        unit($, "class_open", "["),
        unit($, "colon", ":"),
        field("name", $.regexp_class_name),
        unit($, "colon", ":"),
        unit($, "set_close", "]"),
      ),
    regexp_class_name: ($) => repeat1(unit($, "letter", $.regexp_letters)),
    regexp_assertion: ($) =>
      choice(
        escapedCode($, "assertion", $.regexp_assertion_code),
        seq(
          escapedCode($, "symbol_boundary", "_"),
          unit($, "angle", $.regexp_assertion_code),
        ),
      ),
    regexp_character_class: ($) =>
      choice(
        escapedCode($, "word", $.regexp_class_code),
        seq(
          escapedCode($, "syntax", $.regexp_class_code),
          unit($, "code", $.regexp_character, "code"),
        ),
      ),
    regexp_backreference: ($) =>
      escapedCode($, "backref", $.regexp_digit, "group"),
    regexp_quoted_character: ($) =>
      escapedCode($, "quoted", $.regexp_character),
    _form: ($) => choice($._non_list_form, $.list, $.object_definition),
    _name: ($) => choice($._symbol, $._rejected_number),
    // Context-aware lexing would otherwise read these spellings as names or nil.
    // The aliases keep the field metadata of the positions that reject them.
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
        optional(seq(listItems($), optional(listTail($, $._form)))),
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
    _even_property_items: ($) => listItems($, 0),
    _odd_property_items: ($) => listItems($, 1),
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
    // Hidden spellings tie with the earlier visible tokens and beat later ones.
    _number_spelling: () => token(choice(integerPattern, floatPattern)),
    t: () => /\\?t/,
    nil: () => /\\?n\\?i\\?l/,
    keyword: () => keywordPattern,
    symbol: () => symbolPattern,
    _symbol_spelling: () =>
      token(choice(symbolPattern, symbolThroughBackslash)),
    _unmatchable: () => token(seq(/[\s\S]/, /[^\s\S]/)),
    string: ($) => stringLiteral($, alias($._string_quote, '"')),
  },
});
