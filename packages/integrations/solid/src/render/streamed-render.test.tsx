import { AsyncLocalStorage } from 'node:async_hooks';
import type { LateFrame } from '@ecopages/core/integration';
import { type JSX, NoHydration } from '@solidjs/web';
import { createMemo, Errored, Loading } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { createDelivery } from '../test/delivery.ts';
import { contentSettles, failingViews } from '../test/failing-views.tsx';
import { streamView } from './streamed-render.ts';

function Content(props: { name: string; after: Promise<unknown>; children?: JSX.Element }) {
	const text = createMemo(async () => {
		await props.after;
		return `${props.name} content`;
	});
	return (
		<section>
			{text()}
			{props.children}
		</section>
	);
}

const Late = (props: { name: string; after: Promise<unknown>; children?: JSX.Element }) => (
	<Loading fallback={<i>Loading {props.name}</i>}>
		<Content {...props} />
	</Loading>
);

const stream = (
	view: () => unknown,
	{ delivery }: Pick<ReturnType<typeof createDelivery>, 'delivery'>,
	isDocument = false,
) => streamView({ view, renderId: 'eco-1-', hydrates: true, delivery, isDocument });

async function readAll(frames: AsyncIterable<LateFrame>): Promise<LateFrame[]> {
	const read: LateFrame[] = [];
	for await (const frame of frames) read.push(frame);
	return read;
}

/** The next frame that carries content, past the frames that carry only scripts. */
async function nextContent(frames: AsyncIterable<LateFrame>): Promise<LateFrame> {
	const reader = frames[Symbol.asyncIterator]();
	for (;;) {
		const { value, done } = await reader.next();
		if (done) throw new Error('the stream ended without more content');
		if (value.html) return value;
	}
}

const join = (frames: LateFrame[]) => frames.map(({ before, html, after }) => `${before}${html}${after}`).join('');
const never = new Promise<never>(() => {});

describe('streamView', () => {
	it.each(failingViews)(
		'fails with the error of %s while a <Loading> waits, and stops that content',
		async (_, view) => {
			const target = createDelivery({ streams: true });

			await expect(stream(view, target)).rejects.toThrow('no such report');
			await contentSettles();

			expect(target.onError).not.toHaveBeenCalled();
		},
	);

	it('sends the shell with fallbacks, then each content once it is ready', async () => {
		const [first, second] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const { shell, frames } = await stream(
			() => (
				<main>
					<Late name="first" after={first.promise} />
					<Late name="second" after={second.promise} />
				</main>
			),
			createDelivery({ streams: true, nonce: 'n1' }),
		);
		expect(shell).toMatch(/first(?:<!--.*?-->)?<\/i>/);
		expect(shell).not.toContain('content');
		expect(shell).not.toContain('eco-shell-');
		second.resolve();
		expect((await nextContent(frames)).html).toContain('second content');
		first.resolve();
		const frame = await nextContent(frames);
		expect(frame.html).toContain('first content');
		expect(frame.html).not.toContain('<template');
		expect(frame.after).toContain('nonce="n1"');
	});

	it.each([
		['a self-closing SVG title', '<svg><title/></svg>'],
		['a tag in the style of an SVG', '<svg><style><b></style></svg>'],
		['a template in an SVG', '<svg><template></svg>'],
		['HTML in a foreignObject', '<svg><foreignObject><style></template></style></foreignObject></svg>'],
		['CDATA in an SVG', '<svg><![CDATA[</template>]]></svg>'],
		['an SVG without an end', '<svg><title>'],
		['a fragment of the same render', '<template id="eco-1-9">x</template><script>1</script>'],
		['an end tag of a template', '</template><!-- </template> <p title="</template>">'],
		['a script of 16 MB', `<script>${'x'.repeat(16 * 1024 * 1024)}</script>`],
	])('keeps raw HTML whole that holds %s', async (_name, html) => {
		const late = Promise.withResolvers<void>();
		const { frames } = await stream(
			() => (
				<Late name="raw" after={late.promise}>
					<div innerHTML={html} />
				</Late>
			),
			createDelivery({ streams: true }),
		);
		late.resolve();

		const content = (await readAll(frames)).filter((frame) => frame.html);

		expect(content).toHaveLength(1);
		expect(content[0]!.html.includes(`${html}</div>`)).toBe(true);
		expect(content[0]!.html).toMatch(/<\/section>$/);
	});

	it('keeps content that is ready at once out of the shell or in it, never in both', async () => {
		const { shell, frames } = await stream(
			() => <Late name="fast" after={Promise.resolve()} />,
			createDelivery({ streams: true }),
		);

		const text = `${shell}${join(await readAll(frames))}`;
		expect(text.match(/<section[^>]*>(?:<!--.*?-->)?fast content/g)).toHaveLength(1);
		expect(text).not.toContain('eco-fragment-');
	});

	it('nests a <Loading> in late content', async () => {
		const [outer, inner] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const { frames } = await stream(
			() => (
				<Late name="outer" after={outer.promise}>
					<Late name="inner" after={inner.promise} />
				</Late>
			),
			createDelivery({ streams: true }),
		);

		outer.resolve();
		expect((await nextContent(frames)).html).toContain('Loading');
		inner.resolve();
		expect((await nextContent(frames)).html).toContain('inner content');
		expect((await readAll(frames)).filter(({ html }) => html)).toEqual([]);
	});

	it('sends the script of a frame that core dropped without its content', async () => {
		const late = Promise.withResolvers<void>();
		const { frames } = await stream(
			() => <Late name="lost" after={late.promise} />,
			createDelivery({ streams: true }),
		);
		late.resolve();
		const sent: string[] = [];

		for await (const frame of frames) {
			if (frame.html) frame.onDropped!();
			else sent.push(join([frame]));
		}

		expect(sent.join('')).toContain('function $df(');
		expect(sent.join('')).not.toMatch(/<section[^>]*>(?:<!--.*?-->)?lost content/);
	});

	it('keeps the end of a document in its shell', async () => {
		const late = Promise.withResolvers<void>();
		const { shell, frames } = await stream(
			() => (
				<html>
					<head>
						<title>Report</title>
					</head>
					<body>
						<Late name="first" after={late.promise} />
					</body>
				</html>
			),
			createDelivery({ streams: true }),
			true,
		);
		late.resolve();

		expect(shell).toMatch(/<\/body><\/html>$/);
		expect(join(await readAll(frames))).not.toContain('</html>');
	});

	it('rejects with the error of a shell that fails', async () => {
		const error = new Error('shell failed');
		const delivery = createDelivery({ streams: true });

		await expect(
			stream(() => {
				throw error;
			}, delivery),
		).rejects.toBe(error);
		expect(delivery.onError).not.toHaveBeenCalled();
	});

	it('reports a late error and sends the error fallback', async () => {
		const error = new Error('service down');
		const delivery = createDelivery({ streams: true });
		const late = Promise.withResolvers<void>();
		const { frames } = await stream(
			() => (
				<Errored fallback={<b>Unavailable</b>}>
					<Late name="failing" after={late.promise} />
				</Errored>
			),
			delivery,
		);
		late.reject(error);

		expect(join(await readAll(frames))).toContain('Unavailable');
		expect(delivery.onError.mock.calls).toEqual([[error, { retriesInBrowser: false }]]);
	});

	it('ends at the time limit with the fallbacks in place', async () => {
		const delivery = createDelivery({ streams: true });
		const reason = new Error('time limit');
		const { shell, frames } = await stream(() => <Late name="slow" after={never} />, delivery);
		await vi.waitFor(() => expect(delivery.readSignal).toHaveBeenCalled());

		delivery.limit.abort(reason);

		expect(shell).toContain('Loading');
		expect(join(await readAll(frames))).not.toContain('content');
		expect(delivery.onError.mock.calls).toEqual([[reason, { retriesInBrowser: false }]]);
	});

	it('fails at the time limit when the shell itself waits', async () => {
		const delivery = createDelivery({ streams: true });
		const rendered = stream(() => <Content name="slow" after={never} />, delivery);
		await vi.waitFor(() => expect(delivery.readSignal).toHaveBeenCalled());

		delivery.limit.abort(new Error('time limit'));

		await expect(rendered).rejects.toThrow('outside every <Loading>');
	});

	it('renders the fallbacks of the time limit in its own context, not in that of the abort', async () => {
		const context = new AsyncLocalStorage<string>();
		const delivery = createDelivery({ streams: true });
		const Held = () => {
			const value = createMemo(() => never, { deferStream: true });
			return <p>{value()}</p>;
		};
		const Fallback = () => <i>{context.getStore()}</i>;
		const rendered = context.run('own render', () =>
			stream(
				() => (
					<Loading fallback={<Fallback />}>
						<Held />
					</Loading>
				),
				delivery,
			),
		);
		await vi.waitFor(() => expect(delivery.readSignal).toHaveBeenCalled());

		context.run('other render', () => delivery.limit.abort(new Error('time limit')));

		expect((await rendered).shell).toContain('own render');
	});

	it('rejects without a render for a visitor who left before it', async () => {
		const target = createDelivery({ streams: true });
		const reason = new Error('client left');
		const view = vi.fn(() => <p>never</p>);
		target.client.abort(reason);

		await expect(stream(view, target)).rejects.toBe(reason);

		expect(view).not.toHaveBeenCalled();
		expect(target.onError).not.toHaveBeenCalled();
	});

	it.each(['before', 'after'])('stops without a report when the visitor leaves %s the shell', async (when) => {
		const delivery = createDelivery({ streams: true });
		const reason = new Error('client left');
		const Slow = when === 'before' ? Content : Late;
		const rendered = stream(() => <Slow name="slow" after={never} />, delivery);
		if (when === 'after') await rendered;
		await vi.waitFor(() => expect(delivery.readSignal).toHaveBeenCalled());

		delivery.client.abort(reason);

		if (when === 'before') await expect(rendered).rejects.toBe(reason);
		else expect(join(await readAll((await rendered).frames))).not.toContain('content');
		expect(delivery.onError).not.toHaveBeenCalled();
	});

	describe('of a view the browser does not hydrate', () => {
		const streamStatic = (view: () => JSX.Element, { delivery }: ReturnType<typeof createDelivery>) =>
			streamView({
				view: () => <NoHydration>{view()}</NoHydration>,
				renderId: 'eco-1-',
				hydrates: false,
				delivery,
				isDocument: false,
			});

		it('sends late content without hydration data', async () => {
			const content = Promise.withResolvers<void>();
			const { shell, frames } = await streamStatic(
				() => <Late name="slow" after={content.promise} />,
				createDelivery({ streams: true }),
			);
			content.resolve();
			const late = join(await readAll(frames));

			expect(shell).toMatch(/Loading (<!--\$-->)?slow/);
			expect(late).toContain('slow content');
			expect(`${shell}${late}`).not.toContain('_hk');
		});

		it('sends the error content of late content that fails', async () => {
			const target = createDelivery({ streams: true });
			const content = Promise.withResolvers<void>();
			const { frames } = await streamStatic(
				() => (
					<Errored fallback={<b>failed</b>}>
						<Late name="broken" after={content.promise} />
					</Errored>
				),
				target,
			);
			content.reject(new Error('down'));

			expect(join(await readAll(frames))).toContain('<b>failed</b>');
			expect(target.onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'down' }), {
				retriesInBrowser: false,
			});
		});

		it('says that nothing retries a failure without error content', async () => {
			const target = createDelivery({ streams: true });
			const content = Promise.withResolvers<void>();
			const { frames } = await streamStatic(() => <Late name="broken" after={content.promise} />, target);
			content.reject(new Error('down'));
			await readAll(frames);

			expect(target.onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'down' }), {
				retriesInBrowser: false,
			});
		});
	});
});
