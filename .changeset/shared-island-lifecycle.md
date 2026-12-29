---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/solid': minor
---

Mount React and Solid Island Hosts when a DOM swap inserts them. Dispose detached top-level hosts and preserve nested hosts while their owner keeps them. Use `mountIslands(root)` and `unmountIslands(root)` from `@ecopages/core/client` to manage a subtree explicitly.
