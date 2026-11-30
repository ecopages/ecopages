/**
 * Source edits shared by the client graph transforms.
 */

export type SourceEdit = { start: number; end: number; replacement: string };

/**
 * Applies range replacements; an edit inside the range of another edit is dropped.
 *
 * @remarks
 * Edits come from independent passes, so an import pruning edit can sit inside a declaration
 * another pass removes. Ranges that overlap without one containing the other are a bug.
 */
export function applySourceEdits(source: string, edits: readonly SourceEdit[]): string {
	const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
	const outermost: SourceEdit[] = [];
	for (const edit of sorted) {
		const last = outermost.at(-1);
		if (last && edit.start < last.end) {
			if (edit.end > last.end) {
				throw new Error(`Overlapping source edits at ${last.start}-${last.end} and ${edit.start}-${edit.end}`);
			}
			continue;
		}
		outermost.push(edit);
	}

	let transformed = source;
	for (const edit of outermost.reverse()) {
		transformed = `${transformed.slice(0, edit.start)}${edit.replacement}${transformed.slice(edit.end)}`;
	}
	return transformed;
}
