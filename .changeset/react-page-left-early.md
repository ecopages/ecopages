---
'@ecopages/react': patch
'@ecopages/core': patch
'@ecopages/browser-router': patch
---

A quick click away from a React Page no longer leaves an empty page. When the visitor left before React had rendered for the first time, that render still ran later and cleared the page they had moved to. A Page now renders for the first time as it starts, in the same step.

Two rarer causes of an empty page are gone too:

- A React Page removed a stylesheet as it left, and the next page needed it. The router puts the stylesheet back.
- `@ecopages/browser-router` could not finish a page that a React Page handed to it. It now loads the document, also where the click did nothing before, as when the browser refused another history entry.

An island removed while it waits for data no longer keeps its listeners. Content of another Integration in a React Page starts a search for islands only when it contains one.
