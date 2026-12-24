---
'@ecopages/react': patch
---

The error for a `<Suspense>` boundary that React moves out of line now also names an image inside a `<ViewTransition>`, which causes it from React 19.3: give the image `loading="lazy"`. A boundary that renders a `<link rel="stylesheet" precedence>` fails the render in React 19.2 only: update to 19.3, or declare the stylesheet as a Dependency.
