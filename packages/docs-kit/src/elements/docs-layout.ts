/** Registers the radiant-ui elements the docs layout renders, and scrolls the article to the top after a client navigation. */
import { isServer } from '@ecopages/radiant/is-server';
import '@ecopages/radiant-ui/alert';
import '@ecopages/radiant-ui/breadcrumb';
import '@ecopages/radiant-ui/button';
import '@ecopages/radiant-ui/sidebar';
import '@ecopages/radiant-ui/toc';

const docsContentSelector = '.docs-layout__content';

type DocsNavigationEvent = CustomEvent<{ url: URL }>;

function scrollDocsToTop(): void {
	document.querySelector<HTMLElement>(docsContentSelector)?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
}

if (!isServer) {
	document.addEventListener('eco:after-swap', (event) => {
		const { url } = (event as DocsNavigationEvent).detail;
		if (url.hash) {
			return;
		}

		scrollDocsToTop();
	});
}
