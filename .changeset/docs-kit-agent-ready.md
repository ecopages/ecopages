---
'@ecopages/docs-kit': minor
---

Make docs sites agent-ready by default.

- **Not-found twin.** The new `notFoundTwin` feature, on by default, writes `/404.md` from `notFoundTwinFile(docs, entries)`: a short Markdown page that links the first docs page in sidebar order (a section landing page when there is one), `/llms.txt` when that feature is on, the sitemap when the app writes one, and home. `ecopages dev` and `ecopages start` send it, at status 404, to a request for a missing page that prefers `text/markdown`. Because the feature is on by default, an existing site must add the route file `src/pages/404.md.file.ts`, `export default notFoundTwinFile(docs, entries)`, or set `features.notFoundTwin: false`: until then `ecopages build` and `ecopages dev` fail, naming the missing file. The HTML not-found page now links the sitemap too, when the app writes one.
- **Agent metadata.** Every page carries `<meta name="is-agentic-site-type" content="content">`; set `site.agenticSiteType` to `'business'`, `'app'` or `'store'`, or `false` to drop it. The opt-in `site.organization` adds `Organization` JSON-LD, and `site.trust` (`about`, `contact`, `privacy`, `terms`) adds a footer of trust links to both layouts and `rel="privacy-policy"` and `rel="terms-of-service"` links to the head.
- **Agent skills.** `features.agentSkills: { skills }` serves each skill folder's Markdown under `/.well-known/agent-skills/<name>/` and writes the Agent Skills Discovery index `/.well-known/agent-skills/index.json`, with `agentSkillsIndexFile()` and `agentSkillFiles()`. As the Agent Skills specification requires, each folder is named after its skill's `name`; the build fails otherwise.
