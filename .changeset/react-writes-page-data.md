---
'@ecopages/core': minor
'@ecopages/react': minor
'@ecopages/react-router': minor
---

A React Page with a router now hydrates whatever its HTML template renders: Ecopages writes the page data script itself. Before, `src/includes/html.tsx` had to render `<EcoPropsScript>`, and an app without it, such as one made from the `react`, `react-postcss` or `react-shadcn` template since 0.11.0, showed Pages where no control responded.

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

**Breaking:** a layout of a React Page that hydrates can no longer render `<body>`. It froze the browser tab as soon as a visitor typed in a text field, and is now an error in `ecopages build` and `ecopages dev` that names the layout. Render `<body>{children}</body>` in `src/includes/html.tsx` and return a fragment from the layout. An app made from one of the three templates needs this change.

An HTML template with no `<head>` is also an error around a React Page that hydrates.
