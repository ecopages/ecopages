---
'@ecopages/react': minor
'@ecopages/core': minor
---

Apply React component edits in place in `ecopages dev` with React Fast Refresh, keeping each component's state. It works in a React Page with or without `@ecopages/react-router`. A module refreshes only when it exports components and nothing else, top-level `eco.component` declarations included; a module that also exports a constant, a hook or a context, and a Page, Layout or MDX file update the Page instead. An edit that changes a component's hooks remounts it. An edit that changes the page's head, such as a component that starts importing a stylesheet, applies the new head in place too: the page refetches its server render, skipping every cache, and merges its head as a soft navigation does, without touching unchanged stylesheets. A refetch that fails keeps the page and shows the error in the overlay. A React island on a page that another Integration renders still reloads the page on an edit. `react-refresh` is now a dependency of `@ecopages/react`, loaded only in development.

An edit to a React Page, or to a component it imports, no longer reloads the document when the Page has no router: the Page is updated in place.

`@ecopages/core/client` exports `reportBuildError`, which shows a message in the build error overlay, `DEV_PAGE_REFETCH_HEADER`, the header that makes the dev server render a page past its page cache, and `getHmrUpdateBatch`, the number of the newest batch of HMR events, which every event of a batch now carries as `batch`. A head update, on a client navigation or after a hot update, keeps a stylesheet that a CSS edit refreshed instead of loading it again.
