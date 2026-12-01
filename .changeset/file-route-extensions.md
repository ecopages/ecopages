---
'@ecopages/core': minor
---

Filesystem Routes accept a literal file extension: a static name (`feed.xml.api.ts`), a suffix after a param (`[handle].md.api.ts`), or a suffixed catch-all (`[...slug].md.api.ts`), matched like explicit routes and ranked with every other Filesystem Route. A route that collides with a `public/` asset fails the build and dev naming both, instead of refusing static extensions up front. Static builds emit the files an endpoint lists with `paths`; a path it does not list answers 404 under `ecopages start` and `ecopages dev` alike, and `ecopages dev` answers a listed path with the file the build would write and its file headers, rejecting a list the build would reject, and in server deployments a request whose `Accept` prefers `text/markdown` over `text/html` gets the response of the matching `.md` route, with every response of a twin path carrying `Vary: Accept`.
