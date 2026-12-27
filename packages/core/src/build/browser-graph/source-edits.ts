import type MagicString from 'magic-string';

/** Replaces the text from `start` to `end`; an empty `replacement` removes it. */
export type SourceEdit = { start: number; end: number; replacement: string };

/**
 * Applies range replacements; an edit inside the range of another edit is dropped.
 *
 * @remarks
 * Edits come from independent passes, so an import pruning edit can sit inside a declaration
 * another pass removes. Ranges that overlap without one containing the other are a bug.
 */
export function applySourceEdits(source: MagicString, edits: readonly SourceEdit[]): void {
	const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
	let last: SourceEdit | undefined;
	for (const edit of sorted) {
		if (last && edit.start < last.end) {
			if (edit.end > last.end) {
				throw new Error(`Overlapping source edits at ${last.start}-${last.end} and ${edit.start}-${edit.end}`);
			}
			continue;
		}
		last = edit;
		if (edit.replacement === '') source.remove(edit.start, edit.end);
		else source.overwrite(edit.start, edit.end, edit.replacement);
	}
}
