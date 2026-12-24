# Ecopages Solid template

A Solid 2 template for [Ecopages](https://ecopages.app), with a streamed Page, optimized images, view transitions, and Tailwind v4 run by Lightning CSS.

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

- `src/pages` — Filesystem Routes
- `src/components` — Solid components
- `src/data` — the stand-in for a slow service
- `src/layouts` — Layout shell
- `src/lib` — shared utilities such as the theme hotkey
- `.agents/skills` — agent skill packs for this app

No external services are required. Start customization in `src/pages/index.tsx` and `eco.config.ts`.

`d` toggles light and dark (`src/lib/theme.ts`). Until then the preference is `system`, stored in `localStorage` under `theme`. The shortcut is ignored while typing in a field.

## Streaming

`src/pages/streaming.tsx` sends its text and two fallbacks at once, then each `<Loading>` content when it is ready. It streams in production, when you open it by its URL:

```bash
pnpm start
# or npm start / yarn start / bun run start
```

`pnpm dev` and a followed link get the finished Page. `pnpm preview` serves only the static Pages, so it has no `/streaming/`.

## Agent skills

[AGENTS.md](./AGENTS.md). Pack in this template: [Building with Ecopages](.agents/skills/ecopages/SKILL.md) ([hosted](https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md)).

Index: [`.agents/README.md`](.agents/README.md). Docs index: [ecopages.app/llms.txt](https://ecopages.app/llms.txt).

## Documentation

- [Solid Integration](https://ecopages.app/docs/integrations/solid)
- [Ecopages GitHub repository](https://github.com/ecopages/ecopages)

## Build

```bash
pnpm build
# or npm run build / bun run build
```
