---
'@ecopages/core': minor
---

A request that prefers `text/markdown` and would get the not-found page gets `/404.md` instead, still with status 404, when a Generated File writes it; every not-found response of such an app carries `Vary: Accept`, and an endpoint's own 404 is never replaced. The route scan now enters `src/pages/.well-known/`, so a Generated File or an endpoint can answer a Well-Known URI such as `/.well-known/agent-skills/index.json`.
