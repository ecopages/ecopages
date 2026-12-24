---
'@ecopages/docs-kit': minor
---

Require `@ecopages/radiant-ui` 0.10, whose sidebar drawer on small screens keeps focus inside, closes on Escape and turns the page behind it off. It needs `@ecopages/jsx` and `@ecopages/radiant` 0.16.3 or later, which the peer ranges now ask for. Update `@ecopages/radiant-ui` to `^0.10.0`, and `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` to `^0.16.3`. If your docs layout has a custom `header` with a `RuiSidebarTrigger` of its own, add `data-modal-keep` to the one that closes the drawer; `DocsSidebarTriggers` has it.
