# Blog React template

A content-driven React blog on [Ecopages](https://ecopages.app). `@ecopages/content-processor` owns frontmatter, sorting, and MDX post rendering.

## Setup

```bash
npm install
npm run dev
```

The template runs without external services. Posts live in `src/content/posts` and double as guides to Ecopages, the content processor, RSS, and sitemap generation. Each MDX file uses `title`, `description`, `excerpt`, ISO `date` (`YYYY-MM-DD`), and an `image` import name from `ecopages:images`. Posts are sorted newest-first by `date`. Pages call `resolvePostImage()` to map frontmatter to explicit named imports for `EcoImage`. Allowed import names live in `src/content/post-image-imports.ts` so config can validate the schema without loading the virtual module.

On startup, `app.ts` writes an RSS feed to `src/public/rss.xml`; restart dev or run a build after changing posts to regenerate it. Production builds also emit `sitemap.xml` (error pages excluded; `/rss.xml` listed via `extraUrls`). Set `ECOPAGES_BASE_URL` to your production origin before `ecopages build` so both files use absolute URLs.

The content processor validates that frontmatter at scan time. `reactPlugin` also needs `withContentMdxPlugins()` so MDX compile strips the `---` block instead of rendering it as content. See `src/lib/mdx-plugin-options.ts`.

The post Page renders each post's MDX component through a lazy React component: the server sends it in the HTML, hydration keeps that HTML, and client navigation keeps the current post on screen until the next one has loaded. Markdown, React components, and components from other configured Ecopages Integrations therefore work in a post exactly as they do in a normal React MDX Page; declare component dependencies in MDX as usual.

To customize the site, start with `src/pages/index.tsx`, the dynamic post Page in `src/pages/posts/[slug].tsx`, and the shared styles under `src/pages` and `src/styles`. Skill packs live in `.agents/skills`.

## Agent skills

[AGENTS.md](./AGENTS.md). Pack in this template: [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md)). React MDX ownership: `.agents/skills/ecopages/reference/integrations.md`.

Index: [`.agents/README.md`](.agents/README.md). Docs index: [ecopages.app/llms.txt](https://ecopages.app/llms.txt).
