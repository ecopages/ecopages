import { render } from '@lit-labs/ssr';
import { LitElementRenderer } from '@lit-labs/ssr/lib/lit-element-renderer.js';
import { reflectedAttributeName } from '@lit-labs/ssr/lib/reflected-attributes.js';
import { isRenderLightDirective } from '@lit-labs/ssr-client/directives/render-light.js';
import { noChange, type TemplateResult } from 'lit';
import { Directive, directive, PartType, type PartInfo } from 'lit/directive.js';
import { getDirectiveClass, isTemplateResult } from 'lit/directive-helpers.js';

const CHILD_PART: PartInfo = { type: PartType.CHILD };

const ignoreError = () => {};

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';
}

/** Hands `value` to Lit as the result of a directive, which Lit takes as it is. */
const asIs = directive(
	class extends Directive {
		override render(value: unknown): unknown {
			return value;
		}
	},
);

/** Records the part Lit puts each value of a template in. */
const recordPart = directive(
	class extends Directive {
		private readonly part: PartInfo;

		constructor(part: PartInfo) {
			super(part);
			this.part = part;
		}

		override render(index: number, parts: PartInfo[]): unknown {
			parts[index] = this.part;
			return noChange;
		}
	},
);

const partsByTemplate = new WeakMap<TemplateStringsArray, PartInfo[]>();

/** The part of each value, which only Lit knows, except of an event listener or an element, which it never writes. */
function readParts(template: TemplateResult): PartInfo[] {
	const known = partsByTemplate.get(template.strings);
	if (known) return known;
	const parts: PartInfo[] = [];
	const values = template.values.map((_, index) => recordPart(index, parts));
	Array.from(render({ ...template, values }, { elementRenderers: [] }));
	partsByTemplate.set(template.strings, parts);
	return parts;
}

/** Whether Lit writes the value of `part`. It hands any other to an element, which can take a promise. */
function isWritten(part: PartInfo | undefined): part is PartInfo {
	if (part?.type !== PartType.PROPERTY || part.strings !== undefined) return part !== undefined;
	return reflectedAttributeName(part.tagName, part.name) !== undefined;
}

/** Keeps a rejection from ending the process when nothing waits for that promise any more. */
function handleRejections(values: readonly unknown[]): void {
	for (const value of values) if (value instanceof Promise) value.catch(ignoreError);
}

/**
 * Settles each value and passes them to `build`: at once, or in a promise when one of them has to be awaited.
 *
 * @remarks
 * Each promise gets a handler first, and every value is visited, also after one that throws. So none can reject
 * unhandled, whatever ends the render.
 */
function settleAll<T>(
	values: readonly T[],
	settle: (value: T, index: number) => unknown,
	build: (values: unknown[]) => unknown,
): unknown {
	handleRejections(values);
	let failure: { error: unknown } | undefined;
	const settled = values.map((value, index) => {
		try {
			return settle(value, index);
		} catch (error) {
			failure ??= { error };
			return undefined;
		}
	});
	const pending = settled.some(isThenable) ? Promise.all(settled) : undefined;
	if (failure) {
		pending?.catch(ignoreError);
		throw failure.error;
	}
	return pending ? pending.then(build) : build(settled);
}

/**
 * Replaces each promise Lit would write as `[object Promise]` with its content, also inside templates, lists and what
 * a directive returns.
 *
 * @remarks
 * A directive runs here, once, so a promise from its callback is found too. What it returned goes to Lit through
 * {@link asIs}, because Lit chooses hydration markers by whether a value is a directive. Outside a child position only
 * an array is a list: Lit writes any other iterable, such as `URLSearchParams`, as a string.
 *
 * @returns The value for Lit, or a promise of it when it holds a promise.
 */
function settleValue(value: unknown, part: PartInfo | undefined): unknown {
	if (typeof value !== 'object' || value === null || isRenderLightDirective(value)) return value;
	if (!isWritten(part)) return isThenable(value) ? asIs(value) : value;
	if (isThenable(value)) return Promise.resolve(value).then((content) => settleValue(content, part));
	if (isTemplateResult(value) && 'strings' in value) {
		return settleAll(
			value.values,
			(inner, index) => (typeof inner === 'object' ? settleValue(inner, readParts(value)[index]) : inner),
			(values) => ({ ...value, values }),
		);
	}
	const DirectiveClass = getDirectiveClass(value);
	if (DirectiveClass) {
		const { values } = value as unknown as { values: unknown[] };
		handleRejections(values);
		return settleAll(
			[new DirectiveClass(part).render(...values)],
			(result) => settleValue(result, part),
			([result]) => asIs(result),
		);
	}
	if (Array.isArray(value) || (part.type === PartType.CHILD && Symbol.iterator in value)) {
		return settleAll(
			[...(value as Iterable<unknown>)],
			(item) => settleValue(item, part),
			(items) => items,
		);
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
			if (renderTemplate) element[method] = () => this.settleNow(renderTemplate.call(element));
		}
	}

	private settleNow(template: unknown): unknown {
		const settled = settleValue(template, CHILD_PART);
		if (!isThenable(settled)) return settled;
		settled.then(undefined, ignoreError);
		throw new Error(
			`[ecopages] The Lit element <${this.tagName}> has a promise in its template, which Lit cannot show on the server or in the browser. Await the data in the component that renders the element and pass it as a property, or show a placeholder with until(promise, placeholder).`,
		);
	}
}

/**
 * Renders a Lit value, with the content of each promise in it in place, which `@lit-labs/ssr` does not wait for.
 *
 * @throws The reason of a promise that rejects, or an error that names the element whose own template has a promise.
 */
export async function renderLitValue(value: unknown): Promise<string> {
	const settled = await settleValue(value, CHILD_PART);
	return Array.from(render(settled, { elementRenderers: [SynchronousElementRenderer] })).join('');
}
