---
'@ecopages/core': minor
---

A `GET` or `HEAD` that prefers `text/markdown` and would get the not-found page gets `/404.md` instead, still with status 404, when a Generated File writes it; every not-found response of such an app carries `Vary: Accept`, and an endpoint's own 404, a Page's Markdown twin endpoint included, is never replaced. The route scan now enters `src/pages/.well-known/`, so a Generated File or an endpoint can answer a Well-Known URI such as `/.well-known/agent-skills/index.json`.
