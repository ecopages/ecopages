# Getting Started

## Contents

- Interactive init
- Installation
- Configuration
- Required files
- Package scripts

## Interactive init

```sh
npx ecopages init
```

One-shot examples:

```sh
# Minimal JSX starter
npx ecopages init ecopages-app && cd ecopages-app && pnpm install && pnpm dev

# Blog (Ecopages JSX)
npx ecopages init blog-jsx --template blog-jsx && cd blog-jsx && pnpm install && pnpm dev

# Blog (React)
npx ecopages init blog-react --template blog-react && cd blog-react && pnpm install && pnpm dev

# Blog (Solid), with comments that stream in
npx ecopages init blog-solid --template blog-solid && cd blog-solid && pnpm install && pnpm dev

# Full-stack (React + Better Auth + Drizzle); set BETTER_AUTH_SECRET in .env
npx ecopages init react-better-auth --template react-better-auth && cd react-better-auth && pnpm install && cp .env.example .env && pnpm db:generate && pnpm db:migrate && pnpm dev
```

Other `--template` IDs: `jsx` (the default), `jsx-postcss`, `jsx-css-modules`, `html`, `react`, `react-postcss`, `react-shadcn`, `solid`, `lit-jsx`, `radiant`, `docs-starter`, `electrobun`, `llm-wiki`, `eco-commerce`, `ecoshop`.

Ecopages needs Node `^24.22.0 || >=26.0.0`. The app runs on Node by default. Launch the same commands through Bun (`bunx ecopages init`, `bun dev`) or pass `--runtime bun` to run it on Bun.

## Installation

```bash
pnpm add @ecopages/core @ecopages/ecopages-jsx @ecopages/jsx @ecopages/radiant
pnpm add -D ecopages @ecopages/lightningcss-processor @tailwindcss/node @tailwindcss/oxide tailwindcss typescript @types/node
```

pnpm 11 stops at the unapproved install script of esbuild, which `ecopages` brings in. `ecopages init` approves it. In a project made by hand, first write a `pnpm-workspace.yaml` with `packages: ['.']` and `allowBuilds: { esbuild: true }`. Inside a pnpm workspace, add `allowBuilds` to the file at its root and create none in the app, which would cut it off from the workspace.

`ecopages` provides the CLI. `@ecopages/jsx` and `@ecopages/radiant` are required peers of `@ecopages/ecopages-jsx`.

## Configuration

Create `eco.config.ts`:

```typescript
import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';

const appRoot = process.cwd();

export default defineConfig({
	rootDir: appRoot,
	defaultMetadata: {
		title: 'Your Site Title',
		description: 'Your site description',
	},
	integrations: [ecopagesJsxPlugin()],
	processors: [
		lightningCssProcessorPlugin({
			...tailwindV4Preset({
				referencePath: path.resolve(appRoot, 'src/styles/app.css'),
			}),
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
	],
});
```

`rootDir` defaults to the working directory. The config runs at build only and keeps its source `import.meta`, so `import.meta.dirname` in it names the app folder; in app code it names the emitted file in `dist/server/`.

`baseUrl` in the config is the canonical origin. It wins when set; otherwise `--base-url` or `ECOPAGES_BASE_URL` (the flag exports the variable) supplies it, then the default: the origin `ecopages dev` listens on, after any port fallback, or `http://localhost:3000` for `ecopages build` and `ecopages start`. Set it to the production URL when canonical links or the Sitemap need it, and build absolute URLs with `toAbsoluteUrl(path)` from `@ecopages/core`, which adds `basePath` to the origin `getBaseUrl()` returns, or from `appConfig.baseUrl`, which a Page's `metadata` hook and a Generated File's `content` receive, instead of reading `process.env.ECOPAGES_BASE_URL` in each component. In the browser `getBaseUrl()` is `location.origin`, so use it in head metadata, not in markup a client hydrates.

## Required files

**`app.ts`** — the entry the CLI runs (change it with `--entry-file`):

```typescript
import { createApp } from '@ecopages/core/create-app';

const app = await createApp();

await app.start();
```

**`tsconfig.json`** — at least `"jsx": "react-jsx"`, `"jsxImportSource": "@ecopages/jsx"`, `"moduleResolution": "bundler"`, and `"paths": { "@/*": ["./src/*"] }` for the `@/` imports used across this skill, and `"types": ["node"]`. It also includes the types entry, which Ecopages generates from `eco.config.ts` and which types CSS, MDX, image, content and env imports:

```json
"include": [".eco/types.d.ts", "**/*"]
```

**`src/includes/html.tsx`** — the Html shell every `eco.page()` renders inside. It also loads the global stylesheet:

```tsx
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import '../styles/app.css';

export default eco.html<JsxRenderable>({
	render: ({ children, metadata }) => (
		<html lang="en">
			<head>
				<meta charset="UTF-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>{metadata.title}</title>
			</head>
			<body>{children}</body>
		</html>
	),
});
```

**`src/pages/index.tsx`** — the first Page; see [core.md](core.md#pages-and-views).

## Package scripts

```json
{
	"scripts": {
		"dev": "ecopages dev",
		"build": "ecopages build",
		"preview": "ecopages preview",
		"start": "ecopages preview",
		"typecheck": "ecopages types && tsc --noEmit"
	}
}
```

The CLI sets `NODE_ENV=production` for `build`, `preview`, `start` and `types`.

`ecopages start` runs the server bundle. Apps with API handlers, WebSocket handlers, Endpoint files, Dynamic or revalidating Pages, or Pages with middleware build one. The build loads Filesystem Pages from their emitted modules before bundling. A Page load error fails the build even with `--keep-going`. A static-only app can use `ecopages preview` or deploy `dist/client/` to a static host.
