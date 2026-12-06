---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/ecopages-jsx': minor
'@ecopages/mdx': minor
'@ecopages/lit': minor
'@ecopages/kitajs': minor
---

Split every Integration into a serve entry and a build entry, so a production server can render without loading bundlers, compilers or development code. `@ecopages/react`, `@ecopages/ecopages-jsx`, `@ecopages/mdx`, `@ecopages/lit` and `@ecopages/kitajs` each export `./serve`, whose `createServeIntegration(options)` holds the renderer, the extensions and the global assets. Their main entries, which `eco.config.ts` registers, name that module and its options and add build plugins, HMR and static export. Registering an Integration in the config is unchanged.

For custom Integrations:

- `@ecopages/core/integration` now holds only what a renderer needs, plus `defineServeIntegration()`. `IntegrationPlugin`, `defineIntegration`, `mergeIntegrationOptions`, `requireBuildRuntime`, `AssetProcessingService`, `HmrStrategy`, `HmrStrategyType`, the dev transform contributor types and the build plugin and static export types move to `@ecopages/core/integration/build`.
- An Integration ships a `./serve` entry whose `createServeIntegration(options)` returns `defineServeIntegration({ name, extensions, renderer, bundlesPageDependencies, acceptsParams, integrationDependencies })`, with `renderer` a function that creates the renderer. The options must be JSON-serializable.
- `defineIntegration()` takes `{ module, createServeIntegration, jsxImportSource }`, where `module` names the serve entry, instead of `{ name, extensions, renderer }`. An `IntegrationPlugin` subclass passes `{ serve: { module, options }, serveIntegration }` to its constructor, and drops its `renderer` field, its `acceptsParams` field and any `createRenderer()` override.
- The Kita.js, Lit, MDX and Ecopages JSX Integrations no longer accept a `jsxImportSource` option.

Before, one entry held the renderer and the build Integration:

```ts
// src/my.plugin.ts
import { defineIntegration } from '@ecopages/core/integration';

export const myPlugin = defineIntegration({ name: 'my', extensions: ['.my.tsx'], renderer: MyRenderer });
```

After, `./serve` holds the renderer, and the main entry names it:

```ts
// src/serve.ts, exported as "./serve"
import { defineServeIntegration, type ServeIntegration } from '@ecopages/core/integration';

export function createServeIntegration(options: { extensions?: string[] } = {}): ServeIntegration {
	return defineServeIntegration({
		name: 'my',
		extensions: options.extensions ?? ['.my.tsx'],
		renderer: (base) => new MyRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: true,
		integrationDependencies: [],
	});
}

// src/my.plugin.ts, the main entry
import { defineIntegration } from '@ecopages/core/integration/build';
import { createServeIntegration } from './serve.ts';

export const myPlugin = defineIntegration({ module: '@acme/my-integration/serve', createServeIntegration });
```

See the upgrade guide for the Kita.js Integration as a worked example.
