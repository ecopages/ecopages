/**
 * Starts what every page of a docs site runs in the browser only, for the site's Browser Script: the browser router,
 * the code copy buttons, the heading anchors and `<docs-search>`.
 *
 * @remarks
 * Each touches the DOM when it starts, so this cannot be an SSR script; the elements the server renders are in
 * `@ecopages/docs-kit/elements`.
 */
import { createRouter } from '@ecopages/browser-router/client';
import { registerCodeCopy, registerHeadingAnchors } from '@ecopages/docs-kit/components';
import '@ecopages/docs-kit/search/docs-search';

createRouter();
registerCodeCopy();
registerHeadingAnchors();
