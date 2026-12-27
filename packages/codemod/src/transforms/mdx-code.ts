/**
 * The code of an MDX file, as one program a transform can read.
 *
 * @remarks
 * jscodeshift parses modules, not MDX. The code in MDX is its `import` and `export` blocks, its tags and its `{...}`
 * expressions, so these are copied into a program, each with the place it came from, and the edits a transform makes
 * there are moved back. Code blocks and inline code are text and are left out.
 */

import type { Edit } from './source-edits.ts';

/** A piece of code in an MDX file. */
interface CodePart {
	/** Where `text` starts in the file. */
	start: number;
	text: string;
	/** What makes `text` a statement of its own. */
	before: string;
	after: string;
}

/** The code of an MDX file. */
export interface MdxProgram {
	source: string;
	/** The pieces of code that do not parse, and so are not in `source`. */
	unparsed: string[];
	/** The line of the file a line of the program came from. */
	toFileLine(line: number): number;
	/** Moves edits of the program to the file. */
	toFileEdits(edits: readonly Edit[]): Edit[];
}

/** A fenced code block, up to its closing fence or the end of the file. */
const FENCE = /[ \t>]*(`{3,}|~{3,})[^\n]*(?:\n(?![ \t>]*\1)[^\n]*)*(?:\n[^\n]*)?/y;
const INLINE_CODE = /(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?[^`]\1(?!`)/y;
const MODULE_BLOCK = /(?:import|export)\b(?=[\s{*'"])/y;
const TAG = /<([A-Za-z][\w.]*)(?=[\s/>])/y;
function matchAt(pattern: RegExp, source: string, index: number): RegExpExecArray | null {
	pattern.lastIndex = index;
	return pattern.exec(source);
}

/** The offset after the string that starts at `index`, or after its quote when no line of it ends. */
function skipString(source: string, index: number): number {
	const quote = source[index]!;
	for (let end = index + 1; end < source.length; end += 1) {
		if (source[end] === '\\') end += 1;
		else if (source[end] === quote) return end + 1;
		else if (source[end] === '\n' && quote !== '`') break;
	}
	return index + 1;
}

/** The offset of the `closer` that ends the code from `index`, past nested braces and strings, or `-1`. */
function findCloser(source: string, index: number, closer: '}' | '>'): number {
	let depth = 0;
	for (let end = index; end < source.length;) {
		const character = source[end]!;
		if (depth === 0 && character === closer) return end;
		if (/['"`]/.test(character)) {
			end = skipString(source, end);
			continue;
		}
		if (character === '{') depth += 1;
		if (character === '}') depth -= 1;
		end += 1;
	}
	return -1;
}

/**
 * The end of the `import` or `export` block at `start`: its first blank line, or a later one when the code before it
 * does not parse, as in a function with a blank line in its body.
 */
function findBlockEnd(source: string, start: number, parses: (code: string) => boolean): number {
	const blankLine = /\n[ \t]*\r?\n|$(?![\s\S])/g;
	blankLine.lastIndex = start;
	let first: number | undefined;
	for (let match = blankLine.exec(source); match; match = blankLine.exec(source)) {
		first ??= match.index;
		if (parses(source.slice(start, match.index))) return match.index;
		if (match.index >= source.length) break;
		blankLine.lastIndex = match.index + 1;
	}
	return first ?? source.length;
}

/** The code that starts at `index`, if any. */
function readPart(source: string, index: number, parses: (code: string) => boolean): CodePart | undefined {
	const isLineStart = index === 0 || source[index - 1] === '\n';
	if (isLineStart && matchAt(MODULE_BLOCK, source, index)) {
		return { start: index, text: source.slice(index, findBlockEnd(source, index, parses)), before: '', after: '' };
	}
	if (source[index] === '{') {
		const end = findCloser(source, index + 1, '}');
		return end === -1
			? undefined
			: { start: index + 1, text: source.slice(index + 1, end), before: '(', after: ');' };
	}
	const tag = matchAt(TAG, source, index);
	const end = tag ? findCloser(source, index + tag[0].length, '>') : -1;
	if (!tag || end === -1) return undefined;
	const text = source.slice(index, end + 1);
	return { start: index, text, before: '(', after: text.endsWith('/>') ? ');' : `</${tag[1]}>);` };
}

function findCode(source: string, parses: (code: string) => boolean): CodePart[] {
	const parts: CodePart[] = [];
	const frontMatter = /^---\r?\n[\s\S]*?\r?\n---/.exec(source);
	for (let index = frontMatter?.[0].length ?? 0; index < source.length;) {
		const isLineStart = index === 0 || source[index - 1] === '\n';
		const text = (isLineStart && matchAt(FENCE, source, index)) || matchAt(INLINE_CODE, source, index);
		if (text) {
			index += text[0].length;
			continue;
		}
		if (source[index] === '\\') {
			index += 2;
			continue;
		}
		const part = readPart(source, index, parses);
		if (part) parts.push(part);
		index = part ? part.start + part.text.length : index + 1;
	}
	return parts;
}

/**
 * Reads the code of an MDX file.
 *
 * @param parses - Whether a piece of code parses.
 * @param names - The names whose uses must not be lost: a piece that does not parse stands in the program as a list of
 * the ones it holds.
 */
export function readMdxProgram(
	source: string,
	parses: (code: string) => boolean,
	names: (program: string) => readonly string[],
): MdxProgram {
	const parts = findCode(source, parses);
	const statementOf = ({ before, text, after }: CodePart) => `${before}${text}${after}`;
	const readable = new Set(parts.filter((part) => parses(statementOf(part))));
	const kept = names([...readable].map(statementOf).join('\n'));
	const placed: Array<{ part: CodePart; start: number; line: number; fileLine: number }> = [];
	const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;
	let program = '';
	for (const part of parts) {
		const held = kept.filter((name) =>
			new RegExp(`(?<![\\w$.-])${name.replace(/\$/g, '\\$')}(?![\\w$-])`).test(part.text),
		);
		const statement = readable.has(part) ? statementOf(part) : held.length > 0 ? `(${held.join(', ')});` : '';
		if (statement === '') continue;
		placed.push({
			part,
			start: program.length + part.before.length,
			line: lineAt(program, program.length),
			fileLine: lineAt(source, part.start),
		});
		program += `${statement}\n`;
	}
	return {
		source: program,
		unparsed: parts.filter((part) => !readable.has(part)).map(({ text }) => text),
		toFileLine: (line) => {
			const place = placed.findLast((candidate) => candidate.line <= line);
			return place ? place.fileLine + line - place.line : line;
		},
		toFileEdits: (edits) =>
			edits.map((edit) => {
				const place = placed.findLast((candidate) => candidate.start <= edit.start);
				const offset = place ? place.part.start - place.start : 0;
				return { ...edit, start: edit.start + offset, end: edit.end + offset };
			}),
	};
}
