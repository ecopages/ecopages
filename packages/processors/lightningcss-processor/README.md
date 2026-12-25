# @ecopages/lightningcss-processor

A stylesheet Processor for Ecopages that runs [Lightning CSS](https://lightningcss.dev): it bundles `@import`, lowers modern CSS for the browsers you target, and minifies. It also scopes CSS Modules.

## When to pick it

- Pick this package for plain CSS: nesting, `color-mix()`, `@import` with `layer()`, `supports()` and media conditions, lowered for your browser targets in one step.
- Pick this package with the [Tailwind v4 preset](#tailwind-v4) to run Tailwind v4 with Lightning CSS targets, bundling and CSS Modules, and no PostCSS.
- Pick [`@ecopages/postcss-processor`](../postcss-processor) when your setup is built on PostCSS plugins, and for Tailwind v3.

An app has one stylesheet Processor, so this one replaces the PostCSS Processor; it does not run after it.

## Installation

```bash
bun add @ecopages/lightningcss-processor
```

## Usage

```typescript
// eco.config.ts
import { defineConfig } from '@ecopages/core/config';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';

export default defineConfig({
	processors: [lightningCssProcessorPlugin({ targets: ['chrome >= 90', 'safari >= 15'] })],
});
```

## Tailwind v4

```bash
bun add -d @tailwindcss/node @tailwindcss/oxide tailwindcss
```

```typescript
// eco.config.ts
import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';

export default defineConfig({
	processors: [
		lightningCssProcessorPlugin({
			...tailwindV4Preset({ referencePath: path.resolve(import.meta.dirname, 'src/styles/tailwind.css') }),
			targets: ['chrome >= 112', 'safari >= 16.4'],
		}),
	],
});
```

`referencePath` is the stylesheet that contains `@import "tailwindcss";`. The three packages are optional peer dependencies, version 4 or later, which only the preset needs.

## Options

All options are optional: `targets`, `minify`, `drafts`, `nonStandard`, `include`, `exclude`, `visitor`, `plugins`, `errorRecovery`, `filter` and `cssModules`.

Without `targets`, the CSS is lowered for the app's browserslist config, and is not lowered when there is none. `targets: false` turns lowering off. The CSS is minified in production.

Sass-style suffix nesting, such as `.button { &--primary { ... } }`, fails the build. The `suffixNesting()` plugin from `@ecopages/lightningcss-processor/plugins/suffix-nesting` allows it.

## CSS Modules

A stylesheet named `*.module.css` is a CSS Module, scoped by this processor:

```tsx
import styles from './button.module.css';

export const Button = () => <button class={styles.primary}>Save</button>;
```

The [Lightning CSS Processor docs](https://ecopages.app/docs/ecosystem/lightningcss-processor) describe each option, plugins, how `@import` and `url()` resolve, typed class names and errors.
