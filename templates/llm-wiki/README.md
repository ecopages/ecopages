# llm-wiki

A persistent, LLM-maintained knowledge base. You curate sources and ask questions; the agent writes and maintains the wiki.

Based on [Andrej Karpathy's LLM Wiki gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f).

## Getting started

```bash
npx ecopages init my-wiki --template llm-wiki
```

Then open the new directory in an LLM chat or coding agent and hand it [`SELF_DESTRUCT.md`](./SELF_DESTRUCT.md). It's a one-time bootstrap script: it reviews [`SCHEMA.md`](./SCHEMA.md) with you, discusses whether the default categories fit what you're documenting, asks before generating anything, does an initial ingest pass, then deletes itself (and a leftover `predev` reminder in `app/package.json`) — it has no reason to stick around once the wiki is live.

If you run `pnpm dev` before doing this, a `predev` hook prints a one-line reminder to go do it first; it's silent once `SELF_DESTRUCT.md` is gone.

If you'd rather set the wiki up by hand, skip `SELF_DESTRUCT.md`, delete it (and the `predev` script in `app/package.json`), and follow [`SCHEMA.md`](./SCHEMA.md) directly.

## Layout

The vault and the site are separate on purpose — you can adopt the wiki pattern without pulling in Ecopages, or add the site later without touching your pages:

```
llm-wiki/
  wiki/              # agent-written pages (you read, the agent writes)
  sources/           # immutable raw inputs
  index.md           # content catalog for agents
  log.md             # append-only ingest/query/lint log
  SCHEMA.md          # conventions and workflows
  AGENTS.md          # agent contract
  SELF_DESTRUCT.md   # one-time bootstrap script, deletes itself after setup
  .agents/           # Ecopages, Radiant, and Radiant UI skill packs
  app/               # optional Ecopages site (self-contained Node package)
```

Do not edit `app/src/content/wiki` or `app/src/content/wiki-sort-order.json` by hand. They are generated from `wiki/` during `pnpm dev` and `pnpm build`, and a page you delete disappears from them on the next run. The site serves each file in `sources/` as it is, at `/sources/<name>.md`. `index.md` is also generated on ingest from page `summary` fields; do not edit it by hand.

## Site commands

From `app/`:

```bash
cd app
pnpm install
pnpm dev
pnpm build
pnpm start
pnpm preview
pnpm sync:obsidian
pnpm lint:wiki
```

Open `/` after starting the dev server. That is the catalog of wiki pages.
`/wiki` redirects there. Set `WIKI_HOME_SLUG` to land on a specific wiki page
instead of the catalog.

Before you publish the site, set `ECOPAGES_BASE_URL` to its public address, in the environment or in `app/.env`. Canonical links, `sitemap.xml` and `llms.txt` use it, and it defaults to `http://localhost:3333`.

The `pnpm` commands load `app/.env`. A server started directly does not: pass the file with `node --env-file=.env dist/server/app.mjs`.

## Diagrams

A fenced `mermaid` block in a wiki page is rendered to inline SVG at build time with [Pele](https://pele.run), the renderer Obsidian uses. The browser receives plain SVG and no diagram JavaScript, and colours follow the light and dark theme. An invalid diagram fails `pnpm dev` and `pnpm build` with the file and the line and column of the error. Pele supports the common Mermaid diagram types; others fail the same way.

## Agent markdown

```bash
curl -sH 'Accept: text/markdown' http://localhost:3333/wiki/app/demo
curl -s http://localhost:3333/wiki/app/demo.md
curl -s http://localhost:3333/api/wiki/app/demo
curl -s 'http://localhost:3333/api/search?q=demo'
```

The static `preview` server supports the generated `.md` twins and browser search index, but it does not serve `/api/search`, `/api/wiki/...`, or request-header negotiation. Use `dev` or `start` for those server features.

See [SCHEMA.md](./SCHEMA.md) for page categories, frontmatter, ordering, and maintenance. Site architecture: [app/README.md](./app/README.md).

## Agent skills

The vault contract is [AGENTS.md](./AGENTS.md). The Ecopages site in `app/` also ships framework skill packs at the vault root:

- [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md))
- [Building with Radiant UI](.agents/skills/radiant-ui/SKILL.md) ([hosted](https://radiant-ui.ecopages.app/skill/SKILL.md))
- [Radiant reactive hosts](.agents/skills/radiant/SKILL.md) ([hosted](https://radiant.ecopages.app/skill/SKILL.md))

Index: [`.agents/README.md`](.agents/README.md).
