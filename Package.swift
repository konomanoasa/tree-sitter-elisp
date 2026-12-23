// swift-tools-version: 6.0

import PackageDescription

let package = Package(
  name: "TreeSitterElisp",
  products: [
    .library(name: "TreeSitterElisp", targets: ["TreeSitterElisp"])
  ],
  dependencies: [
    .package(
      url: "https://github.com/tree-sitter/swift-tree-sitter", exact: "0.10.0")
  ],
  targets: [
    .target(
      name: "TreeSitterElisp",
      path: ".",
      sources: ["src/parser.c", "src/scanner.c"],
      resources: [.copy("queries")],
      publicHeadersPath: "bindings/swift",
      cSettings: [.headerSearchPath("src")]
    ),
    .testTarget(
      name: "TreeSitterElispTests",
      dependencies: [
        "TreeSitterElisp",
        .product(name: "SwiftTreeSitter", package: "swift-tree-sitter"),
      ],
      path: "test/swift",
      exclude: ["build.test.js"]
    ),
  ],
  cLanguageStandard: .c17
)
