const whitespace = `${String.fromCharCode(0)}- \u00a0`;
const delimiters = whitespace + String.raw`()\[\]"'\x60,;#\\`;
const symbolUnit = (exclude = "") =>
  String.raw`(?:[^${delimiters}${exclude}]|\\[^\x00])`;
const symbolPattern = new RegExp(
  `(?:${symbolUnit(".?")}|\\.${symbolUnit("?")})${symbolUnit()}*`,
);
const prefix = (marker, value) => seq(marker, field("value", value));
const copies = (count, rule) => seq(...Array(count).fill(rule));
const definition = ($, value) =>
  seq(
    alias($._label_marker, "#"),
    field("label", $.label),
    token.immediate("="),
    field("value", value),
  );

const stringLiteral = ($, open) =>
  seq(
    open,
    repeat(choice($.string_content, $.escape_sequence)),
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

const callRules = {};
const listPrefixes = [{ name: "_form", count: 1, extend: true }];
const callConflicts = [];
for (const { positions, names } of regexpFunctions) {
  const after = (count) => `_regexp_args_${positions.join("_")}_after_${count}`;
  const last = Math.max(...positions);
  callRules[after(0)] = ($) =>
    choice(...names.map((name) => alias(name, $.symbol)));
  for (let position = 1; position <= last; ++position) {
    const before = after(position - 1);
    const next = after(position);
    listPrefixes.push({ name: before, count: position, extend: false });
    if (positions.includes(position)) {
      const beforePattern = `${before}_pattern`;
      callRules[beforePattern] = ($) => $[before];
      callRules[next] = ($) =>
        choice(
          seq($[before], $._form),
          prec.dynamic(
            1,
            seq($[beforePattern], alias($._regexp_string, $.string)),
          ),
        );
      callConflicts.push(($) => [$[beforePattern], $[next]]);
    } else {
      callRules[next] = ($) => seq($[before], $._form);
    }
  }
  listPrefixes.push({ name: after(last), count: last + 1, extend: true });
}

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

const listTail = ($, value) =>
  seq(".", field("tail", value), optional($._tail_end));

function propertyList($, parity) {
  const evenTail = listTail($, $._even_property_tail);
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
    alias($[`_rx_escaped_${key}`], $.escape_sequence),
  );
  return seq(fieldName ? field(fieldName, leaf) : leaf, skips($));
}
const escapedCode = ($, kind, code, fieldName = "") =>
  seq(
    alias($[`_rx_slash_${kind}`], $.escape_sequence),
    skips($),
    unit($, "code", code, fieldName),
  );
const classChar = ($, fieldName = "") =>
  unit($, "set_char", $.regexp_character, fieldName);

export default grammar({
  name: "elisp",
  inline: ($) => [$._non_list_form],
  conflicts: ($) => callConflicts.map((rule) => rule($)),
  extras: ($) => [$._space, $.comment, $.skipped_data],
  externals: ($) => [
    $._string_quote,
    $._closing_dot,
    // State marker only. The scanner never emits it.
    $._tail_end,
    $.character,
    $.escape_sequence,
    $.radix_integer,
    $._label_marker,
    $._label_end,
    $._bool_marker,
    $._subtable_1,
    $._subtable_2,
    $._subtable_3,
    $._subtable_other,
    $._nul_symbol_suffix,
    $.uninterned_symbol,
    $.literal_symbol,
    $.string_content,
    $.comment,
    $.skipped_data,
    $.skip_to_end,
    $._rx_skip,
    ...regexpUnits.flatMap((key) => [$[`_rx_${key}`], $[`_rx_escaped_${key}`]]),
    ...regexpSlashes.map((key) => $[`_rx_slash_${key}`]),
  ],

  rules: {
    source_file: ($) => repeat($._form),
    ...callRules,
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
    regexp_count: ($) => repeat1(unit($, "digit", $.regexp_digit)),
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
    regexp_class_name: ($) => repeat1(unit($, "letter", $.regexp_letter)),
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
    _non_list_form: ($) =>
      choice(
        $.integer,
        $.radix_integer,
        alias("##", $.symbol),
        $.function_quote,
        $.uninterned_symbol,
        $.literal_symbol,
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
        $.symbol,
        alias($._symbol_with_nul, $.symbol),
        alias($._closing_dot, $.symbol),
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
    backquote: ($) => prefix("`", $._form),
    unquote: ($) => prefix(",", $._form),
    unquote_splicing: ($) => prefix(",@", $._form),
    function_quote: ($) => prefix("#'", $._form),
    load_file_name: () => "#$",
    object_definition: ($) => definition($, $._form),
    _string_definition: ($) => definition($, $._string_value),
    object_reference: ($) =>
      seq(
        alias($._label_marker, "#"),
        field("label", $.label),
        alias($._label_end, "#"),
      ),
    label: () => token.immediate(/[0-9]+/),
    record: ($) => seq("#s(", field("type", $._form), repeat($._form), ")"),
    propertized_string: ($) =>
      seq("#(", field("text", $._string_value), repeat($.text_property), ")"),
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
    _even_property_tail: ($) =>
      choice(
        alias($._even_property_list, $.list),
        alias(/\\?n\\?i\\?l/, $.symbol),
        alias(/#_\\?n\\?i\\?l/, $.literal_symbol),
        $.load_file_name,
        $.quote,
        $.function_quote,
        $.backquote,
        $.unquote,
        $.unquote_splicing,
        $.object_reference,
        alias($._even_tail_definition, $.object_definition),
      ),
    _odd_property_tail: ($) =>
      choice(
        alias($._odd_property_list, $.list),
        $.object_reference,
        alias($._odd_tail_definition, $.object_definition),
      ),
    _even_tail_definition: ($) => definition($, $._even_property_tail),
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
        "#^[",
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
          alias(open, "#^^["),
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
        "#[",
        copies(3, $._form),
        optional(seq($._form, optional(seq($._form, optional($._form))))),
        "]",
      ),
    integer: () => /[+-]?[0-9]+\.?/,
    float: () =>
      /[+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)[eE](?:[+-]?[0-9]+|\+(?:INF|NaN))|[0-9]*\.[0-9]+)/,
    symbol: () => symbolPattern,
    _symbol_with_nul: ($) =>
      seq($._symbol_through_backslash, $._nul_symbol_suffix),
    _symbol_through_backslash: () =>
      token(seq(optional(choice(".", symbolPattern)), "\\")),
    string: ($) => stringLiteral($, alias($._string_quote, '"')),
    _space: () => new RegExp(`[${whitespace}]+`),
  },
});
