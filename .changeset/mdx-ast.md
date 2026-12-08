---
'@ecopages/mdx': minor
---

Add `@ecopages/mdx/core/ast`: `parseMdxAst()` parses MDX to the tree the compiler's remark plugins see, and `mdxAstToHast()` converts it to HTML nodes, so a tool can read a page's structure without compiling it.
