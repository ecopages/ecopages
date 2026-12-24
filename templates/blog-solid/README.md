# Blog Solid template

A content-driven Solid blog on [Ecopages](https://ecopages.app). `@ecopages/content-processor` owns frontmatter and sorting. Each post is sent at once and its comments stream in after it.

## Setup

```bash
npm install
npm run dev
```

The template runs without external services. Posts live in `src/content/posts` and double as guides to Ecopages, the content processor, RSS, and sitemap generation. Each MDX file uses `title`, `description`, `excerpt`, ISO `date` (`YYYY-MM-DD`), and an `image` import name from `ecopages:images`. Posts are sorted newest-first by `date`. Pages call `resolvePostImage()` to map frontmatter to explicit named imports for `EcoImage`. Allowed import names live in `src/content/post-image-imports.ts` so config can validate the schema without loading the virtual module.

The Generated File in `src/pages/rss.xml.file.ts` renders the sorted posts at `/rss.xml` on each development request. A build writes `dist/client/rss.xml` and lists it in `sitemap.xml` through `extraUrls`. Set `ECOPAGES_BASE_URL` to your production origin before building so both files link to the deployed site.

## Posts and comments

The post Page, `src/pages/posts/[slug].tsx`, is rendered for each request:

- **The post** is MDX, which Ecopages JSX renders. `src/components/post-body.eco.tsx` loads it, and the Solid Page puts it in place with `EcoEmbed`. The browser keeps that HTML and loads no code for it.
- **The comments** come from `src/data/comments.ts`, a stand-in that answers after two seconds. `<Loading>` shows a fallback until then.

The comments stream in production, when you open a post by its URL. `npm run dev` and a followed link get the finished Page:

```bash
npm run build
npx ecopages start
```

`npm run preview` serves only the static Pages, so it has no posts.

To customize the site, start with `src/pages/index.tsx`, the post Page, and the shared styles under `src/pages` and `src/styles`. Skill packs live in `.agents/skills`.

## Agent skills

[AGENTS.md](./AGENTS.md). Pack in this template: [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md)).

Index: [`.agents/README.md`](.agents/README.md). Docs index: [ecopages.app/llms.txt](https://ecopages.app/llms.txt).
