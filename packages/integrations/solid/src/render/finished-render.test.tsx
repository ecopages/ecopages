import { NoHydration } from '@solidjs/web';
import { createMemo, Errored, Loading } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { createDelivery } from '../test/delivery.ts';
import { contentSettles, failingViews } from '../test/failing-views.tsx';
import { renderFinished } from './finished-render.ts';

const Text = (props: { load: () => Promise<string> }) => {
	const text = createMemo(() => props.load());
	return <p>{text()}</p>;
};
const Boundary = (props: { load: () => Promise<string> }) => (
	<Loading fallback={<i>Loading</i>}>
		<Text load={props.load} />
	</Loading>
);
const never = () => new Promise<string>(() => {});

describe('renderFinished', () => {
	it('puts async content in place, with ids that start with the render id', async () => {
		const html = await renderFinished({
			view: () => <Boundary load={async () => 'late & <b>'} />,
			renderId: 'eco-1-',
			hydrates: true,
		});

		expect(html).toContain('late &amp; &lt;b>');
		expect(html).not.toContain('Loading');
		expect(html).toMatch(/<p _hk=eco-1-\S+>/);
	});

	it('starts no time limit for a render that waits for nothing', async () => {
		const { delivery, readSignal } = createDelivery();

		await renderFinished({ view: () => <h1>Now</h1>, renderId: 'eco-1-', hydrates: true, delivery });
		await new Promise((resolve) => setTimeout(resolve));

		expect(readSignal).not.toHaveBeenCalled();
	});

	it.each([true, false])(
		'answers with the fallbacks at the time limit and reports it once, hydrates: %s',
		async (hydrates) => {
			const { delivery, limit, readSignal, onError } = createDelivery();
			const reason = new Error('time limit');

			const rendered = renderFinished({
				view: () =>
					hydrates ? <Boundary load={never} /> : <NoHydration>{<Boundary load={never} />}</NoHydration>,
				renderId: 'eco-1-',
				hydrates,
				delivery,
			});
			await vi.waitFor(() => expect(readSignal).toHaveBeenCalled());
			limit.abort(reason);

			const html = await rendered;
			expect(html).toContain('Loading');
			expect(html.includes('<script')).toBe(hydrates);
			expect(onError.mock.calls).toEqual([[reason, { retriesInBrowser: hydrates }]]);
		},
	);

	it('fails at the time limit when content outside every <Loading> is pending', async () => {
		const { delivery, limit, readSignal } = createDelivery();

		const rendered = renderFinished({
			view: () => <Text load={never} />,
			renderId: 'eco-1-',
			hydrates: true,
			delivery,
		});
		await vi.waitFor(() => expect(readSignal).toHaveBeenCalled());
		limit.abort(new Error('time limit'));

		await expect(rendered).rejects.toThrow('outside every <Loading>');
	});

	it.each(failingViews)(
		'fails with the error of %s while a <Loading> waits, and stops that content',
		async (_, view) => {
			const { delivery, onError } = createDelivery();

			await expect(renderFinished({ view, renderId: 'eco-1-', hydrates: true, delivery })).rejects.toThrow(
				'no such report',
			);
			await contentSettles();

			expect(onError).not.toHaveBeenCalled();
		},
	);

	it('says where to read async content that a component body reads too early', async () => {
		const Body = () => {
			const text = createMemo(async () => 'late');
			const value = text();
			return <p>{value}</p>;
		};

		await expect(renderFinished({ view: () => <Body />, renderId: 'eco-1-', hydrates: true })).rejects.toThrow(
			'read it in the JSX the component returns',
		);
	});

	it('rejects with the reason and renders nothing again when the visitor leaves', async () => {
		const { delivery, client, readSignal, onError } = createDelivery();
		const reason = new Error('client left');
		const load = vi.fn(never);

		const rendered = renderFinished({
			view: () => <Boundary load={load} />,
			renderId: 'eco-1-',
			hydrates: true,
			delivery,
		});
		await vi.waitFor(() => expect(readSignal).toHaveBeenCalled());
		client.abort(reason);

		await expect(rendered).rejects.toBe(reason);
		expect(load).toHaveBeenCalledTimes(1);
		expect(onError).not.toHaveBeenCalled();
	});

	it('rejects without a render for a visitor who left before it', async () => {
		const { delivery, client, onError } = createDelivery();
		const reason = new Error('client left');
		const view = vi.fn(() => <p>never</p>);
		client.abort(reason);

		await expect(renderFinished({ view, renderId: 'eco-1-', hydrates: true, delivery })).rejects.toBe(reason);

		expect(view).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
	});

	it('rejects with the error itself when the view throws', async () => {
		const { delivery, onError } = createDelivery();
		const error = new Error('page failed');

		const rendered = renderFinished({
			view: () => {
				throw error;
			},
			renderId: 'eco-1-',
			hydrates: true,
			delivery,
		});

		await expect(rendered).rejects.toBe(error);
		expect(onError).not.toHaveBeenCalled();
	});

	it('reports a failed boundary and keeps the page', async () => {
		const { delivery, onError } = createDelivery();
		const error = new Error('service down');

		const html = await renderFinished({
			view: () => (
				<main>
					<Boundary load={() => Promise.reject(error)} />
				</main>
			),
			renderId: 'eco-1-',
			hydrates: true,
			delivery,
		});

		expect(html).toContain('<main');
		expect(onError.mock.calls).toEqual([[error, { retriesInBrowser: false }]]);
	});

	it('renders the content of an error boundary', async () => {
		const { delivery } = createDelivery();

		const html = await renderFinished({
			view: () => (
				<Errored fallback={<b>Unavailable</b>}>
					<Boundary load={() => Promise.reject(new Error('service down'))} />
				</Errored>
			),
			renderId: 'eco-1-',
			hydrates: true,
			delivery,
		});

		expect(html).toContain('Unavailable');
	});

	it.each([true, false])('sends scripts only with content the browser hydrates: %s', async (hydrates) => {
		const { delivery, onError } = createDelivery();
		const view = () => (
			<main>
				<Boundary load={async () => 'late'} />
				<Errored fallback={<b>Unavailable</b>}>
					<Boundary load={() => Promise.reject(new Error('service down'))} />
				</Errored>
			</main>
		);

		const html = await renderFinished({
			view: () => (hydrates ? view() : <NoHydration>{view()}</NoHydration>),
			renderId: 'eco-1-',
			hydrates,
			delivery,
		});

		expect(html).toContain('late');
		expect(html).toContain('Unavailable');
		expect(html.includes('<script')).toBe(hydrates);
		expect(onError).toHaveBeenCalledTimes(1);
	});
});
