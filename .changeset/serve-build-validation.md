---
'@ecopages/core': minor
---

Check HTML Pages and inline scripts in the build, so `ecopages start` loads no script compiler, parser or resolver for them. An HTML Page whose classic `<script src>` cannot be a classic script, or whose inline module script imports a relative file, now fails when the build or dev compiles the Page, naming the HTML file. An inline script declared with `content` is checked when the build prepares its route; a start serves it as the build checked it.
