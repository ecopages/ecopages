---
'@ecopages/core': minor
---

File-based routes accept a literal file extension: a static name (`feed.xml.api.ts`), a suffix after a param (`[handle].md.api.ts`), or a suffixed catch-all (`[...slug].md.api.ts`), with the same matching and ranking as explicit routes. A route that collides with a `public/` asset fails the build and dev naming both, instead of refusing static extensions up front. Static builds emit the files an endpoint lists with `paths`, and in server deployments a request whose `Accept` prefers `text/markdown` over `text/html` gets the response of the matching `.md` route, with every response of a twin path carrying `Vary: Accept`.
