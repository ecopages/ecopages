import { render, type RenderInfo } from '@lit-labs/ssr';
import { LitElementRenderer } from '@lit-labs/ssr/lib/lit-element-renderer.js';
import { reflectedAttributeName } from '@lit-labs/ssr/lib/reflected-attributes.js';
import { isRenderLightDirective } from '@lit-labs/ssr-client/directives/render-light.js';
import { nothing } from 'lit';
import { Directive, directive, PartType, type PartInfo } from 'lit/directive.js';
import { getDirectiveClass, isTemplateResult } from 'lit/directive-helpers.js';

/** Returns what to print for a promise in a place where Lit would write `[object Promise]`. */
type ReadPromise = (promise: PromiseLike<unknown>) => unknown;

/**
 * The values of one render that must be computed once, however often the render starts again: what a directive
 * returned, whose callbacks can make a new promise per call, and the items of an iterator.
 */
type ComputedValues = WeakMap<object, unknown>;

/** Ends a render that met a promise which has not settled yet. */
class UnsettledPromise extends Error {}

const ignoreError = () => {};

const CHILD_PART: PartInfo = { type: PartType.CHILD };

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';
}

function isIterable(value: unknown): value is Iterable<unknown> {
	return typeof value === 'object' && value !== null && Symbol.iterator in value;
}

/** Whether Lit hands the value of `part` to an element as it is, and writes nothing. */
function isGivenToElement(part: PartInfo): boolean {
	return (
		part.type === PartType.PROPERTY &&
		part.strings === undefined &&
		reflectedAttributeName(part.tagName.toLowerCase(), part.name) === undefined
	);
}

/**
 * Prepares a value of a Lit template for its place, which only Lit knows: it gives a directive the part it is in.
 *
 * @remarks
 * A value passed to an element's property stays as it is, since an element can take a promise.
 */
class PrintableDirective extends Directive {
	private readonly part: PartInfo;

	constructor(part: PartInfo) {
		super(part);
		this.part = part;
	}

	override render(value: unknown, read: ReadPromise, computed: ComputedValues): unknown {
		return isGivenToElement(this.part) ? value : toPrintable(value, this.part, read, computed);
	}
}

const printable = directive(PrintableDirective);

/**
 * Replaces each promise in `value` with what `read` returns for it, also inside templates, lists and the result of a
 * directive.
 *
 * @remarks
 * A nested template is copied and not wrapped in a directive, because Lit decides on its hydration markers before it
 * resolves one. Outside a child position only an array is a list: Lit writes any other iterable, such as
 * `URLSearchParams`, as a string.
 */
function toPrintable(value: unknown, part: PartInfo, read: ReadPromise, computed: ComputedValues): unknown {
	const prepare = (inner: unknown) => toPrintable(inner, part, read, computed);
	const once = (key: object, compute: () => unknown) => {
		if (!computed.has(key)) computed.set(key, compute());
		return computed.get(key);
	};

	if (isThenable(value)) return prepare(read(value));
	if (isTemplateResult(value)) {
		const values = value.values.map((inner) => {
			if (isTemplateResult(inner)) return toPrintable(inner, CHILD_PART, read, computed);
			const isPrepared = typeof inner !== 'object' || inner === null || isRenderLightDirective(inner);
			return isPrepared ? inner : printable(inner, read, computed);
		});
		return { ...value, values };
	}
	const DirectiveClass = getDirectiveClass(value);
	if (DirectiveClass) {
		if (isRenderLightDirective(value)) return value;
		const { values } = value as { values: unknown[] };
		return prepare(once(value as object, () => new DirectiveClass(part).render(...values)));
	}
	if (Array.isArray(value)) return value.map(prepare);
	if (part.type === PartType.CHILD && isIterable(value)) {
		return (once(value, () => [...value]) as unknown[]).map(prepare);
	}
	return value;
}

/**
 * Renders a Lit element, and fails when its template shows a promise.
 *
 * @remarks
 * The browser renders the same template again to hydrate it, and Lit cannot show a promise there either, so waiting
 * on the server would only move the fault.
 */
class SynchronousElementRenderer extends LitElementRenderer {
	constructor(tagName: string) {
		super(tagName);
		const element = this.element as unknown as Record<'render' | 'renderLight', (() => unknown) | undefined>;
		for (const method of ['render', 'renderLight'] as const) {
			const renderTemplate = element[method];
			if (typeof renderTemplate !== 'function') continue;
			element[method] = () =>
				toPrintable(renderTemplate.call(element), CHILD_PART, this.refusePromise, new WeakMap());
		}
	}

	private readonly refusePromise: ReadPromise = (promise) => {
		if (promise instanceof Promise) promise.catch(ignoreError);
		throw new Error(
			`[ecopages] The Lit element <${this.tagName}> has a promise in its template, which Lit cannot show on the server or in the browser. Await the data in the component that renders the element and pass it as a property, or show a placeholder with until(promise, placeholder).`,
		);
	};
}

function renderNow(value: unknown, renderInfo: Partial<RenderInfo>): string {
	let html = '';
	for (const chunk of render(value as Parameters<typeof render>[0], renderInfo)) html += chunk;
	return html;
}

/**
 * Renders a Lit value, with the content of each promise in it in place.
 *
 * @remarks
 * `@lit-labs/ssr` renders without waiting and writes a promise as `[object Promise]`. A render that meets one
 * therefore stops, waits and starts again. In between, a pass that renders no element finds every other promise of the
 * template, so they are all awaited together and none can reject unhandled.
 *
 * @throws The reason of a promise that rejects, or an error that names the element whose own template has a promise.
 */
export async function renderLitValue(value: unknown): Promise<string> {
	const settled = new Map<PromiseLike<unknown>, unknown>();
	const computed: ComputedValues = new WeakMap();

	while (true) {
		try {
			const prepared = toPrintable(
				value,
				CHILD_PART,
				(promise) => {
					if (!settled.has(promise)) throw new UnsettledPromise();
					return settled.get(promise);
				},
				computed,
			);
			return renderNow(prepared, { elementRenderers: [SynchronousElementRenderer] });
		} catch (error) {
			if (!(error instanceof UnsettledPromise)) throw error;
		}

		const unsettled = new Set<PromiseLike<unknown>>();
		const prepared = toPrintable(
			value,
			CHILD_PART,
			(promise) => {
				if (settled.has(promise)) return settled.get(promise);
				unsettled.add(promise);
				return nothing;
			},
			computed,
		);
		renderNow(prepared, { elementRenderers: [] });
		await Promise.all(Array.from(unsettled, async (promise) => settled.set(promise, await promise)));
	}
}
