---
'@ecopages/solid': minor
---

Hydrate only the interactive components of a Solid Page. `solidPlugin({ hydratePages: false })` leaves each Page as HTML, and a component with `eco.component({ island })` hydrates on its own: `true` with the page, or on one trigger, such as `{ 'on:visible': true }`. The code of an island with a trigger, and Solid itself, load when it fires, and a click or submit that comes too early is kept and replayed. By default a Page still hydrates as a whole.

An island also works in a Solid Layout or Html template around a Page of another Integration, in an app that hydrates its Pages.
