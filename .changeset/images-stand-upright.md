---
'@ecopages/image-processor': patch
---

`EcoImage` from `@ecopages/image-processor/component/html` escapes its attributes. An `alt` or `title` with a quote broke the tag, and one from a CMS or a visitor could add a script to the page. If you escaped these texts yourself, stop doing so, or the visitor sees `&amp;`.

It also keeps `alt=""`. Without it, a screen reader read the file name of a decorative image.

Photos stand upright. A photo that a phone saved with an EXIF orientation was shown on its side, with its width and height swapped.

Your own attributes win. `EcoImage` for HTML and Ecopages JSX replaced a `sizes`, `loading`, `decoding` or `src` you passed with its own.

`ecopages dev` notices an image, or a processor option, that changed while no server ran. It also leaves images outside `sourceDir` alone: one with the same file name in `src/public` took the place of yours.

`publicPath` may be a full URL. `https://cdn.example.com/images` lost a slash.
