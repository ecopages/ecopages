# @ecopages/lit

Integration plugin for [Lit](https://lit.dev/) in Ecopages. Use it when Lit should own `.lit.tsx` routes or when another integration needs Lit to render nested custom-element boundaries.

## Installation

```bash
bun add @ecopages/lit lit @lit-labs/ssr @lit-labs/ssr-client
```

`lit` 3, `@lit-labs/ssr` 3 and `@lit-labs/ssr-client` 1 are required peer dependencies.

## Usage

Register `litPlugin()` in your `eco.config.ts`.

```ts
import { defineConfig } from '@ecopages/core/config';
import { litPlugin } from '@ecopages/lit';

export default defineConfig({ integrations: [litPlugin()] });
```

Lit also works well alongside an HTML-first renderer such as `@ecopages/kitajs` when you want Lit to own only the nested custom elements. Install it with `bun add @ecopages/kitajs @kitajs/html`:

```ts
import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { litPlugin } from '@ecopages/lit';

export default defineConfig({ integrations: [kitajsPlugin(), litPlugin()] });
```

This setup lets Kita own the page shell while Lit owns the nested Lit component boundaries.

## Page props and request locals

Lit page components receive the resolved page props, with Params and Query, and no request locals. To use request locals, declare `cache: 'dynamic'` and `middleware` on the page, read the locals in its `props` hook and return what `render` needs. The document shell receives the resolved page props, and a layout receives what its entry's `props` factory returns.

## What This Integration Owns

- `.lit.tsx` route files.
- Nested Lit component boundaries rendered inside pages owned by other integrations.
- The Lit hydration support required for SSR custom elements and declarative shadow DOM: `@ecopages/lit/hydrate-support`, a module script placed first in `document.head`. It patches the `lit` installed beside `@ecopages/lit`, so keep one copy of `lit` in the app.

## Components

Define the element in a browser script and declare the script on an `eco.component()` in a `.lit.tsx` file:

```ts
// src/components/lit-counter.script.ts
import { html, LitElement } from 'lit';

class LitCounter extends LitElement {
	static properties = { count: { type: Number } };
	declare count: number;

	render() {
		return html`<button @click=${() => this.count++}>${this.count}</button>`;
	}
}

customElements.define('lit-counter', LitCounter);
```

```ts
// src/components/lit-counter.lit.tsx
import { eco } from '@ecopages/core';
import { html } from 'lit';

export const LitCounter = eco.component({
	dependencies: {
		scripts: [{ src: './lit-counter.script.ts', ssr: true, lazy: { 'on:visible': true } }],
	},
	render: (props: { count: number }) => html`<lit-counter count=${props.count}></lit-counter>`,
});
```

`StyledMixin` from `@ecopages/lit/styled-mixin` attaches styles given as strings to a `LitElement`.

`ssr: true` also runs the script on the server, so the element renders with its shadow DOM, on a page of any Integration. `lazy` delays only the browser. In the browser the element keeps the server's shadow root and hydrates in place.

## Streaming

A Lit Page does not stream: with `stream: true` it is still sent as one finished document. To stream a page that shows Lit elements, let Ecopages JSX, Kita, React or Solid own the Page, and load the slow data in a component of that Integration. See [the Lit docs](https://ecopages.app/docs/integrations/lit#streaming).

## Custom-element registration

On the server, a development reload of a Lit custom element replaces the previous definition on the SSR registry. A second definition during production SSR throws. The browser registry cannot replace a tag.

The [Lit docs](https://ecopages.app/docs/integrations/lit) cover options, using the component in pages of other integrations, streaming and static export.
