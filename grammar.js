const delimiters = String.raw`()\[\]"'\x60,;#\\`;
const symbolUnit = (exclude = "") =>
  String.raw`(?:[\x21-\x7f&&[^${delimiters}${exclude}]]|\\[\x01-\x7f])`;
const symbolPattern = new RustRegex(
  `(?:${symbolUnit(".?")}|\\.${symbolUnit("?")})${symbolUnit()}*`,
);
const keywordPattern = new RustRegex(String.raw`\\?:${symbolUnit()}*`);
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
const symbolPart = (...tokens) => field("part", choice(...tokens));
const escapedWord = ($, text, escaped) =>
  seq(
    symbolPart(alias(text, $.symbol_text), alias(escaped, $.symbol_escape)),
    $._symbol_rest,
  );
const prefix = ($, marker, spelling) =>
  seq(alias(marker, spelling), field("value", $._form));
const collectionStart = ($, bracket) =>
  seq(alias($._collection_marker, "#"), token.immediate(prec(-1, bracket)));
const copies = (count, rule) => seq(...Array(count).fill(rule));
const definition = ($, value) =>
  seq(
    alias($._label_marker, "#"),
    field("label", $.label),
    token.immediate("="),
    field("value", value),
  );

const prefixedName = ($, spelling, marker) =>
  choice(
    field("prefix", spelling),
    seq(
      field("prefix", alias(marker, spelling)),
      field(
        "name",
        choice($.symbol_name, alias($.escaped_name, $.symbol_name)),
      ),
    ),
  );

const form = ($, aliased = $._aliased_symbol) =>
  choice($._plain_form, aliased, $.list, $.object_definition);
const forms = ($) => repeat(form($));

const listTail = ($, value) =>
  seq(".", field("tail", value), optional($._tail_end));

const propertyItems = ($, items, remainder) =>
  choice(
    seq(items, optional(listTail($, $._properties))),
    seq(remainder, listTail($, $._odd_property_tail)),
  );

export default grammar({
  name: "elisp",
  inline: ($) => [
    $._escape_body,
    $._aliased_symbol,
    $._symbol_rest,
    $._plain_form,
    $._number_sign,
    $._whole_number,
  ],
  extras: ($) => [$._space, $.comment, $._comment_run, $.skipped_data],
  externals: ($) => [
    $._quote_marker,
    $._backquote_marker,
    $._unquote_marker,
    $._unquote_splicing_marker,
    $._function_quote_marker,
    $._closing_dot,
    $._tail_end,
    $._character_start,
    $.character_content,
    $.escape_character,
    $._escape_start,
    $._scanned_escape,
    $.radix_prefix,
    $._radix_marker,
    $._number_plus,
    $._number_minus,
    $._number_digits,
    $._number_point,
    $._number_end,
    $._label_marker,
    $._label_end,
    $._bool_marker,
    $._collection_marker,
    $._record_marker,
    $._char_table_marker,
    $._sub_char_table_marker,
    $.symbol,
    $.keyword,
    $._keyword_text,
    $._keyword_escape,
    $._nil_text,
    $._nil_escape,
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
    $._space,
    $._comment_gap,
    $._comment_run_next,
    $._comment_run_end,
  ],

  rules: {
    source_file: forms,
    _form: ($) => form($),
    comment: ($) =>
      seq($.comment_marker, choice($.comment_text, $._comment_end)),
    _comment_run: ($) => {
      const line = seq($._comment_gap, $._comment_run_next);
      const lastLine = seq($._comment_gap, $._comment_run_end);
      return choice(lastLine, seq(line, repeat(line), lastLine));
    },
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
    _aliased_symbol: ($) =>
      choice(
        alias($.escaped_name, $.symbol),
        alias("##", $.symbol),
        alias($._closing_dot, $.symbol),
        alias($._escaped_nil, $.nil),
        alias($._escaped_keyword, $.keyword),
      ),
    _head_symbol: ($) => $._aliased_symbol,
    uninterned_symbol: ($) => prefixedName($, "#:", $._uninterned_prefix),
    literal_symbol: ($) => prefixedName($, "#_", $._literal_prefix),
    escaped_name: ($) =>
      seq(symbolPart($.symbol_text, $.symbol_escape), $._symbol_rest),
    _escaped_keyword: ($) => escapedWord($, $._keyword_text, $._keyword_escape),
    _escaped_nil: ($) => escapedWord($, $._nil_text, $._nil_escape),
    _symbol_rest: ($) =>
      seq(repeat(symbolPart($.symbol_text, $.symbol_escape)), $._symbol_end),
    _plain_form: ($) =>
      choice(
        $.integer,
        $.radix_integer,
        $.symbol,
        $.uninterned_symbol,
        $.literal_symbol,
        $.t,
        $.nil,
        $.keyword,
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
        $.function_quote,
        $.backquote,
        $.unquote,
        $.unquote_splicing,
      ),
    _list_head: ($) => seq("(", form($, $._head_symbol)),
    list: ($) =>
      choice(
        seq("(", ")"),
        seq($._list_head, forms($), optional(listTail($, $._form)), ")"),
      ),
    vector: ($) => seq("[", forms($), "]"),
    quote: ($) => prefix($, $._quote_marker, "'"),
    backquote: ($) => prefix($, $._backquote_marker, "`"),
    unquote: ($) => prefix($, $._unquote_marker, ","),
    unquote_splicing: ($) => prefix($, $._unquote_splicing_marker, ",@"),
    function_quote: ($) => prefix($, $._function_quote_marker, "#'"),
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
    _record_head: ($) =>
      seq(alias($._record_marker, "#s"), "(", field("type", $._form)),
    record: ($) => seq($._record_head, forms($), ")"),
    propertized_string: ($) =>
      seq(
        collectionStart($, "("),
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
        $._plain_form,
        $._aliased_symbol,
        alias($._even_property_list, $.list),
        alias($._property_definition, $.object_definition),
      ),
    _property_definition: ($) => definition($, $._properties),
    _even_property_items: ($) => repeat1(seq($._form, $._form)),
    _odd_property_items: ($) => seq(optional($._even_property_items), $._form),
    _even_property_list: ($) =>
      seq(
        "(",
        optional(
          propertyItems($, $._even_property_items, $._odd_property_items),
        ),
        ")",
      ),
    _odd_property_list: ($) =>
      seq(
        "(",
        propertyItems($, $._odd_property_items, $._even_property_items),
        ")",
      ),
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
        optional(field("length", $.number_digits)),
        field("data", $.string),
      ),
    _table_slots_2: ($) => copies(2, $._form),
    _table_slots_4: ($) => copies(2, $._table_slots_2),
    _table_slots_16: ($) => copies(4, $._table_slots_4),
    char_table: ($) =>
      seq(
        alias($._char_table_marker, "#^"),
        "[",
        $._table_slots_4,
        copies(4, $._table_slots_16),
        forms($),
        "]",
      ),
    sub_char_table: ($) =>
      seq(
        alias($._sub_char_table_marker, "#^^"),
        "[",
        field("depth", $._form),
        field("minimum", $._form),
        forms($),
        "]",
      ),
    function_object: ($) =>
      seq(
        collectionStart($, "["),
        copies(3, $._form),
        optional(seq($._form, optional(seq($._form, optional($._form))))),
        "]",
      ),
    _number_sign: ($) =>
      choice(alias($._number_plus, "+"), alias($._number_minus, "-")),
    _whole_number: ($) =>
      choice(
        alias($._number_digits, $.number_digits),
        seq($._number_sign, $.number_digits),
      ),
    integer: ($) =>
      seq($._whole_number, optional(token.immediate(".")), $._number_end),
    radix_integer: ($) =>
      seq(
        choice($.radix_prefix, alias($.explicit_radix_prefix, $.radix_prefix)),
        sign(),
        alias(token.immediate(/[0-9a-zA-Z]+/), $.number_digits),
      ),
    explicit_radix_prefix: ($) =>
      seq(
        alias($._radix_marker, "#"),
        field("base", $.number_digits),
        choice(token.immediate("r"), token.immediate("R")),
      ),
    number_digits: () => token.immediate(/[0-9]+/),
    float: ($) =>
      seq(
        choice(
          seq($._fractional, optional($._exponent)),
          seq($._whole_number, optional(token.immediate(".")), $._exponent),
        ),
        $._number_end,
      ),
    _fractional: ($) =>
      seq(
        choice(
          alias($._number_point, "."),
          seq(choice($._whole_number, $._number_sign), token.immediate(".")),
        ),
        $.number_digits,
      ),
    _exponent: ($) =>
      seq(
        choice(token.immediate("e"), token.immediate("E")),
        choice(
          seq(sign(), $.number_digits),
          seq(token.immediate("+"), $.special_value),
        ),
      ),
    special_value: () => token.immediate(choice("INF", "NaN")),
    t: () => /\\?t/,
    nil: () => /\\?n\\?i\\?l/,
    keyword: () => keywordPattern,
    symbol: () => symbolPattern,
    string: ($) =>
      seq(
        '"',
        repeat(choice($.string_content, seq($._escape_start, $._escape_body))),
        token.immediate('"'),
      ),
  },
});
