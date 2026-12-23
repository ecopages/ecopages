import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base.layout.stream.ts';
import type { BoundaryContext } from '../../integration/streaming.serve.ts';
import { waitFor } from '../lib/gates.ts';

const after = async (request: string | string[] | undefined, name: string, html: string) => {
	await waitFor(request, name);
	return html;
};

export default eco.page<BoundaryContext, string>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Report', description: 'Report' }),
	render: ({ boundary, query }) => {
		const request = query?.gate;
		const fallback = (name: string) => ({ fallback: `<p data-testid="${name}-fallback">Loading ${name}</p>` });
		return `<h1>Report</h1>
<section id="first">${boundary(() => after(request, 'first', '<p data-testid="first">First content</p>'), fallback('first'))}</section>
<section id="second">${boundary(() => after(request, 'second', '<p data-testid="second">Second content</p>'), fallback('second'))}</section>
<section id="nested">${boundary(async ({ boundary: inner }) => {
			await waitFor(request, 'outer');
			return `<div data-testid="outer">Outer content ${inner(() => after(request, 'inner', '<span data-testid="inner">Inner content</span>'), fallback('inner'))}</div>`;
		}, fallback('outer'))}</section>
<table><tbody data-testid="rows">${boundary(() => after(request, 'row', '<tr><td>42</td></tr>'), { fallback: '<tr><td data-testid="row-fallback">Loading row</td></tr>' })}</tbody></table>
<section id="failing">${boundary(async () => {
			await waitFor(request, 'failing', 50);
			throw new Error('boundary failed on purpose');
		}, fallback('failing'))}</section>
<section id="last">${boundary(() => after(request, 'last', '<p data-testid="last">Last content</p>'), fallback('last'))}</section>`;
	},
});
