---
'@ecopages/core': minor
'@ecopages/lit': minor
'@ecopages/mdx': minor
---

The 10-second time limit of a render now also ends a slow Lit or standalone MDX render, and one of a custom Integration without a `renderComponent` hook. They have no boundary and so no fallback to send, so the request gets an error response and `ecopages build` fails, as for content outside every boundary in React and Ecopages JSX. Give a slow request a shorter limit of its own, such as `AbortSignal.timeout(5_000)`, and catch the error to show something else.

These renders also stop when the visitor leaves, unless their result is cached.

A custom Integration with a `renderComponent` hook and no boundary can use `waitForContent` from `@ecopages/core/integration`.
