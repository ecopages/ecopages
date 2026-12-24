---
'@ecopages/core': patch
'@ecopages/react': patch
---

Make the ids of React's `useId` unique in the document. Every island started from the same ids, so two islands with a label and a field pointed at each other's elements. An island kept with `data-eco-persist` shares no id with the islands of the next page either, and a static page has the same ids on every build.
