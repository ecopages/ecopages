/**
 * Carries what the visitor filled in from one copy of a Page's markup to another.
 * @module
 */

type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const FIELDS = 'input:not([type="hidden"]), textarea, select';

function queryAll<T extends Element>(nodes: readonly Node[], selector: string): T[] {
	return nodes
		.filter((node) => node instanceof Element)
		.flatMap((node) => [...(node.matches(selector) ? [node as T] : []), ...node.querySelectorAll<T>(selector)]);
}

/** Keys each element by its name, its place among the elements with that name, and how many there are. */
function keyByPlace<T>(elements: readonly T[], nameOf: (element: T) => readonly string[]): Map<string, T> {
	const names = elements.map((element) => JSON.stringify(nameOf(element)));
	const totals = new Map<string, number>();
	for (const name of names) totals.set(name, (totals.get(name) ?? 0) + 1);
	const seen = new Map<string, number>();
	return new Map(
		elements.map((element, index) => {
			const name = names[index]!;
			const place = (seen.get(name) ?? 0) + 1;
			seen.set(name, place);
			return [`${name} ${place}/${totals.get(name)}`, element];
		}),
	);
}

/**
 * The fields under `nodes`, each by a key only the same field of another copy of the markup has: its type, id and name,
 * within its form.
 *
 * @remarks
 * A key holds how many forms and fields share the name. When one was added or removed, no place among them is certain,
 * so none of them finds a counterpart: an empty field is better than a value in the wrong one.
 */
function collectFields(nodes: readonly Node[]): Map<string, FormField> {
	const forms = keyByPlace(queryAll<HTMLFormElement>(nodes, 'form'), (form) => [
		form.id,
		form.getAttribute('name') ?? '',
	]);
	const formKeys = new Map(Array.from(forms, ([key, form]) => [form as Element, key]));
	return keyByPlace(queryAll<FormField>(nodes, FIELDS), (field) => {
		const form = field.closest('form');
		return [(form && formKeys.get(form)) ?? '', field.getAttribute('form') ?? '', field.type, field.id, field.name];
	});
}

/**
 * Gives the fields under `to` the values, checks, selections and files of the same fields under `from`.
 *
 * @remarks
 * `cloneNode` copies the attributes of a field, not what the visitor changed. A field without a certain counterpart in
 * `from` keeps its value.
 */
export function copyFieldValues(from: readonly Node[], to: readonly Node[]): void {
	const sources = collectFields(from);
	for (const [key, target] of collectFields(to)) {
		const source = sources.get(key);
		if (!source) continue;
		if (source instanceof HTMLSelectElement && target instanceof HTMLSelectElement) {
			const selected = new Set(Array.from(source.selectedOptions, (option) => option.value));
			for (const option of target.options) option.selected = selected.has(option.value);
		} else if (source instanceof HTMLInputElement && target instanceof HTMLInputElement) {
			target.checked = source.checked;
			if (source.type === 'file') target.files = source.files;
			else target.value = source.value;
		} else {
			target.value = source.value;
		}
	}
}
