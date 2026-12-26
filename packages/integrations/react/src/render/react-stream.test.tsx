import { Suspense, use, useId, ViewTransition, type ReactElement, type ReactNode } from 'react';
import type { LateFrame } from '@ecopages/core/integration';
import { describe, expect, it, vi } from 'vitest';
import { ReactRenderError } from './errors.ts';
import { resolveReactRuntimeModules, type ReactRuntimeModules } from './react-runtime.ts';
import { streamReactHtml, type ReactStreamOptions } from './react-stream.ts';

const runtime = resolveReactRuntimeModules(undefined);

type FakeDestination = NodeJS.WritableStream & { flush(): void };

/** React DOM whose output is what `write` puts in the destination, to test output real React rarely produces. */
function fakeRuntime(
	shell: string,
	write: (destination: FakeDestination) => void,
	{ closed = true } = {},
): ReactRuntimeModules {
	const renderToPipeableStream = ({ type }: ReactElement<unknown, string>, options: { onShellReady: () => void }) => {
		queueMicrotask(options.onShellReady);
		const pipe = (destination: FakeDestination) => {
			for (const byte of Buffer.from(closed ? `<${type}>${shell}</${type}>` : `<${type}>${shell}`)) {
				destination.write(Uint8Array.of(byte));
			}
			write(destination);
		};
		return { pipe, abort: () => {} };
	};
	return { ...runtime, reactDomServerNode: { renderToPipeableStream } } as unknown as ReactRuntimeModules;
}

function createDelivery(overrides: Partial<ReactStreamOptions> = {}): ReactStreamOptions {
	return { renderId: 'eco-7', signal: new AbortController().signal, onError: vi.fn(), ...overrides };
}

/** Opens a gate once `after` was received: the shell for an empty text, or else the markup that holds it. */
type Step = [after: string, open: () => void];

/** Runs each step of `steps` when its turn comes, so no test depends on how long a render takes. */
function follow(steps: readonly Step[]) {
	const waiting = new Set(steps);
	return (received: string) => {
		for (const step of waiting) {
			if (!received.includes(step[0])) continue;
			waiting.delete(step);
			step[1]();
		}
	};
}

/** Reads a stream as core does, follows `steps`, and drops the frames whose markup `fails`. */
async function stream(
	element: ReactNode,
	delivery = createDelivery(),
	modules = runtime,
	{ steps = [], fails = () => false }: { steps?: Step[]; fails?: (html: string) => boolean } = {},
) {
	const { shell, frames } = await streamReactHtml(modules, element, delivery);
	const next = follow(steps);
	next('');
	const received: LateFrame[] = [];
	for await (const { before, html, after, onDropped } of frames) {
		if (html && fails(html)) onDropped?.();
		else received.push({ before, html, after });
		next(html);
	}
	const sent = received.map(({ before, html, after }) => before + html + after).join('');
	return { shell, frames: received, sent, late: received.map(({ html }) => html).join('') };
}

function gate() {
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	promise.catch(() => {});
	const Gated = ({ children }: { children?: ReactNode }) => {
		use(promise);
		return children;
	};
	return { Gated, open: resolve, fail: reject };
}

const Late = ({ Gated, children }: { Gated: ReturnType<typeof gate>['Gated']; children?: ReactNode }) => (
	<Suspense fallback={<i>loading</i>}>
		<Gated>{children}</Gated>
	</Suspense>
);

describe('streamReactHtml', () => {
	it('sends the shell first, then each boundary as markup and the script that reveals it', async () => {
		const { Gated, open } = gate();
		const rendering = streamReactHtml(
			runtime,
			<main>
				<Late Gated={Gated}>
					<p>late</p>
				</Late>
			</main>,
			createDelivery(),
		);

		const { shell, frames } = await rendering;
		expect(shell).toMatch(/^<main>.*<i>loading<\/i>.*<\/main>$/);
		expect(shell).not.toContain('<script');

		open();
		const received: LateFrame[] = [];
		for await (const frame of frames) received.push(frame);
		const content = received.find(({ html }) => html !== '');
		expect(content?.html).toBe('<div hidden id="eco-7S:0"><p>late</p></div>');
		expect(content?.after).toMatch(/^<script>.*\$RC\("eco-7B:0","eco-7S:0"\)<\/script>$/s);
	});

	it('puts each tree in an element of the same name, because React DOM remembers every name it renders', async () => {
		const createElement = vi.spyOn(runtime.react, 'createElement');
		await stream(null);
		await stream(null);

		const [first, second] = createElement.mock.calls.map(([type]) => type);
		createElement.mockRestore();
		expect(first).toMatch(/^eco-stream-/);
		expect(second).toBe(first);
	});

	it('sends the fallback of a boundary with no element around it', async () => {
		const { Gated, open } = gate();
		const rendering = streamReactHtml(
			runtime,
			<>
				<title>Report</title>
				<h1>Report</h1>
				<Late Gated={Gated}>late</Late>
			</>,
			createDelivery(),
		);

		const { shell, frames } = await rendering;
		expect(shell).toMatch(/^<title>Report<\/title><h1>Report<\/h1><!--\$\?-->.*<i>loading<\/i><!--\/\$-->$/);
		open();
		let late = '';
		for await (const { html } of frames) late += html;
		expect(late).toContain('late');
	});

	it('rejects a document whose <html> is inside a boundary, which has no shell to send', async () => {
		const { Gated } = gate();
		const element = (
			<Late Gated={Gated}>
				<html />
			</Late>
		);

		await expect(streamReactHtml(runtime, element, createDelivery({ isDocument: true }))).rejects.toThrow('<html>');
	});

	it('keeps text and author scripts that look like the instructions of React in the content', async () => {
		const { Gated, open } = gate();
		const text = '<script>$RC("eco-7B:0","eco-7S:0")</script>';
		const script = 'document.getElementById("_eco-7R_1_");var $RC="$RC(";addEventListener("submit",()=>{})';
		const Content = () => (
			<article id={useId()}>
				<p>{text}</p>
				<script dangerouslySetInnerHTML={{ __html: script }} />
				<b>end</b>
			</article>
		);

		const { shell, frames, late } = await stream(
			<main>
				<Content />
				<Late Gated={Gated}>
					<Content />
				</Late>
			</main>,
			undefined,
			undefined,
			{ steps: [['', open]] },
		);

		for (const html of [shell, late]) {
			expect(html).toContain(
				'<p>&lt;script&gt;$RC(&quot;eco-7B:0&quot;,&quot;eco-7S:0&quot;)&lt;/script&gt;</p>',
			);
			expect(html).toContain(`<script>${script}</script><b>end</b></article>`);
		}
		expect(frames.filter(({ after }) => after !== '')).toHaveLength(1);
	});

	const rawScriptText = <style dangerouslySetInnerHTML={{ __html: '.a::before { content: "<script>" }' }} />;

	it('completes content behind raw text that looks like the start of a script', async () => {
		const { Gated, open } = gate();

		const { frames } = await stream(
			<main>
				<Late Gated={Gated}>
					{rawScriptText}
					<p>foreign token</p>
				</Late>
			</main>,
			undefined,
			undefined,
			{ steps: [['', open]] },
		);

		const frame = frames.find(({ html }) => html.includes('content: "<script>"'));
		expect(frame?.html).toContain('<p>foreign token</p>');
		expect(frame?.after).toMatch(/^<script>(?:(?!<script)[\s\S])*\$RC\("eco-7B:0","eco-7S:0"\)<\/script>$/);
	});

	it('takes no element for an instruction behind such text', async () => {
		const [outer, inner] = [gate(), gate()];

		const { late } = await stream(
			<main>
				<Late Gated={outer.Gated}>
					{rawScriptText}
					<p>outer</p>
					<inner.Gated>
						<p>second part</p>
					</inner.Gated>
					<Late Gated={inner.Gated}>
						<p>nested</p>
					</Late>
				</Late>
				<Suspense fallback="waiting">
					{rawScriptText}
					<p>sent in parts</p>
					<div>
						<inner.Gated>
							<p>last part</p>
						</inner.Gated>
					</div>
				</Suspense>
			</main>,
			undefined,
			undefined,
			{
				steps: [
					['', outer.open],
					['<p>outer</p>', inner.open],
				],
			},
		);

		for (const text of ['outer', 'second part', 'nested', 'sent in parts', 'last part']) {
			expect(late).toContain(`<p>${text}</p>`);
		}
	});

	it('decodes characters that are split across writes', async () => {
		const bytes = Buffer.from('<p>caffè 🎉</p>');
		const { shell, sent } = await stream(
			null,
			undefined,
			fakeRuntime('<p>caffè 🎉</p>', (destination) => {
				destination.flush();
				setTimeout(() => {
					for (const byte of bytes) destination.write(Uint8Array.of(byte));
					destination.end();
				});
			}),
		);

		expect(shell).toBe('<p>caffè 🎉</p>');
		expect(sent).toBe('<p>caffè 🎉</p>');
	});

	it('sends what was written without a flush when the output ends', async () => {
		const { frames } = await stream(
			null,
			undefined,
			fakeRuntime('<main></main>', (destination) => {
				setTimeout(() => {
					destination.write('<div hidden id="eco-7S:0">a</div><script>$RC("eco-7B:0","eco-7S:0")</script>');
					destination.write('<div hidden id="eco-7S:a">b</div><script>$RC("eco-7B:1","eco-7S:a")</script>');
					destination.end();
				});
			}),
		);

		expect(frames).toEqual([
			{
				before: '',
				html: '<div hidden id="eco-7S:0">a</div>',
				after: '<script>$RC("eco-7B:0","eco-7S:0")</script>',
			},
			{
				before: '',
				html: '<div hidden id="eco-7S:a">b</div>',
				after: '<script>$RC("eco-7B:1","eco-7S:a")</script>',
			},
		]);
	});

	it('fails with the React version on an instruction it does not know, in the shell or later', async () => {
		const unknown = '<div hidden id="eco-7S:0">a</div><script>reveal("eco-7B:0","eco-7S:0")</script>';
		const failure = new RegExp(`React ${runtime.react.version.replaceAll('.', '\\.')}`);
		const late = fakeRuntime('<main></main>', (destination) => {
			destination.flush();
			setTimeout(() => {
				destination.write(unknown);
				destination.end();
			});
		});
		const inShell = fakeRuntime('<main></main>', (destination) => {
			destination.write(unknown);
			destination.end();
		});

		await expect(stream(null, undefined, late)).rejects.toThrow(failure);
		await expect(stream(null, undefined, late)).rejects.toThrow(ReactRenderError);
		await expect(streamReactHtml(inShell, null, createDelivery())).rejects.toThrow(failure);
	});

	it('moves a boundary React had ready behind the shell, and its nonce is on every script', async () => {
		const { Gated, open } = gate();
		const { shell, frames, sent } = await stream(
			<main>
				<form action={() => {}} />
				<Suspense fallback="f">
					<ViewTransition>
						<img src="/a.png" alt="" />
					</ViewTransition>
					<p>ready</p>
				</Suspense>
				<Late Gated={Gated}>late</Late>
			</main>,
			createDelivery({ nonce: 'abc' }),
			undefined,
			{ steps: [['', open]] },
		);

		expect(shell).toMatch(/<\/main>$/);
		expect(shell).not.toContain('<script');
		expect(frames[0]?.before).toContain('$$reactFormReplay');
		expect(sent).toContain('<p>ready</p>');
		expect(sent).toContain('late');
		for (const { html } of frames) expect(html).not.toContain('<script');
		expect(sent.match(/<script/g)?.length).toBeGreaterThan(2);
		expect(sent.match(/<script(?! nonce="abc")/g)).toBeNull();
	});

	it('keeps the form replay script of a form in late content out of the content', async () => {
		const { Gated, open } = gate();
		const { frames, sent } = await stream(
			<Late Gated={Gated}>
				<form action={() => {}} />
			</Late>,
			undefined,
			undefined,
			{ steps: [['', open]] },
		);

		expect(sent).toContain('$$reactFormReplay');
		for (const { html } of frames) expect(html).not.toContain('<script');
	});

	const lookalikes = [
		'addEventListener("submit",function(a){if(!a.defaultPrevented)track(a)})',
		'requestAnimationFrame(function(){$RT=performance.now()});',
	];
	const Lookalikes = () =>
		lookalikes.map((script) => <script key={script} dangerouslySetInnerHTML={{ __html: script }} />);
	const lookalikeHtml = lookalikes.map((script) => `<script>${script}</script>`).join('');

	it('keeps author scripts that start like the setup scripts of React where the author put them', async () => {
		const { Gated, open } = gate();
		const { shell, late } = await stream(
			<main>
				<p>before</p>
				<Lookalikes />
				<p>after</p>
				<Late Gated={Gated}>
					<Lookalikes />
					<p>late</p>
				</Late>
			</main>,
			undefined,
			undefined,
			{ steps: [['', open]] },
		);

		expect(shell).toMatch(/^<main>.*<\/main>$/);
		expect(shell).toContain(`<p>before</p>${lookalikeHtml}<p>after</p>`);
		expect(late).toContain(`<div hidden id="eco-7S:0">${lookalikeHtml}<p>late</p></div>`);
	});

	it('keeps them in a document too, in the body and at its end', async () => {
		const { Gated, open } = gate();
		const { shell, sent } = await stream(
			<html>
				<head />
				<body>
					<Lookalikes />
					<Late Gated={Gated}>
						<p>late</p>
					</Late>
					<Lookalikes />
				</body>
			</html>,
			createDelivery({ isDocument: true }),
			undefined,
			{ steps: [['', open]] },
		);

		expect(shell).toMatch(/^<html>.*<\/body><\/html>$/);
		expect(shell).toContain(`<body>${lookalikeHtml}<!--$?-->`);
		expect(shell).toContain(`<!--/$-->${lookalikeHtml}`);
		expect(sent).toContain('<div hidden id="eco-7S:0"><p>late</p></div>');
	});

	it('sends the function a dropped frame defined, and no boundary whose fallback was in it', async () => {
		const [first, nested, last] = [gate(), gate(), gate()];

		const { sent } = await stream(
			<main>
				<Late Gated={first.Gated}>
					<p>first</p>
					<Late Gated={nested.Gated}>nested</Late>
				</Late>
				<Late Gated={last.Gated}>
					<p>last</p>
				</Late>
			</main>,
			createDelivery({ nonce: 'abc' }),
			undefined,
			{
				steps: [
					['', first.open],
					['first', nested.open],
					['first', last.open],
				],
				fails: (html) => html.includes('first'),
			},
		);

		expect(sent).not.toContain('nested');
		expect(sent).toMatch(
			/^(?:<script nonce="abc">(?:(?!<\/script>)[\s\S])*<\/script>){2}<div hidden id="eco-7S:1">/,
		);
		expect(sent).toMatch(/<p>last<\/p><\/div><script nonce="abc">\$RC\("eco-7B:1",[^<]*<\/script>$/);
	});

	it('sends the styles React hoisted into a dropped frame, for a later boundary that shares them', async () => {
		const [first, last] = [gate(), gate()];
		const styles = (
			<>
				<link rel="stylesheet" href="/shared.css" precedence="low" />
				<style href="shared" precedence="high">{`.shared { color: red }`}</style>
			</>
		);
		const authorStyle = '<style media="not all" data-precedence="low" data-href="x">.author{}</style>';

		const { sent } = await stream(
			<main>
				<Late Gated={first.Gated}>
					{styles}
					<div dangerouslySetInnerHTML={{ __html: `lost</div>${authorStyle}` }} />
				</Late>
				<Late Gated={last.Gated}>
					{styles}
					<p>last</p>
				</Late>
			</main>,
			createDelivery({ nonce: 'abc' }),
			undefined,
			{
				steps: [
					['', first.open],
					['lost', last.open],
				],
				fails: (html) => html.includes('lost'),
			},
		);
		const resent = sent.slice(0, sent.indexOf('<p>last'));

		expect(resent.match(/<style[^>]*>/g)).toEqual([
			expect.stringMatching(/media="not all" data-precedence="high" data-href="shared"/),
		]);
		expect(resent).toContain('$RR("eco-7B:none","eco-7S:none",[["/shared.css","low"]])</script>');
		expect(resent).not.toMatch(/lost|author|eco-7[BS]:0/);
		expect(resent).toContain('<div hidden id="eco-7S:none"></div>');
		expect(sent.match(/<link rel="preload"[^>]*href="\/shared\.css"/g)).toHaveLength(1);
	});

	it('sends a hoisted style again whose text holds a style tag', async () => {
		const css = '.shared::before { content: "<style>" }';
		const [first, last] = [gate(), gate()];
		const style = <style href="shared" precedence="high" dangerouslySetInnerHTML={{ __html: css }} />;

		const { sent } = await stream(
			<main>
				<Late Gated={first.Gated}>
					{style}
					<p>lost</p>
				</Late>
				<Late Gated={last.Gated}>
					{style}
					<p>last</p>
				</Late>
			</main>,
			undefined,
			undefined,
			{
				steps: [
					['', first.open],
					['lost', last.open],
				],
				fails: (html) => html.includes('lost'),
			},
		);

		expect(sent).toContain('<p>last</p>');
		expect(sent.slice(0, sent.indexOf('<p>last'))).toContain(`data-href="shared">${css}</style>`);
	});

	it('sends the styles React hoisted between the segments of a dropped frame', async () => {
		const style = (name: string) =>
			`<style nonce="abc" media="not all" data-precedence="p" data-href="${name}">.${name}{}</style>`;
		const { sent } = await stream(
			null,
			undefined,
			fakeRuntime('<main></main>', (destination) => {
				setTimeout(() => {
					destination.write(`<div hidden id="eco-7S:0">a${style('inside')}</div>${style('first')}`);
					destination.write(`<table hidden><tbody id="eco-7S:1"></tbody></table>${style('second')}`);
					destination.end();
				});
			}),
			{ fails: () => true },
		);

		expect(sent).toBe(`${style('first')}${style('second')}`);
	});

	it.each([
		['the segment with the placeholder', 'S:0'],
		['the segment that fills it', 'S:1'],
	])('reveals no boundary React sent in segments when core dropped %s', async (_name, lost) => {
		const { sent } = await stream(
			null,
			undefined,
			fakeRuntime('<main></main>', (destination) => {
				setTimeout(() => {
					destination.write('<div hidden id="eco-7S:0">a<template id="eco-7P:1"></template></div>');
					destination.flush();
					destination.write('<div hidden id="eco-7S:1">b</div>');
					destination.write('<script>$RS=function(){};$RS("eco-7S:1","eco-7P:1")</script>');
					destination.write('<script>$RC=function(){};$RC("eco-7B:0","eco-7S:0")</script>');
					destination.write('<div hidden id="eco-7S:2">c</div><script>$RC("eco-7B:2","eco-7S:2")</script>');
					destination.end();
				});
			}),
			{ fails: (html) => html.includes(`id="eco-7${lost}"`) },
		);

		expect(sent).toContain('<script>$RS=function(){};</script><script>$RC=function(){};</script>');
		expect(sent).not.toContain('$RS("');
		expect(sent.match(/\$RC\("[^"]+"/g)).toEqual(['$RC("eco-7B:2"']);
	});

	it('moves whatever React writes behind the shell of a Page to the first frame, known or not', async () => {
		const setup = '<script>somethingNew()</script>';
		const { shell, frames } = await stream(
			null,
			undefined,
			fakeRuntime('<main></main>', (destination) => {
				destination.write(setup);
				destination.end();
			}),
		);

		expect(shell).toBe('<main></main>');
		expect(frames).toEqual([{ before: setup, html: '', after: '' }]);
	});

	it('fails when the end of the shell is missing', async () => {
		const unclosed = fakeRuntime('<main></main>', (destination) => destination.end(), { closed: false });

		await expect(streamReactHtml(unclosed, null, createDelivery())).rejects.toThrow(ReactRenderError);
	});

	it('closes a document in the shell, so late content is not sent after it', async () => {
		const { Gated, open } = gate();
		const { shell, sent } = await stream(
			<html>
				<head>
					<title>t</title>
				</head>
				<body>
					<Late Gated={Gated}>late</Late>
				</body>
			</html>,
			createDelivery({ isDocument: true }),
			undefined,
			{ steps: [['', open]] },
		);

		expect(shell).toMatch(/^<html>.*<\/body><\/html>$/);
		expect(sent).toContain('late');
		expect(sent).not.toContain('</body>');
	});

	it('rejects with the original error when the shell fails, and does not report it twice', async () => {
		const error = new Error('no such report');
		const delivery = createDelivery();
		const Failing = () => {
			throw error;
		};

		await expect(streamReactHtml(runtime, <Failing />, delivery)).rejects.toBe(error);
		expect(delivery.onError).not.toHaveBeenCalled();
	});

	it('reports a failed boundary and sends its retry instruction with the rest', async () => {
		const [bad, good] = [gate(), gate()];
		const delivery = createDelivery();
		const error = new Error('unavailable');

		const { sent } = await stream(
			<main>
				<Late Gated={bad.Gated}>bad</Late>
				<Late Gated={good.Gated}>good</Late>
			</main>,
			delivery,
			undefined,
			{
				steps: [
					['', () => bad.fail(error)],
					['', good.open],
				],
			},
		);

		expect(delivery.onError).toHaveBeenCalledExactlyOnceWith(error, false);
		expect(sent).toContain('$RX("eco-7B:0"');
		expect(sent).toContain('good');
	});

	it.each([false, true])(
		'sends the fallback and stops when the signal aborts (already aborted: %s)',
		async (early) => {
			const { Gated } = gate();
			const controller = new AbortController();
			const element = (
				<main>
					<Late Gated={Gated}>never</Late>
				</main>
			);
			const abort = () => controller.abort(new Error('time limit'));
			if (early) abort();

			const { shell, sent } = await stream(element, createDelivery({ signal: controller.signal }), undefined, {
				steps: early ? [] : [['', abort]],
			});

			expect(shell).toContain('<i>loading</i>');
			expect(sent).toContain('$RX("eco-7B:0"');
		},
	);
});
