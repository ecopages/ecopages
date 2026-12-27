# Processors and Plugins

## Contents

- Plugin lifecycle
- Shipped processors
- Custom processors
- Custom integrations
- Source transforms
- Extension point comparison

## Plugin lifecycle

Core owns ordering. During config finalization (when `createApp()` loads `eco.config.ts`):

1. Core reads each loader, then each Processor's, then each Integration's `plugins(app)` once. It is a pure read with no I/O, and plugins declare `environments` (`['browser']` for browser-only; omitted means both)
2. App build manifest is sealed; build plugin registrations are validated here

Nothing else of a Processor or Integration runs during finalization. In `ecopages dev`, `build`, `preview` and `types`, core gives each Processor its app config and calls `setup()`; Integrations are activated before their renderers are created. `ecopages start` and `preview --serve-only` set no Processor up: what a Page needs from one is already in `dist/`. For development, core calls Integration `hmr(ctx)` with `{ appConfig, runtime }`; Integration `setup(ctx)` receives that same context.

Core calls `teardown()` for activated Integrations after static-export releases and when the app stops or the development server restarts. It waits for in-flight `setup()` calls first. On stop or restart it also waits for active prewarm renders and in-flight page-cache regenerations. Processors have no `teardown()` hook.

Static export calls optional Integration `staticExport(ctx)` hooks before generating pages. A hook may return a release function; core awaits releases in reverse order after export, including when generation fails, then calls `teardown()` for activated Integrations.

## Shipped processors

### Lightning CSS and PostCSS

Setup: see [styling.md](styling.md#tailwind-v4-setup). `@ecopages/lightningcss-processor` is the default stylesheet Processor: Tailwind v4 through its preset, browser `targets`, and CSS Modules. `@ecopages/postcss-processor` stays for PostCSS plugins and Tailwind v3. Register only one. Neither is needed to import CSS: `import './styles.css'` and `import styles from './styles.css'` work without one, and a registered Processor runs on the file first.

### Image processor

```typescript
import { imageProcessorPlugin } from '@ecopages/image-processor';

imageProcessorPlugin();
```

Import the image file itself, from any folder, and pass it to `EcoImage` from `@ecopages/image-processor/component/jsx`, `/react`, `/solid` or `/html`:

```tsx
import { EcoImage } from '@ecopages/image-processor/component/jsx';
import plant from './plant.jpg';

<EcoImage src={plant} alt="A plant" width={600} class="card-image" />;
```

`alt` is required; use `alt=""` for decoration. The height follows from the width. Set `priority` on the image a visitor sees first. `EcoImage` writes no styles: size and crop with CSS, and keep `img { max-width: 100%; height: auto; }`. The options are `widths`, `quality` and `format`. For front matter images, list the fields in the collection: `images: ['cover']`, with `cover: ./cover.jpg`.

## Custom processors

Extend `Processor` from `@ecopages/core/processor`:

```typescript
import {
	Processor,
	type EcoBuildPlugin,
	type ProcessorConfig,
	type StylesheetTransformResult,
} from '@ecopages/core/processor';

class CustomProcessor extends Processor {
	constructor(config: Omit<ProcessorConfig, 'name'>) {
		super({
			name: 'custom-processor',
			capabilities: [{ kind: 'stylesheet', extensions: ['*.css'] }],
			...config,
		});
	}

	override plugins(): EcoBuildPlugin[] {
		return [];
	}

	override async setup(): Promise<void> {
		// Generation, config loading and cache warming
	}

	override async transformStylesheet(css: string, file: string): Promise<StylesheetTransformResult> {
		return { css, dependencies: [] };
	}
}

export const customProcessorPlugin = (config?: Omit<ProcessorConfig, 'name'>) => new CustomProcessor(config ?? {});
```

Use `capabilities` to participate in the asset pipeline. Each capability can declare `filter: RegExp` in addition to `extensions`. Stylesheet processing also needs `transformStylesheet(css, file)`; a processor without it is skipped. `transformStylesheet` receives `.css` files and the extensions the stylesheet capability declares, and returns `{ css, dependencies }`: `dependencies` are the absolute paths of the files the transform read, of which core keeps the stylesheets (from PostCSS `dependency` messages or Lightning CSS `dependencies`, never a regex), and core rebuilds the stylesheet and its importers when one changes. In development core prewarms, caches, writes and refreshes stylesheets; a stylesheet processor implements `invalidateStylesheets(files)` to name the stylesheets a change to other files makes stale (for example Tailwind class scanning in TSX), returning paths or `'all'`. Declare capabilities for file types the processor owns as build assets (for example stylesheets or images). Use `watch.extensions` for notifications that should not block server invalidation or HMR, and `IClientBridge` in watch callbacks for other live updates. First-party stylesheet processors run `stylesheetProcessorContract` from `@ecopages/core/processor/contract`.

## Custom integrations

An integration has two entries. `./serve` exports `createServeIntegration(options)`, imports only `@ecopages/core/integration`, and is all a production server loads:

```typescript
import { createIntegrationRenderer, defineServeIntegration } from '@ecopages/core/integration';

const CustomRenderer = createIntegrationRenderer('custom-integration');

export function createServeIntegration(options: { extensions?: string[] } = {}) {
	return defineServeIntegration({
		name: 'custom-integration',
		extensions: options.extensions ?? ['.custom'],
		renderer: (base) => new CustomRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: true,
		integrationDependencies: [],
	});
}
```

The main entry names that module and its JSON-serializable options:

```typescript
import { defineIntegration } from '@ecopages/core/integration/build';
import { createServeIntegration } from './serve.ts';

export const customPlugin = defineIntegration({ module: 'custom-integration/serve', createServeIntegration });
```

`createIntegrationRenderer(name, hooks)` takes optional hooks; keep a renderer subclass only when no hook covers the need. An extension ending in a role suffix (`.api`, `.file`, `.server` or `.script` before `.ts`, `.tsx`, `.js` or `.jsx`) fails config.

Class-based integrations extend `IntegrationPlugin` from `@ecopages/core/integration/build`, pass `super({ serve: { module, options }, serveIntegration: createServeIntegration(options) })`, and split build declarations (`plugins(app)`, no I/O) from runtime work (`setup`). Overrides of `setup(ctx)` must `await super.setup(ctx)` first; it creates the asset service the renderer needs. For Page files that are not JavaScript modules, implement `compilePageModule(filePath, appConfig)` and set `acceptsParams: false` in the serve half.

Add framework-specific renderer options in the serve half's `renderer(base)`. Override `hmr(ctx)` to register development strategies, and `staticExport(ctx)` when build-time work needs a release function. A browser package that generated scripts import needs no declaration in production; in development, declare it with `getVendorEntries`.

## Source transforms

A build plugin rewrites module source with its `transform` hook. Register it in `loaders`, or return it from a processor's or integration's `plugins(app)`:

```typescript
import { defineConfig } from '@ecopages/core/config';

export default defineConfig({
	rootDir: process.cwd(),
	loaders: [
		{
			name: 'banner-transform',
			setup(build) {
				build.transform({ filter: /entry\.tsx$/ }, (code) => ({ code: `/* banner */\n${code}` }));
			},
		},
	],
});
```

Plugin names must be unique per environment; a name registered twice fails with an error naming both sources. Browser builds run plugins that also apply to the server first, then browser-only plugins, whatever the registration order.

Plugins transform in plugin order: loaders, processors, then integrations. Core's own transforms (component identity, then `import.meta` in server builds) run after them. Prefer `transform` over a competing `onLoad` when the change is a pure source rewrite.

## Extension point comparison

| Mechanism                                            | Use when                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| `EcoBuildPlugin` (`transform`)                       | Source rewrites, with an optional source map                                      |
| `EcoBuildPlugin` (`module` / `onLoad` / `onResolve`) | Virtual modules (`build.module(specifier, cb)`), custom loaders, resolve behavior |
| Processor `plugins(app)`                             | File processing in server and browser builds                                      |
| `plugins(app)` with `environments: ['browser']`      | Browser-only bundling, framework transforms and import aliasing                   |
