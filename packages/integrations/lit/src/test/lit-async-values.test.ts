import { describe, expect, it, vi } from 'vitest';
import { html as serverHtml, render } from '@lit-labs/ssr';
import { html, LitElement, nothing } from 'lit';
import { cache } from 'lit/directives/cache.js';
import { classMap } from 'lit/directives/class-map.js';
import { ifDefined } from 'lit/directives/if-defined.js';
import { repeat } from 'lit/directives/repeat.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { until } from 'lit/directives/until.js';
import { ensureLitDomShim } from '../dom-shim.ts';

ensureLitDomShim();
import { renderLitValueToString } from '../utils/lit-html-rendering.ts';

const later = <T>(value: T): Promise<T> => new Promise((resolve) => setTimeout(resolve, 1, value));

const failingLater = () => later(undefined).then(() => Promise.reject(new Error('late failure')));

/** The reasons nothing handled during `run` and shortly after it. */
async function collectUnhandled(run: () => Promise<void>): Promise<unknown[]> {
	const reasons: unknown[] = [];
	const collect = (reason: unknown) => reasons.push(reason);
	process.on('unhandledRejection', collect);
	try {
		await run();
		await new Promise((resolve) => setTimeout(resolve, 20));
	} finally {
		process.off('unhandledRejection', collect);
	}
	return reasons;
}

/** The markup without Lit's hydration comments and the space the formatter puts around tags. */
const renderMarkup = async (value: unknown) =>
	(await renderLitValueToString(value)).replace(/<!--.*?-->/g, '').replace(/>\s+|\s+(?=<)/g, (space) => space.trim());

let elementCount = 0;

function defineElement(element: typeof LitElement): string {
	const tagName = `lit-async-values-${++elementCount}`;
	customElements.define(tagName, element);
	return tagName;
}

class ReceivingElement extends LitElement {
	static received: unknown;
	static override properties = { data: { attribute: false } };
	declare data: unknown;

	override render() {
		ReceivingElement.received = this.data;
		return html`<p>${until(this.data, 'waiting')}</p>`;
	}
}

describe('a promise in a Lit template', () => {
	it.each([
		['a child', () => html`<p>${later('ready')}</p>`, '<p>ready</p>'],
		['a child that is a template', () => html`<p>${later(html`<b>${1}</b>`)}</p>`, '<p><b>1</b></p>'],
		[
			'a promise in the content of another',
			() => html`<p>${later(html`<b>${later(2)}</b>`)}</p>`,
			'<p><b>2</b></p>',
		],
		['a nested template', () => html`<p>${html`<b>${later(3)}</b>`}</p>`, '<p><b>3</b></p>'],
		['a list', () => html`<p>${[1, 2].map(async (item) => html`<b>${item}</b>`)}</p>`, '<p><b>1</b><b>2</b></p>'],
		['an iterator', () => html`<p>${new Set([later(1), later(2)]).values()}</p>`, '<p>12</p>'],
		['an attribute', () => html`<p title=${later('a "b"')}></p>`, '<p title="a &quot;b&quot;"></p>'],
		['a part of an attribute', () => html`<p title="a ${later('b')} c"></p>`, '<p title="a b c"></p>'],
		['a boolean attribute', () => html`<input ?disabled=${later(false)} />`, '<input  />'],
		['a property Lit writes as an attribute', () => html`<p .className=${later('a')}></p>`, '<p class="a"></p>'],
		['the source of an image', () => html`<img .src=${later('/a.png')} />`, '<img src="/a.png" />'],
		['the value of an input', () => html`<input .value=${later('a')} />`, '<input value="a" />'],
		['a directive', () => html`<p title=${ifDefined(later('b') as never)}></p>`, '<p title="b"></p>'],
		['a template in a directive', () => html`<p>${cache(html`<b>${later('c')}</b>`)}</p>`, '<p><b>c</b></p>'],
		[
			'the callback of a directive, which makes a new one per call',
			() =>
				html`<p>
					${repeat(
						[1, 2],
						(item) => item,
						async (item) => html`<b>${later(item)}</b>`,
					)}
				</p>`,
			'<p><b>1</b><b>2</b></p>',
		],
		['markup', () => html`<p>${later(unsafeHTML('<b>raw</b>'))}</p>`, '<p><b>raw</b></p>'],
		['text, which stays escaped', () => html`<p>${later('<b>')}</p>`, '<p>&lt;b&gt;</p>'],
		['a server template', () => serverHtml`<p>${later('ready')}</p>`, '<p>ready</p>'],
		['the whole value', () => [later('ready')], 'ready'],
		['an empty value', () => html`<p>${later(nothing)}${later(null)}</p>`, '<p></p>'],
	])('shows its content for %s', async (_label, template, expected) => {
		expect(await renderMarkup(template())).toBe(expected);
	});

	it('shows each in its place, whatever order they settle in', async () => {
		const first = Promise.withResolvers<string>();
		const second = Promise.withResolvers<string>();
		const markup = renderMarkup(
			html`<p>${first.promise}</p>
				<p title=${second.promise}></p>`,
		);

		second.resolve('second');
		first.resolve('first');

		expect(await markup).toBe('<p>first</p><p title="second"></p>');
	});

	it('fails the render with the reason of one that rejects, and leaves no rejection unhandled', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		const slow = later('slow');
		const failing = Promise.reject(new Error('no data'));

		await expect(
			renderMarkup(
				html`<p>${slow}</p>
					${html`<p>${failing}</p>`}`,
			),
		).rejects.toThrow('no data');
		await later(undefined);
		process.off('unhandledRejection', unhandled);

		expect(unhandled).not.toHaveBeenCalled();
	});

	it.each([
		[
			'a nested template of the content of another',
			() => later(undefined).then(() => html`<p>${failingLater()}</p>`),
		],
		['a list in the content of another', () => later(undefined).then(() => [failingLater()])],
		['the argument of a directive', () => html`<p>${until(failingLater(), 'waiting')}</p>`],
		['a property of an element', () => html`<some-element .data=${failingLater()}></some-element>`],
	])('leaves no rejection unhandled in %s when something else ends the render', async (_label, content) => {
		const unhandled = await collectUnhandled(async () => {
			const value = html`${content()}${Promise.reject(new Error('first'))}`;
			await expect(renderMarkup(value)).rejects.toThrow('first');
		});

		expect(unhandled).toEqual([]);
	});

	it('leaves no rejection unhandled when a directive throws beside it', async () => {
		const unhandled = await collectUnhandled(async () => {
			const throwing = repeat([1], () => {
				throw new Error('no item');
			});
			await expect(
				renderMarkup(
					html`<p>${throwing}</p>
						${[failingLater()]}`,
				),
			).rejects.toThrow('no item');
		});

		expect(unhandled).toEqual([]);
	});

	it('awaits what a settled promise holds without waiting for the others', async () => {
		const slow = Promise.withResolvers<string>();
		const inner = vi.fn(() => 'inner');
		const lazy = { then: (resolve: (value: unknown) => void) => resolve(inner()) };
		const markup = renderMarkup(
			html`<p>${later(html`<b>${lazy}</b>`)}</p>
				<p>${slow.promise}</p>`,
		);

		await vi.waitFor(() => expect(inner).toHaveBeenCalledOnce());
		slow.resolve('slow');

		expect(await markup).toBe('<p><b>inner</b></p><p>slow</p>');
	});

	it('builds an element once and calls a directive once', async () => {
		const built = vi.fn();
		const item = vi.fn(async (value: number) => value);
		const tagName = defineElement(
			class extends LitElement {
				constructor() {
					super();
					built();
				}
			},
		);
		const { html: staticHtml, unsafeStatic } = await import('lit/static-html.js');
		const tag = unsafeStatic(tagName);

		await renderMarkup(
			staticHtml`<${tag} title=${later('a')}>${repeat([1], item)}</${tag}>${later(html`${later(1)}`)}`,
		);

		expect(built).toHaveBeenCalledOnce();
		expect(item).toHaveBeenCalledOnce();
	});

	it('gives an element the promise itself as a property, without waiting for it', async () => {
		const tagName = defineElement(class extends ReceivingElement {});
		const never = new Promise(() => {});
		const { html: staticHtml, unsafeStatic } = await import('lit/static-html.js');
		const tag = unsafeStatic(tagName);

		const markup = await renderMarkup(staticHtml`<${tag} .data=${never}>${later('slotted')}</${tag}>`);

		expect(ReceivingElement.received).toBe(never);
		expect(markup).toContain('<p>waiting</p>');
		expect(markup).toContain('slotted');
	});

	it.each([
		['its template', () => html`<p>${later('late')}</p>`],
		['an attribute', () => html`<p title=${later('late')}></p>`],
		['a property Lit writes as an attribute', () => html`<img .src=${later('late')} />`],
		['its render method', () => later(html`<p>late</p>`)],
	])('fails for a Lit element with one in %s, naming the element', async (_label, render) => {
		const tagName = defineElement(
			class extends LitElement {
				override render() {
					return render();
				}
			},
		);

		await expect(renderMarkup(`<${tagName}></${tagName}>`)).rejects.toThrow(
			`The Lit element <${tagName}> has a promise in its template`,
		);
	});

	it('handles every promise of a Lit element it fails for', async () => {
		const tagName = defineElement(
			class extends LitElement {
				override render() {
					return html`<p>${later('late')}</p>
						${html`<p>${failingLater()}</p>`}`;
				}
			},
		);

		const unhandled = await collectUnhandled(async () => {
			await expect(renderMarkup(`<${tagName}></${tagName}>`)).rejects.toThrow('has a promise in its template');
		});

		expect(unhandled).toEqual([]);
	});
});

describe('a Lit template without a promise', () => {
	it.each([
		[
			'an ordinary one',
			() =>
				html`<ul class=${classMap({ open: true, shut: false })} title="a ${1} b">
					${new Set([1, html`<li>${2}</li>`])}${html`<li>${repeat([3, 4], (item) => html`<b>${item}</b>`)}</li>`}
				</ul>`,
		],
		['a property', () => html`<input .value=${'a'} .data=${{ a: 1 }} @click=${() => {}} />`],
		[
			'a directive that returns a template',
			() => html`<p>${cache(html`<b>${1}</b>`)}${unsafeHTML('<i>raw</i>')}</p>`,
		],
		['one inside a server template', () => serverHtml`<main>${html`<p>${'text'}</p>`}${[1, nothing]}</main>`],
	])('renders as Lit renders it, hydration markers included, for %s', async (_label, template) => {
		expect(await renderLitValueToString(template())).toBe([...render(template())].join(''));
	});

	it('writes an iterable in an attribute as a string', async () => {
		expect(await renderMarkup(html`<a href="?${new URLSearchParams({ page: '2' })}"></a>`)).toBe(
			'<a href="?page=2"></a>',
		);
	});

	it('shows text that reads like a promise', async () => {
		expect(await renderMarkup(html`<code>${'[object Promise]'}</code>`)).toBe('<code>[object Promise]</code>');
	});
});
