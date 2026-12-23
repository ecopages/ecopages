---
'@ecopages/browser-router': patch
'@ecopages/core': minor
'@ecopages/react-router': patch
---

Following a link to another React Page while the first one hydrates starts the second Page, with or without a view transition. Before, it could stay without its behaviour, and leaving it logged `Failed to execute 'removeChild' on 'Node'`. A navigation that is superseded or refused no longer unmounts the React Page on screen.

For a custom browser runtime, `commitNavigationPage()` takes `releaseOutgoingPage`, which runs directly before the swap, in place of `beforeTransition`. The `cleanupBeforeHandoff` hook of a registered runtime is now synchronous (`() => void`), and so is `cleanupOwner()`: release what the runtime holds before the hook returns. An error it throws is logged and the navigation goes on.
