import { createElement } from 'react';

/** Whether the global hook script, which marks the root element, had run when the router imported this module. */
export const globalHookRanBeforeImport = document.documentElement.hasAttribute('data-global-hook');

export default function PageReadingGlobalHook() {
	return createElement('div', { 'data-testid': 'page-reading-global-hook' }, 'page');
}
