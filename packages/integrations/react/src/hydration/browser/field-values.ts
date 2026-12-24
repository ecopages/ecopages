/**
 * Carries what the visitor filled in from one copy of a Page's markup to another.
 * @module
 */

type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const FIELDS = 'input:not([type="hidden"]), textarea, select';

/**
 * The fields under `nodes`, each by a key a copy of the same markup gives it too: what names the field, and its place
 * among the fields with that name.
 */
function collectFields(nodes: readonly Node[]): Map<string, FormField> {
	const fields = new Map<string, FormField>();
	const counts = new Map<string, number>();
	for (const node of nodes) {
		if (!(node instanceof Element)) continue;
		const found = node.querySelectorAll<FormField>(FIELDS);
		for (const field of node.matches(FIELDS) ? [node as FormField, ...found] : found) {
			const name = JSON.stringify([field.type, field.id, field.name]);
			const count = counts.get(name) ?? 0;
			counts.set(name, count + 1);
			fields.set(`${name}${count}`, field);
		}
	}
	return fields;
}

/**
 * Gives the fields under `to` the values, checks, selections and files of the same fields under `from`.
 *
 * @remarks
 * `cloneNode` copies the attributes of a field, not what the visitor changed. A field `from` lacks keeps its value.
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
