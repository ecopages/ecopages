---
'@ecopages/core': patch
'@ecopages/react': patch
---

Hydrate the React islands of a React Page. An island inside a component of another integration, such as a Kita component that a React Page renders, shipped no script, so its buttons did nothing, with and without a router.

In development, a React Page now reloads when a component of another integration on it imports the edited module, such as a constant both print. That component kept its old HTML before. An edit to an island whose module exports only components applies in place and keeps the state of the island.
