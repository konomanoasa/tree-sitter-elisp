import elisp from "@konomanoasa/tree-sitter-elisp";
import Parser from "tree-sitter";

export function createParser() {
  const parser = new Parser();
  parser.setLanguage(elisp);
  return parser;
}
