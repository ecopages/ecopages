---
'@ecopages/core': minor
---

A capability of a Processor that names no `extensions`, or `*`, takes the usual files of its kind: `.css` for a `stylesheet`, the common image formats for an `image`, and none for a `script`. It took every file before, also in `canProcessAsset()`. In `ecopages dev`, an app with such a Processor treated every edit as an edit of that Processor's assets: the page did not update, and a new Page got no route. To take other files too, name them beside `*`: `['*', '*.scss']`. A list without `*` takes only what it names.

An extension with two dots, such as `*.module.css` or `*.lottie.json`, takes the files that end in it. It took none before.
