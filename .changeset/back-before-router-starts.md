---
'@ecopages/core': patch
'@ecopages/browser-router': patch
'@ecopages/react': patch
'@ecopages/solid': patch
---

Show the page of the URL when the visitor goes back or forward after a reload, before the client router has started. The URL changed and the old page stayed.

Two more changes come with it in `browser-router`. A page that redirects when the visitor goes back to it now shows its final URL. A navigation leaves `null` in `history.state`, as the React and Solid routers do, where it left `{}`, and one that replaces the entry with the same URL keeps the state it has.
