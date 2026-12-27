---
'@ecopages/react': patch
---

The server says more when a component inside a `<Suspense>` boundary cannot do what it was written for:

- A redirect or an `HttpError` thrown inside a boundary still shows the fallback with the status `200`, and now gives a warning that says to throw it outside the boundary. It was logged as an error with a stack before.
- A boundary that React moves out of line fails the render in an island, a Layout and a partial too, with the error a Page already gives. Before, the fallback stayed on the page under a strict Content Security Policy, and the island did not hydrate.

In `ecopages dev`, a React component inside a component of another Integration warns once, with its file and the prop, when a prop does not travel as JSON, such as a `Date` or a function. The browser hydrates it without that value.
