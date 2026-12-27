import { eco, type EcoComponent } from '@ecopages/core';
import { runWithComponentRenderContext } from '@ecopages/core/integration';
import type { JSX } from '@solidjs/web';
import { createMemo, Loading } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { placeLazyTriggers } from '../../../../core/src/eco/lazy-trigger-root.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { wrapContent } from '../solid-internals/server-markup.ts';
import { createDelivery } from '../test/delivery.ts';
import { renderFinished } from './finished-render.ts';
import { streamView } from './streamed-render.ts';

function lazy(render: () => JSX.Element) {
	const component = eco.component<object, JSX.Element>({
		integration: 'solid',
		identity: { id: 'lazy', file: 'src/lazy.tsx', integration: 'solid' },
		render,
	});
	setResolvedLazyTriggers((component as EcoComponent).config!, [{ triggerId: 't', rules: [] }]);
	return component as unknown as () => JSX.Element;
}

const inSolid = async <T,>(render: () => Promise<T>) =>
	(await runWithComponentRenderContext({ currentIntegration: 'solid', wrapContent }, render)).value;

const finished = (view: () => JSX.Element) =>
	inSolid(async () => placeLazyTriggers(await renderFinished({ view, renderId: 'r-', hydrates: true })));

describe('a lazy script on a Solid Component', () => {
	it.each<[string, () => JSX.Element]>([
		['an element', () => <section>x</section>],
		[
			'a fragment',
			() => (
				<>
					<b>1</b>
					<i>2</i>
				</>
			),
		],
		['a function', () => (() => <section>x</section>) as unknown as JSX.Element],
	])('leaves %s, and the hydration keys around it, as they are', async (_, render) => {
		const Lazy = lazy(render);
		const Plain = render as () => JSX.Element;

		const html = await finished(() => (
			<main>
				<Lazy />
				<Lazy />
				<p>after</p>
			</main>
		));

		expect(html.match(/ data-eco-trigger="t"/g)).toHaveLength(2);
		expect(html.replaceAll(' data-eco-trigger="t"', '')).toBe(
			await finished(() => (
				<main>
					<Plain />
					<Plain />
					<p>after</p>
				</main>
			)),
		);
	});

	it('keeps text escaped, and warns since it has no element', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const Text = lazy(() => '<b>text</b>');

		expect(await finished(() => <Text />)).toBe('&lt;b>text&lt;/b>');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/lazy\.tsx .*only text/));
	});

	it('fails for a Loading that waits as its root, naming the file', async () => {
		const Lazy = lazy(() => {
			const text = createMemo(() => new Promise<string>(() => {}));
			return <Loading fallback={<i>wait</i>}>{text()}</Loading>;
		});
		const shell = inSolid(async () => {
			const { delivery } = createDelivery({ streams: true });
			return placeLazyTriggers(
				(
					await streamView({
						view: () => <Lazy />,
						renderId: 'r-',
						hydrates: true,
						delivery,
						isDocument: false,
					})
				).shell,
			);
		});

		await expect(shell).rejects.toThrow(/src\/lazy\.tsx .*waits for content/);
	});

	it('is placed in content that arrives late', async () => {
		const ready = Promise.withResolvers<string>();
		const Lazy = lazy(() => <section>late</section>);
		const Late = () => {
			const text = createMemo(() => ready.promise);
			return (
				<div>
					{text()}
					<Lazy />
				</div>
			);
		};

		const html = await inSolid(async () => {
			const { delivery } = createDelivery({ streams: true });
			const { frames } = await streamView({
				view: () => (
					<main>
						<Loading fallback="wait">
							<Late />
						</Loading>
					</main>
				),
				renderId: 'r-',
				hydrates: true,
				delivery,
				isDocument: false,
			});
			ready.resolve('ready');
			let late = '';
			for await (const frame of frames) late += placeLazyTriggers(frame.html);
			return late;
		});

		expect(html).toMatch(/<section data-eco-trigger="t"/);
	});
});
