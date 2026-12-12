---
'@ecopages/mdx': patch
'@ecopages/react': patch
'@ecopages/ecopages-jsx': patch
'@ecopages/docs-kit': patch
---

Fix root-relative links in MDX content ignoring `basePath`. A Markdown link or image such as `[llms.txt](/llms.txt)`, and the literal `href` of an `<a>` or `src` of an `<img>`, now gets the prefix when the page compiles, under every Integration that compiles MDX; a URL that already starts with the prefix, an absolute URL, a relative path and a fragment stay as written. A Docs kit Markdown twin links the same way as its page.
