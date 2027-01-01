---
'@ecopages/react': minor
---

**Breaking:** a build, and a render whose result is cached, now fails when a `<Suspense>` boundary of a finished React render throws, or is still pending at the time limit, where the browser does not retry it. Before, the fallback was stored and nothing replaced it. This covers a Page that does not hydrate, the HTML template, a Component in a Page of another Integration that is no island, and the `children` of another Integration's component. What the browser hydrates, a hydrating Page with its Layouts or an island, still serves the fallback. To migrate, fix what the error names, catch it in the component and render what should be stored, or hydrate the Page. Failures of finished renders are now logged by Ecopages under the name of the Page, as those of streamed Pages are.
