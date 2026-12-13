/**
 * Registers every element the kit's layouts and components render, for the site's SSR script
 * (`{ src: '@ecopages/docs-kit/elements', ssr: true }` in its Html), so the server renders them and the browser
 * upgrades them: the code tabs, the colour-scheme toggle, Copy for LLM, the version picker and banner, and radiant-ui's alert, breadcrumb, button,
 * command palette, sidebar and table of contents.
 *
 * @remarks
 * `<docs-search>` touches the DOM when it loads, so `@ecopages/docs-kit/client` registers it in the browser only.
 */
import './code-tabs.tsx';
import './copy-for-llm.tsx';
import './docs-layout.ts';
import './theme-toggle.ts';
import './versions.tsx';
import '@ecopages/radiant-ui/command-palette';
