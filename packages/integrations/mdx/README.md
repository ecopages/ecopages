# @ecopages/mdx

Standalone MDX integration for Ecopages third-party JSX runtimes (for example `@kitajs/html`). For React, Solid, or Ecopages JSX MDX, use the owning integration plugin instead.

## Choose your MDX path

| Runtime      | Plugin                                                       |
| ------------ | ------------------------------------------------------------ |
| React        | `reactPlugin({ mdx: {} })`                                   |
| Solid        | `solidPlugin({ mdx: {} })`                                   |
| Ecopages JSX | `ecopagesJsxPlugin({ mdx: {} })`                             |
| Third-party  | `mdxPlugin({ compilerOptions: { jsxImportSource: '...' } })` |

## Installation

```bash
bun add @ecopages/mdx @mdx-js/mdx @kitajs/html
```

`@mdx-js/mdx` 3 is a peer dependency. Install the JSX runtime you set in `compilerOptions.jsxImportSource`.

## Usage

```ts
import { defineConfig } from '@ecopages/core/config';
import { mdxPlugin } from '@ecopages/mdx';

export default defineConfig({
	integrations: [
		mdxPlugin({
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
			},
		}),
	],
});
```

`compilerOptions.jsxImportSource` is **required**. `react`, `@ecopages/jsx`, and `@solidjs/web` / `solid-js` are rejected — use `reactPlugin`, `ecopagesJsxPlugin`, or `solidPlugin` for those runtimes.

## Types

```ts
import type { JsxImportSource, KnownJsxImportSource, StandaloneMdxCompilerOptions } from '@ecopages/mdx';
```

`KnownJsxImportSource` is `'@kitajs/html' | 'react' | '@ecopages/jsx' | '@solidjs/web'`. `JsxImportSource` also accepts custom runtime strings.

Where `remarkPlugins`, `rehypePlugins`, and `recmaPlugins` go depends on the plugin:

- Standalone `mdxPlugin()` takes them inside `compilerOptions`, next to `jsxImportSource`. It has no top-level plugin lists.
- `reactPlugin({ mdx })`, `solidPlugin({ mdx })`, and `ecopagesJsxPlugin({ mdx })` take them at the top level of `mdx`, next to `compilerOptions`, and do not accept them inside `compilerOptions`. All three use the shared `MdxCompilerOptionsInput` shape exported from `@ecopages/mdx/core/utils`.

## React MDX

Do not use standalone `mdxPlugin()` for React apps:

```ts
import { reactPlugin } from '@ecopages/react';

reactPlugin({
	mdx: {},
});
```

Providing an `mdx` object enables MDX; omit it to disable MDX. Plugin lists belong at the top level next to `compilerOptions`. Install the plugins you import, here `remark-gfm`:

```ts
import remarkGfm from 'remark-gfm';

reactPlugin({
	mdx: {
		compilerOptions: { format: 'mdx' },
		remarkPlugins: [remarkGfm],
	},
});
```

`mdx.extensions` replaces `compilerOptions.mdxExtensions`. With `['.react.mdx']`, only those files compile with React, and plain `.mdx` files stay with the Integration that owns them. A content entry that React compiles is a React component, so render it from a React page; see `@ecopages/content-processor`.

## Streaming

An MDX Page cannot be a Dynamic Page, so it never streams, whichever Integration owns it. To stream a page that shows MDX content, import the MDX file into an `eco.page()` Page. See [the MDX docs](https://ecopages.app/docs/integrations/mdx#streaming).

## Reading MDX without compiling it

`@ecopages/mdx/core/ast` parses a source into the tree your remark plugins see, for build tools that read a page's structure, such as a Markdown export:

```ts
import { mdxAstToHast, parseMdxAst } from '@ecopages/mdx/core/ast';

const tree = await parseMdxAst(source, { remarkPlugins });
const hast = mdxAstToHast(tree);
```

It loads the MDX parser, so import it only from build code or a Generated File.

## Dependency discovery in MDX

Top-level imports in an MDX file are discovered as they are in a `.tsx` page, whichever plugin compiles it:

- Imports of local `eco.component()` declarations add their Dependencies to the page.
- Side-effect stylesheet imports (`import './post.css'`, `import '@/styles/post.css'`) are linked on the page and removed from the compiled module. To set an attribute such as `media`, list the file in `config.dependencies.stylesheets` instead.
- Imports inside code blocks, and dynamic imports inside functions, are left alone.

## Loader for an Integration

An Integration that owns its own MDX files builds its loader with `createMdxLoaderPlugin()` from `@ecopages/mdx/core/loader`, and reads options with the helpers of `@ecopages/mdx/core/utils`. `projectRoot` is required: pass the app's `rootDir`. `includeSourceMap: false` omits the source map. `@ecopages/mdx/core/base-path-links` holds the remark plugin that puts root-relative links under the app's `basePath`; the loader applies it when you pass `basePath`. The loader's `compile(filePath)` returns the script a document compiles to, from the cache the builds share.
