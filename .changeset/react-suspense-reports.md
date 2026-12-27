---
'@ecopages/react': patch
'@ecopages/core': patch
---

The server says more when a component inside a `<Suspense>` boundary cannot do what it was written for:

- A redirect or a 4xx `HttpError` thrown inside a boundary, also by a server component and on a Page with `stream: true`, still shows the fallback with the status `200`, and now gives a warning that says where to throw it. The other Integrations that stream give the same warning. React logged it as an error with a stack before, and a server component only gave a digest.
- A boundary that React moves out of line fails the render in an island, a Layout and a partial too, with the error a Page already gives. Before, the fallback stayed on the page under a strict Content Security Policy, and the island did not hydrate.

In `ecopages dev`, a React component inside a component of another Integration warns once, with its file and the prop, when a prop does not travel as JSON, such as a `Date` or a function. The browser gets what JSON makes of it: a date becomes a string, and a function is left out.
