type TemplateContentShape = {
	strings: readonly string[];
	values?: readonly unknown[];
	/**
	 * The JSX props of a custom element root, which `@ecopages/jsx` renders a registered element from on the server
	 * in place of `strings`.
	 */
	ssrIntrinsicProps?: Record<string, unknown>;
	[key: string]: unknown;
};

/** What `@ecopages/jsx` wraps an element in when it has a `key`. */
type KeyedValueShape = {
	key: string | number;
	value: unknown;
};

type MarkupNodeLikeShape = {
	nodeType: number;
	outerHTML?: string;
	childNodes?: readonly unknown[];
	textContent?: string;
	[key: string]: unknown;
};

function cloneTemplateStrings(strings: readonly string[], firstString: string): string[] {
	const nextStrings = [...strings];
	nextStrings[0] = firstString;

	const rawDescriptor = Object.getOwnPropertyDescriptor(strings, 'raw');
	if (rawDescriptor && Array.isArray(rawDescriptor.value)) {
		const rawStrings = [...rawDescriptor.value];
		rawStrings[0] = firstString;
		Object.defineProperty(nextStrings, 'raw', {
			...rawDescriptor,
			value: rawStrings,
		});
	}

	return nextStrings;
}

/**
 * Adds the trigger to the props of a custom element root, so the attribute survives when the element is rendered
 * from its props.
 *
 * @remarks
 * `@ecopages/jsx` serializes a template whose root is a registered custom element from `ssrIntrinsicProps`, not from
 * `strings`, so an attribute added to `strings[0]` alone never reaches the HTML.
 */
function withTriggerProp(
	props: Record<string, unknown> | undefined,
	triggerId: string,
): Record<string, unknown> | undefined {
	if (typeof props !== 'object' || props === null) return props;
	if (props['data-eco-trigger'] !== undefined && props['data-eco-trigger'] !== null) return props;
	return { ...props, 'data-eco-trigger': triggerId };
}

function cloneStampedTemplateContent<T extends TemplateContentShape>(
	content: T,
	firstString: string,
	triggerId: string,
	stampsRoot: boolean,
): T {
	const descriptors = Object.getOwnPropertyDescriptors(content);
	const clonedContent = Object.create(Object.getPrototypeOf(content)) as T;
	const stringsDescriptor = descriptors.strings;
	const propsDescriptor = descriptors.ssrIntrinsicProps;

	Object.defineProperties(clonedContent, {
		...descriptors,
		strings: {
			...stringsDescriptor,
			value: cloneTemplateStrings(content.strings, firstString),
		},
		...(stampsRoot && propsDescriptor && 'value' in propsDescriptor
			? {
					ssrIntrinsicProps: {
						...propsDescriptor,
						value: withTriggerProp(content.ssrIntrinsicProps, triggerId),
					},
				}
			: {}),
	});

	return clonedContent;
}

function cloneMarkupNodeLikeWithUpdatedOuterHtml<T extends MarkupNodeLikeShape>(content: T, outerHTML: string): T {
	const descriptors = Object.getOwnPropertyDescriptors(content);
	const clonedContent = Object.create(Object.getPrototypeOf(content)) as T;
	const outerHTMLDescriptor = descriptors.outerHTML;

	Object.defineProperties(clonedContent, {
		...descriptors,
		outerHTML: {
			configurable: outerHTMLDescriptor?.configurable ?? true,
			enumerable: outerHTMLDescriptor?.enumerable ?? true,
			writable: true,
			value: outerHTML,
		},
	});

	return clonedContent;
}

/**
 * Returns `true` when `value` is a thenable (Promise-like) object.
 *
 * Used to transparently handle both synchronous and asynchronous component
 * render results without requiring every caller to branch on `instanceof Promise`.
 *
 * @typeParam T Expected resolved type of the thenable.
 */
export function isThenable<T>(value: unknown): value is PromiseLike<T> {
	return (
		typeof value === 'object' &&
		value !== null &&
		'then' in value &&
		typeof (value as { then?: unknown }).then === 'function'
	);
}

function isTemplateContentShape(value: unknown): value is TemplateContentShape {
	return (
		typeof value === 'object' &&
		value !== null &&
		Array.isArray((value as { strings?: unknown }).strings) &&
		(((value as { values?: unknown }).values ?? undefined) === undefined ||
			Array.isArray((value as { values?: unknown }).values))
	);
}

function isKeyedValueShape(value: unknown): value is KeyedValueShape {
	if (typeof value !== 'object' || value === null || !('value' in value) || !('key' in value)) return false;
	return typeof value.key === 'string' || typeof value.key === 'number';
}

function isMarkupNodeLikeShape(value: unknown): value is MarkupNodeLikeShape {
	return (
		typeof value === 'object' && value !== null && typeof (value as { nodeType?: unknown }).nodeType === 'number'
	);
}

/** Returns whether a value looks like a DOM-like markup node from SSR integrations. */
export function isMarkupNodeLike(value: unknown): value is MarkupNodeLikeShape {
	return isMarkupNodeLikeShape(value);
}

function openingTagHasTriggerAttribute(str: string, insertAt: number): boolean {
	const rest = str.slice(insertAt);
	const end = rest.search(/\/?>/);
	const opening = end === -1 ? rest : rest.slice(0, end);
	return /(?:^|\s)data-eco-trigger=/.test(opening);
}

function injectTriggerAttributeIntoString(content: string, triggerId: string): StampedContent<string> {
	const str = content;
	let i = 0;

	while (i < str.length) {
		if (str[i] !== '<') {
			i++;
			continue;
		}

		const next = str[i + 1];

		if (next === '!' || next === '?') {
			const end = str.indexOf('>', i);
			if (end === -1) break;
			i = end + 1;
			continue;
		}

		if (next && /[a-zA-Z]/.test(next)) {
			const tagSlice = str.slice(i + 1);
			let nameEnd = tagSlice.search(/[\s/>]/);
			if (nameEnd === -1) {
				if (!/^[a-zA-Z][\w:-]*$/.test(tagSlice)) {
					break;
				}
				nameEnd = tagSlice.length;
			}
			const insertAt = i + 1 + nameEnd;
			if (openingTagHasTriggerAttribute(str, insertAt)) {
				return { content: str, reachedElement: true };
			}
			return {
				content: `${str.slice(0, insertAt)} data-eco-trigger="${triggerId}"${str.slice(insertAt)}`,
				reachedElement: true,
			};
		}

		break;
	}

	return { content: str, reachedElement: false };
}

type StampedContent<T> = {
	content: T;
	/** Whether an element opening tag was found, so later fragment siblings must stay untouched. */
	reachedElement: boolean;
};

function stampContent(content: unknown, triggerId: string): StampedContent<unknown> {
	if (Array.isArray(content)) {
		let reachedElement = false;
		const stamped = content.map((item: unknown) => {
			if (reachedElement) return item;
			const result = stampContent(item, triggerId);
			reachedElement = result.reachedElement;
			return result.reachedElement ? result.content : item;
		});
		return { content: stamped, reachedElement };
	}

	if (isTemplateContentShape(content)) {
		if (content.strings.length === 0) {
			return { content: String(content), reachedElement: false };
		}

		const first = injectTriggerAttributeIntoString(content.strings[0] ?? '', triggerId);
		return {
			content: cloneStampedTemplateContent(content, first.content, triggerId, first.reachedElement),
			reachedElement: first.reachedElement,
		};
	}

	if (isMarkupNodeLikeShape(content) && typeof content.outerHTML === 'string') {
		const outer = injectTriggerAttributeIntoString(content.outerHTML, triggerId);
		return {
			content: cloneMarkupNodeLikeWithUpdatedOuterHtml(content, outer.content),
			reachedElement: outer.reachedElement,
		};
	}

	if (isKeyedValueShape(content)) {
		const keyed = stampContent(content.value, triggerId);
		return {
			content: keyed.reachedElement ? { ...content, value: keyed.content } : content,
			reachedElement: keyed.reachedElement,
		};
	}

	return injectTriggerAttributeIntoString(String(content), triggerId);
}

/**
 * Injects `data-eco-trigger` into the first real HTML element opening tag of
 * a component's rendered output string.
 *
 * The scan skips over leading whitespace, HTML comments (`<!-- -->`), CDATA
 * sections, and doctype declarations so that the attribute is always placed on
 * the first actual element — not spurious markup that can precede it.
 *
 * The insertion point is the end of the element's tag name, before any existing
 * attributes or the closing `>`, which produces output like:
 *
 * ```html
 * <my-element data-eco-trigger="eco-trigger-abc123" class="foo">…</my-element>
 * ```
 *
 * When no eligible opening tag is found the original string is returned
 * unchanged so callers never receive a broken fragment.
 *
 * An array (a JSX fragment) keeps its shape: the trigger goes on the first
 * element found in document order, skipping text, `null`, booleans and nested
 * arrays that hold no element, and later siblings are returned untouched. An
 * element with a `key` keeps its key, and the trigger goes on the element itself.
 *
 * @remarks
 * `@ecopages/jsx` beta.8+ keeps attribute names in `parts`, so template
 * `strings[0]` is often just the opening tag name (`<html`) with no trailing
 * delimiter. In that shape the attribute is appended at the end of that string.
 *
 * @param content Rendered HTML string (or any value coercible to string).
 * @param triggerId Stable trigger identifier produced by `buildResolvedLazyTriggers`.
 */
export function addTriggerAttribute(content: string, triggerId: string): string;
export function addTriggerAttribute<T extends TemplateContentShape>(content: T, triggerId: string): T;
export function addTriggerAttribute<T extends MarkupNodeLikeShape>(content: T, triggerId: string): T;
export function addTriggerAttribute<T extends readonly unknown[]>(content: T, triggerId: string): T;
export function addTriggerAttribute(content: unknown, triggerId: string): unknown;
export function addTriggerAttribute(content: unknown, triggerId: string): unknown {
	return stampContent(content, triggerId).content;
}
