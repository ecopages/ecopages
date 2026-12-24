---
'@ecopages/codemod': minor
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/react-router': minor
---

A React Page hydrates when `reactPlugin` has `router: ecoRouter()` or `explicitGraph: true`. Ecopages now writes the page data script of every such Page itself. Before, with a router, `src/includes/html.tsx` had to render `<EcoPropsScript>`, and an app without it, such as one made from the `react`, `react-postcss` or `react-shadcn` template since 0.11.0, showed Pages where no control responded.

To migrate, run this from the project root:

```bash
npx @ecopages/codemod migrate-react-html-template
```

The codemod does both changes below. It leaves an app it cannot migrate safely, such as one whose layout has attributes on `<body>` or that renders `<body>` with another Integration, and prints the file and the step to do by hand.

**Breaking:** `EcoPropsScript` and the `pageModuleUrl` prop of the HTML template are gone. Remove both from `src/includes/html.tsx`:

```diff
-import { EcoPropsScript } from '@ecopages/react-router';

-	render: ({ children, metadata, headContent, pageProps, pageModuleUrl }) => (
+	render: ({ children, metadata, headContent }) => (
 		<html>
 			<Head metadata={metadata}>
 				{headContent}
-				<EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />
 			</Head>
```

**Breaking:** a React Page that hydrates, and its layouts, can no longer render `<body>` or `<html>`. Either froze the browser tab as soon as a visitor typed in a text field, and is now an error that names the page and its layouts. An app made from one of the three templates needs this change:

1. Render `<body>{children}</body>` in `src/includes/html.tsx`, and return a fragment from the layout.
2. Move the class and other attributes of the layout's `<body>` to the new `<body>`, or to an element inside the layout when layouts differ.
3. Take `<html>` and `<body>` out of HTML you insert with `dangerouslySetInnerHTML`, such as a full document from a CMS. It fails like a layout does, although the browser ignores the tags there. Insert only what is inside `<body>`. Tags in escaped text, such as a code sample, are fine.
4. Open every page with `cache: 'dynamic'` and every view you render with `ctx.render` in `ecopages dev`. `ecopages build` does not render those, so it passes, and they fail on request.

An HTML template with no `<head>` is also an error around a React Page that hydrates.

**Breaking:** the `documentShellProps` hook of a custom Integration no longer takes `documentProps`. It returns only `pageProps`.
