import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import type { ReactNode } from 'react';
import { barrelLabel } from '@/lib/cycle-barrel';

/**
 * The Page and its barrel import each other, so a hot update of either reaches an import cycle. The Page counts its
 * own evaluations in the browser: a second instance of it, named by another URL than its barrel imports it by, shows
 * as a count the edits do not explain.
 */
if (typeof document !== 'undefined') {
	const root = document.documentElement;
	root.dataset.cycleEvaluations = String(Number(root.dataset.cycleEvaluations ?? '0') + 1);
}

export const pageLabel = 'cycle-page';

export default eco.page<{}, ReactNode>({
	layout: BaseLayout,
	render: () => (
		<div data-testid="cycle-page">
			<h1>{barrelLabel()}</h1>
		</div>
	),
});
