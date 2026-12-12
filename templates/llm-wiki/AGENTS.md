# Agent instructions

This is an LLM Wiki. Follow [SCHEMA.md](./SCHEMA.md) for ingest, query, and lint.

- `sources/` is immutable. Never edit a source after adding it.
- `wiki/` is the agent-written layer. You own it; the human reads it.
- `app/src/content/wiki`, `app/src/content/wiki-sort-order.json`, and `app/src/public/sources/*.md` are generated. Never edit them.
- `index.md` is generated on ingest from page `summary` fields. Never edit it by hand.
- File useful answers back into `wiki/` (set `summary`) and append `log.md`.
- The browsable site lives in [`app/`](./app). Prefer markdown URLs when reading pages (`Accept: text/markdown` or `/wiki/<slug>.md`).
- The site is an Ecopages JSX app with Radiant UI. Skill packs: [`.agents/skills/ecopages/SKILL.md`](.agents/skills/ecopages/SKILL.md), [`.agents/skills/radiant-ui/SKILL.md`](.agents/skills/radiant-ui/SKILL.md), [`.agents/skills/radiant/SKILL.md`](.agents/skills/radiant/SKILL.md).
