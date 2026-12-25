# Ecopages Lit JSX template

A KitaJS and Lit Integration template for [Ecopages](https://ecopages.app). The home Page is a Lit Page (`.lit.tsx`), the Layout, the card and the error Pages are KitaJS (`.kita.tsx`), and the counter is a Lit custom element.

## Getting started

```bash
pnpm install
# or npm install / bun install
```

```bash
pnpm dev
# or npm run dev / bun dev
```

Open [http://localhost:3000](http://localhost:3000).

## Structure

- `src/pages` — Filesystem Routes: the Lit home Page, MDX Pages and KitaJS error Pages
- `src/components` — the Lit counter, the KitaJS card and logo, and the theme toggle
- `src/lib` — shared utilities such as `cx`
- `src/layouts` — Layout shell and navigation
- `.agents/skills` — agent skill packs for this app

No external services are required. Start customization in `src/pages/index.lit.tsx` and `eco.config.ts`.

The image showcase keeps the shared-element transition between `/image` and `/image-detail`. The Layout starts the browser router so those transitions work during client-side navigation.

## Agent skills

[AGENTS.md](./AGENTS.md). Pack in this template: [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md)). KitaJS and Lit: `.agents/skills/ecopages/reference/integrations.md`.

Index: [`.agents/README.md`](.agents/README.md). Docs index: [ecopages.app/llms.txt](https://ecopages.app/llms.txt).

## Documentation

- [Ecopages documentation](https://ecopages.app)
- [Ecopages GitHub repository](https://github.com/ecopages/ecopages)

## Build

```bash
pnpm build
# or npm run build / bun run build
```
