import { describe, expect, it, vi } from 'vitest';
import { LateStream, mergeLateStreams } from './late-stream.ts';
import type { LateFrame } from '../../../types/streamed-render.ts';

const MARKER = '<!--children-->';
const frame = (html: string): LateFrame => ({ before: '<b>', html, after: '</b>' });
const complete = async (html: string) => html;

function controlled() {
	const queue: Array<PromiseWithResolvers<LateFrame | undefined>> = [Promise.withResolvers()];
	const next = (value: LateFrame | undefined) => {
		const slot = queue[queue.length - 1];
		queue.push(Promise.withResolvers());
		slot.resolve(value);
	};
	async function* frames() {
		for (let index = 0; ; index += 1) {
			const value = await queue[index].promise;
			if (!value) return;
			yield value;
		}
	}
	return { frames: frames(), send: (html: string) => next(frame(html)), end: () => next(undefined) };
}

function collect(streams: LateStream[], report = vi.fn()) {
	const sent: string[] = [];
	const iterator = mergeLateStreams(streams, report)[Symbol.asyncIterator]();
	const done = (async () => {
		for (let next = await iterator.next(); !next.done; next = await iterator.next()) sent.push(next.value.html);
	})();
	return { sent, done, report, iterator };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('mergeLateStreams', () => {
	it("sends another render's ready frames while one render is slow, keeping each render's order", async () => {
		const slow = controlled();
		const fast = controlled();
		const { sent, done } = collect([
			new LateStream(slow.frames, async (html) => html),
			new LateStream(fast.frames, complete),
		]);

		fast.send('fast 1');
		fast.send('fast 2');
		fast.end();
		await settle();
		expect(sent).toEqual(['fast 1', 'fast 2']);

		slow.send('slow');
		slow.end();
		await done;
		expect(sent).toEqual(['fast 1', 'fast 2', 'slow']);
	});

	it('sends the frames of one render in order when a later one could be completed sooner', async () => {
		const gate = Promise.withResolvers<void>();
		const render = controlled();
		const { sent, done } = collect([
			new LateStream(render.frames, async (html) => {
				if (html === 'outer') await gate.promise;
				return html;
			}),
		]);

		render.send('outer');
		render.send('inner');
		render.end();
		await settle();
		expect(sent).toEqual([]);

		gate.resolve();
		await done;
		expect(sent).toEqual(['outer', 'inner']);
	});

	it('does not wait for a slow completion of another render', async () => {
		const gate = Promise.withResolvers<void>();
		const first = controlled();
		const second = controlled();
		const { sent, done } = collect([
			new LateStream(first.frames, async (html) => {
				await gate.promise;
				return html.toUpperCase();
			}),
			new LateStream(second.frames, complete),
		]);

		first.send('first');
		first.end();
		second.send('second');
		second.end();
		await settle();
		expect(sent).toEqual(['second']);

		gate.resolve();
		await done;
		expect(sent).toEqual(['second', 'FIRST']);
	});

	it('loses only the remaining frames of a render whose frames fail, and reports the failure', async () => {
		const failure = new Error('stream broke');
		const healthy = controlled();
		const { sent, done, report } = collect([
			new LateStream(
				(async function* () {
					yield frame('sent');
					throw failure;
				})(),
				complete,
			),
			new LateStream(healthy.frames, complete),
		]);

		await settle();
		healthy.send('healthy');
		healthy.end();
		await done;

		expect(sent).toEqual(['sent', 'healthy']);
		expect(report).toHaveBeenCalledExactlyOnceWith(failure);
	});

	it('drops a frame whose content fails, tells its Integration before the next one, and sends the rest', async () => {
		const failure = new Error('Foreign Child failed');
		const steps: string[] = [];
		const completeHtml = async (html: string) => {
			if (html === 'broken') throw failure;
			return html;
		};
		async function* frames() {
			yield { ...frame('first'), onDropped: () => steps.push('first dropped') };
			yield { ...frame('broken'), onDropped: () => steps.push('broken dropped') };
			steps.push('next read');
			yield frame('last');
		}
		const { sent, done, report } = collect([new LateStream(frames(), completeHtml)]);

		await done;

		expect(sent).toEqual(['first', 'last']);
		expect(steps).toEqual(['broken dropped', 'next read']);
		expect(report).toHaveBeenCalledExactlyOnceWith(failure);
	});

	it('discards the inner frames of a Layout whose frame with the children failed, without blaming the Layout', async () => {
		const page = controlled();
		const layout = controlled();
		const inner = new LateStream(page.frames, complete);
		const outer = new LateStream(layout.frames, async (html) => {
			if (html.includes(MARKER)) throw new Error('Foreign Child failed');
			return html;
		});
		const onMissing = vi.fn();
		outer.wrapChildren({ marker: MARKER, renderedInShell: false, inner: [inner], onMissing });
		const { sent, done, report } = collect([inner, outer]);

		page.send('page');
		page.end();
		layout.send(`${MARKER}children`);
		layout.send('aside');
		layout.end();
		await done;

		expect(sent).toEqual(['aside']);
		expect(onMissing).not.toHaveBeenCalled();
		expect(report).toHaveBeenCalledOnce();
	});

	it('holds inner frames until the Layout frame with its children is sent, and strips the marker', async () => {
		const page = controlled();
		const layout = controlled();
		const inner = new LateStream(page.frames, complete);
		const outer = new LateStream(layout.frames, complete);
		const onMissing = vi.fn();
		outer.wrapChildren({ marker: MARKER, renderedInShell: false, inner: [inner], onMissing });
		const { sent, done } = collect([inner, outer]);

		page.send('page');
		page.end();
		layout.send('unrelated');
		await settle();
		expect(sent).toEqual(['unrelated']);

		layout.send(`${MARKER}children`);
		layout.end();
		await done;
		expect(sent).toEqual(['unrelated', 'children', 'page']);
		expect(onMissing).not.toHaveBeenCalled();
	});

	it('leaves inner frames free when the marker is in the shell', async () => {
		const page = controlled();
		const layout = controlled();
		const inner = new LateStream(page.frames, complete);
		const outer = new LateStream(layout.frames, complete);
		outer.wrapChildren({ marker: MARKER, renderedInShell: true, inner: [inner], onMissing: vi.fn() });
		const { sent, done } = collect([inner, outer]);

		page.send('page');
		page.end();
		await settle();
		expect(sent).toEqual(['page']);

		layout.send(`${MARKER}again`);
		layout.end();
		await done;
		expect(sent).toEqual(['page', 'again']);
	});

	it('drops inner frames, without waiting for them, when the children never appear', async () => {
		const page = controlled();
		const layout = controlled();
		const inner = new LateStream(page.frames, complete);
		const outer = new LateStream(layout.frames, complete);
		const onMissing = vi.fn(() => {
			throw new Error('Layout did not render its children');
		});
		outer.wrapChildren({ marker: MARKER, renderedInShell: false, inner: [inner], onMissing });
		const { sent, done, report } = collect([inner, outer]);

		layout.send('gate');
		layout.end();
		await done;

		expect(sent).toEqual(['gate']);
		expect(onMissing).toHaveBeenCalledOnce();
		expect(report).toHaveBeenCalledOnce();
	});

	it('sends nothing of a discarded render', async () => {
		const page = controlled();
		const inner = new LateStream(page.frames, complete);
		inner.discard();
		const { sent, done } = collect([inner]);

		page.send('secret');
		await done;
		expect(sent).toEqual([]);
	});

	it('closes every render when the reader stops', async () => {
		const returned = vi.fn(async () => ({ done: true as const, value: undefined }));
		const pending = {
			[Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}), return: returned }),
		};
		const { iterator, done } = collect([new LateStream(pending, complete)]);

		await settle();
		await iterator.return?.();
		await done;
		await settle();

		expect(returned).toHaveBeenCalledOnce();
	});
});
