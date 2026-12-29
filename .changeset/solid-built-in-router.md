---
'@ecopages/solid': minor
'@ecopages/core': minor
'@ecopages/browser-router': patch
'@ecopages/react': patch
---

Links between Solid Pages navigate in the browser without any setup. The Layouts both Pages declare stay: their signals, elements and context live on, and their props get the values of the next Page. `useRouter` from `@ecopages/solid/router` navigates from code and tells whether a navigation is running.

To upgrade, remove `@ecopages/browser-router` and the script that starts it when every Page of your app is a Solid Page that hydrates. Then check your styles: an `<eco-solid-outlet>` with `display: contents` stands around the children of each Layout, so a child selector such as `.layout > main` no longer matches an element the Page renders.

- A [lazy script](https://ecopages.app/docs/core/components#lazy-browser-scripts) of a Solid Component does not load after a navigation between Pages that share a Layout. Declare it without `lazy`.
- Pass options as `solidPlugin({ router: { viewTransitions: false } })`.
- `router: false` loads a full page for each link, and `router: { persistLayouts: false }` renders the Layouts anew.
- With `hydratePages: false` there is no client router, and turning it on is an error.

For authors of a client router, `requestHandoff` gives a document to `browser-router` when the runtime it names is not on the page, and `includeBodyScripts` of `commitNavigationPage` also takes a predicate.
