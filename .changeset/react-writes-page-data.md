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

It removes `EcoPropsScript`, as below. It does not edit `<body>`: move that by hand, as the second step shows.

**Breaking:** `EcoPropsScript` and the `pageModuleUrl` prop of the HTML template are gone. The codemod removes the script, its import and the parameters nothing else reads from `src/includes/html.tsx`, and names each place it leaves to you:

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

**Breaking:** a React Page that hydrates, and its layouts, can no longer render `<body>` or `<html>`. Either froze the browser tab as soon as a visitor typed in a text field, and is now an error that names the page and its layouts. Every app made from one of the three templates needs this change by hand. Render `<body>` in `src/includes/html.tsx`:

```diff
 		<html lang={language}>
 			<Head metadata={metadata}>{headContent}</Head>
-			{children}
+			<body>{children}</body>
 		</html>
```

Return a fragment from each layout of those pages, such as `src/layouts/base-layout/base-layout.tsx`:

```diff
-		<body>
+		<>
 			<header className="site-header">...</header>
 			<main>{children}</main>
-		</body>
+		</>
```

- Move the class and other attributes of the layout's `<body>` to the new `<body>`, or to an element inside the layout when layouts differ.
- Take `<html>` and `<body>` out of HTML you insert with `dangerouslySetInnerHTML`, such as a full document from a CMS. It fails like a layout does, although the browser ignores the tags there. Insert only what is inside `<body>`. Tags in escaped text, such as a code sample, are fine.
- Open every page with `cache: 'dynamic'` and every view you render with `ctx.render` in `ecopages dev`. `ecopages build` does not render those, so it passes, and they fail on request.

An HTML template with no `<head>` is also an error around a React Page that hydrates.

**Breaking:** the `documentShellProps` hook of a custom Integration no longer takes `documentProps`. It returns only `pageProps`.
