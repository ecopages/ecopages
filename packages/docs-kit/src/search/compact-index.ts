import type { AsPlainObject } from 'minisearch';

/**
 * MiniSearch's serialised index in a layout that compresses smaller than MiniSearch's own.
 *
 * @remarks
 * MiniSearch numbers records from 0 in the order they are added and the provider never removes one, so a record's
 * number is its position in `ids`, `fieldLength` and `stored`. Each term is one line of `terms`:
 * `<shared>:<suffix>|<field 0>|<field 1>|...`. `shared` is how many leading characters the term has in common with the
 * line before, which MiniSearch's radix tree order keeps long. A field is the term's matches in it, as comma
 * separated record gaps (from -1, small because a page's sections are added together), each `<gap>x<count>` when the
 * term occurs more than once in the record, and empty when the term has no match in the field. A term holds only
 * letters, marks and digits, since the provider splits words at anything else, so none of `|` and `:` is in one.
 */
export type CompactIndex = {
	serializationVersion: number;
	ids: string[];
	fieldLength: number[][];
	averageFieldLength: number[];
	stored: (string | undefined)[][];
	terms: string[];
};

function commonPrefixLength(a: string, b: string): number {
	let length = 0;
	while (length < a.length && length < b.length && a[length] === b[length]) length++;
	return length;
}

function writePostings(postings: Record<string, number> | undefined): string {
	if (!postings) return '';
	let previous = -1;
	return Object.keys(postings)
		.map(Number)
		.sort((a, b) => a - b)
		.map((record) => {
			const gap = record - previous;
			previous = record;
			const count = postings[record]!;
			return count === 1 ? String(gap) : `${gap}x${count}`;
		})
		.join(',');
}

function readPostings(line: string): Record<string, number> | undefined {
	if (line === '') return undefined;
	const postings: Record<string, number> = {};
	let record = -1;
	for (const entry of line.split(',')) {
		const [gap, count] = entry.split('x');
		record += Number(gap);
		postings[record] = count === undefined ? 1 : Number(count);
	}
	return postings;
}

/**
 * The compact form of `index`, a MiniSearch index whose records were all added and none removed, keeping the
 * `storeFields` of each record.
 *
 * @throws When the index's record numbers have gaps.
 */
export function compactIndex(index: AsPlainObject, storeFields: readonly string[]): CompactIndex {
	const count = index.documentCount;
	if (index.nextId !== count)
		throw new Error('[@ecopages/docs-kit] The MiniSearch index numbers its records with gaps.');
	const numbers = Array.from({ length: count }, (_, record) => record);
	const fieldCount = index.averageFieldLength.length;
	let previous = '';
	return {
		serializationVersion: index.serializationVersion,
		ids: numbers.map((record) => String(index.documentIds[record])),
		fieldLength: numbers.map((record) => index.fieldLength[record]!),
		averageFieldLength: index.averageFieldLength,
		stored: numbers.map((record) => {
			const stored = index.storedFields[record] as Record<string, string | undefined>;
			return storeFields.map((field) => stored[field]);
		}),
		terms: index.index.map(([term, fields]) => {
			const shared = commonPrefixLength(previous, term);
			previous = term;
			const postings = Array.from({ length: fieldCount }, (_, field) => writePostings(fields[field]));
			return `${shared}:${term.slice(shared)}|${postings.join('|')}`;
		}),
	};
}

/** The MiniSearch index {@link compactIndex} wrote, for `MiniSearch.loadJS()`. */
export function expandIndex(
	index: CompactIndex,
	fields: readonly string[],
	storeFields: readonly string[],
): AsPlainObject {
	const byRecord = <T>(values: readonly T[]) => Object.fromEntries(values.map((value, record) => [record, value]));
	let previous = '';
	return {
		documentCount: index.ids.length,
		nextId: index.ids.length,
		documentIds: byRecord(index.ids),
		fieldIds: Object.fromEntries(fields.map((field, id) => [field, id])),
		fieldLength: byRecord(index.fieldLength),
		averageFieldLength: index.averageFieldLength,
		storedFields: byRecord(
			index.stored.map((values) => Object.fromEntries(storeFields.map((field, i) => [field, values[i]]))),
		),
		dirtCount: 0,
		index: index.terms.map((line) => {
			const [head = '', ...postings] = line.split('|');
			const colon = head.indexOf(':');
			const term = previous.slice(0, Number(head.slice(0, colon))) + head.slice(colon + 1);
			previous = term;
			const entries: Record<string, Record<string, number>> = {};
			postings.forEach((text, field) => {
				const expanded = readPostings(text);
				if (expanded) entries[field] = expanded;
			});
			return [term, entries];
		}),
		serializationVersion: index.serializationVersion,
	};
}
