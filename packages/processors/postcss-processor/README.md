# @ecopages/postcss-processor

A stylesheet Processor for Ecopages that runs [PostCSS](https://postcss.org), with presets for Tailwind CSS v3 and v4.

An app has one stylesheet Processor. [`@ecopages/lightningcss-processor`](../lightningcss-processor/README.md) is the other one: it runs Tailwind v4 without PostCSS and supports CSS Modules.

## Installation

```bash
bun add @ecopages/postcss-processor
```

## Usage

Integrate the processor into your `eco.config.ts` using a preset.

### Tailwind v4 Preset

```bash
bun add -d @tailwindcss/postcss tailwindcss
```

```typescript
// eco.config.ts
import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
import { tailwindV4Preset } from '@ecopages/postcss-processor/presets/tailwind-v4';

export default defineConfig({
	processors: [
		postcssProcessorPlugin(
			tailwindV4Preset({
				// The stylesheet that contains `@import "tailwindcss";`
				referencePath: path.resolve(process.cwd(), 'src/styles/app.css'),
			}),
		),
	],
});
```

### Tailwind v3 Preset

```bash
bun add -d tailwindcss@3
```

The other PostCSS plugins of both presets come with this package.

```typescript
// eco.config.ts
import { defineConfig } from '@ecopages/core/config';
import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
import { tailwindV3Preset } from '@ecopages/postcss-processor/presets/tailwind-v3';

export default defineConfig({ processors: [postcssProcessorPlugin(tailwindV3Preset())] });
```

## Your own plugins

Install the plugins you import, here with `bun add -d autoprefixer`, and pass their instances:

```typescript
import autoprefixer from 'autoprefixer';
import { defineConfig } from '@ecopages/core/config';
import { postcssProcessorPlugin } from '@ecopages/postcss-processor';

export default defineConfig({
	processors: [postcssProcessorPlugin({ plugins: { autoprefixer: autoprefixer() } })],
});
```

A `postcss.config.{js,cjs,mjs,ts}` in the app root replaces the plugins of the options. It must export plugin instances too.

The [PostCSS Processor docs](https://ecopages.app/docs/ecosystem/postcss-processor) cover the other options, adding a plugin to a preset, browser support, package stylesheets, errors and processing CSS from your own code.
