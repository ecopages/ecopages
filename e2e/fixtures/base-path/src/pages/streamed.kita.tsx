import { eco } from '@ecopages/core';
import { AutoSuspense } from '@kitajs/html/suspense';
import { LazyLate } from '@/components/lazy-late.kita';
import { BaseLayout } from '@/layouts/base-layout.kita';
import { waitFor } from '@/lib/gates';

async function Late({ request, name }: { request: string | undefined; name: string }) {
	await waitFor(request, name);
	return <p data-testid={name}>{`${name} content`}</p>;
}

async function Rows({ request }: { request: string | undefined }) {
	await waitFor(request, 'rows');
	return (
		<table>
			<tbody data-testid="rows">
				<tr>
					<td>42</td>
				</tr>
			</tbody>
		</table>
	);
}

async function Outer({ request }: { request: string | undefined }) {
	await waitFor(request, 'outer');
	return (
		<div data-testid="outer">
			<AutoSuspense fallback={<p data-testid="inner-fallback">Loading inner</p>}>
				<Late request={request} name="inner" />
			</AutoSuspense>
		</div>
	);
}

export default eco.page<{}, JSX.Element>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Streamed', description: 'A streamed Kita Page' }),
	render: ({ query }) => {
		const request = typeof query?.gate === 'string' ? query.gate : undefined;
		return (
			<>
				<AutoSuspense fallback={<p data-testid="first-fallback">Loading first</p>}>
					<Late request={request} name="first" />
				</AutoSuspense>
				<AutoSuspense fallback={<p data-testid="outer-fallback">Loading outer</p>}>
					<Outer request={request} />
				</AutoSuspense>
				<AutoSuspense fallback={<p data-testid="rows-fallback">Loading rows</p>}>
					<Rows request={request} />
				</AutoSuspense>
				<LazyLate request={request} />
			</>
		);
	},
});
