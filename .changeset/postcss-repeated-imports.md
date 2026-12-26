---
'@ecopages/postcss-processor': patch
---

A stylesheet that is imported more than once keeps all its styles. The processor lost what a partial imports when two other files imported that partial, and kept only the last of two imports with different conditions, such as `screen` and `print`. Named layers keep the order in which they are first imported.
