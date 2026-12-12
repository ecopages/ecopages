import path from 'node:path';
import { fileSystem } from '@ecopages/file-system';

/**
 * Repository root, the base for every `file="..."` path in a docs fence and every `file` of a `CodeTabs` tab.
 *
 * @remarks
 * It resolves from the working directory, the docs app root for `ecopages dev` and `ecopages build`: the plugin also
 * runs inside the bundled Generated Files of the Markdown twin and the search index, whose own path is not in the
 * repository's source tree.
 */
export const REPO_ROOT = path.resolve(process.cwd(), '../..');

interface SnippetSpec {
	file: string;
	region?: string;
}

/** The estree nodes a `CodeTabs` `tabs` expression is made of, as far as the plugin reads them. */
interface EstreeNode {
	type: string;
	key?: EstreeNode;
	name?: string;
	value?: unknown;
	properties?: EstreeNode[];
	elements?: (EstreeNode | null)[];
	expression?: EstreeNode;
	body?: EstreeNode[];
	kind?: 'init';
	computed?: boolean;
	method?: boolean;
	shorthand?: boolean;
}

interface JsxAttribute {
	type: string;
	name?: string;
	value?: string | { type: string; data?: { estree?: EstreeNode } } | null;
}

interface CodeNode {
	type: string;
	name?: string | null;
	meta?: string | null;
	value?: string;
	attributes?: JsxAttribute[];
	children?: CodeNode[];
}

/** Reads `file="..."` and `region="..."` from a fence info string, or returns `undefined` when there is no `file`. */
export function parseSnippetMeta(meta: string | null | undefined): SnippetSpec | undefined {
	const file = meta?.match(/\bfile="([^"]+)"/)?.[1];
	if (!file) {
		return undefined;
	}
	return { file, region: meta?.match(/\bregion="([^"]+)"/)?.[1] };
}

/**
 * Returns the lines between `#region <name>` and `#endregion <name>` markers, or the whole file
 * without its marker lines when no region is asked for.
 */
function selectRegion(source: string, spec: SnippetSpec): string {
	const lines = source.split('\n');
	const isMarker = (line: string) => /#(end)?region\b/.test(line);
	if (!spec.region) {
		return lines.filter((line) => !isMarker(line)).join('\n');
	}

	const start = lines.findIndex((line) => new RegExp(`#region ${spec.region}\\b`).test(line));
	const end = lines.findIndex((line) => new RegExp(`#endregion ${spec.region}\\b`).test(line));
	if (start === -1 || end <= start) {
		throw new Error(`Snippet region "${spec.region}" is missing or unclosed in ${spec.file}`);
	}
	return lines
		.slice(start + 1, end)
		.filter((line) => !isMarker(line))
		.join('\n');
}

/** Reads the snippet a fence points at, trimmed of surrounding blank lines. */
export function readSnippet(spec: SnippetSpec, root = REPO_ROOT): string {
	return selectRegion(fileSystem.readFileSync(path.resolve(root, spec.file)), spec).replace(/^\n+|\n+$/g, '');
}

function propertyName(property: EstreeNode): string | undefined {
	return property.key?.type === 'Identifier'
		? property.key.name
		: property.key?.type === 'Literal'
			? String(property.key.value)
			: undefined;
}

function stringProperty(tab: EstreeNode, name: string): string | undefined {
	const value = tab.properties?.find((property) => propertyName(property) === name)?.value as EstreeNode | undefined;
	return value?.type === 'Literal' && typeof value.value === 'string' ? value.value : undefined;
}

/** The array literal a `CodeTabs` element passes as `tabs`, or `undefined` when the prop is not one. */
function codeTabsArray(element: CodeNode): EstreeNode | undefined {
	const tabs = element.attributes?.find((attribute) => attribute.name === 'tabs')?.value;
	const expression = typeof tabs === 'object' ? tabs?.data?.estree?.body?.[0]?.expression : undefined;
	return expression?.type === 'ArrayExpression' ? expression : undefined;
}

/** Replaces the `file` and `region` of each tab object in `tabs` with a `code` string read from that file. */
function fillFileTabs(tabs: EstreeNode, root: string | undefined) {
	for (const tab of tabs.elements ?? []) {
		if (tab?.type !== 'ObjectExpression') continue;
		const file = stringProperty(tab, 'file');
		if (!file) continue;
		const code = readSnippet({ file, region: stringProperty(tab, 'region') }, root);
		tab.properties = [
			...(tab.properties ?? []).filter((property) => !['file', 'region'].includes(propertyName(property) ?? '')),
			{
				type: 'Property',
				kind: 'init',
				computed: false,
				method: false,
				shorthand: false,
				key: { type: 'Identifier', name: 'code' },
				value: { type: 'Literal', value: code },
			},
		];
	}
}

/**
 * Fills fenced code blocks that carry `file="..."` (and optionally `region="..."`) from the file they name, and the
 * `CodeTabs` tabs that carry `file` (and optionally `region`) instead of `code`.
 *
 * @remarks
 * The fence body in the page stays empty, so the code on the page is always the code CI builds. A tab reads its file
 * here because MDX strips indentation from the continuation lines of a template literal, so indented code cannot be
 * written in a `code` prop. The plugin rewrites the tab in the attribute's estree, which the MDX compiler and
 * Extraction both read, so the page, its Markdown twin and its search records show the same code. Paths are relative
 * to the repository root.
 */
export function remarkSnippetInclude(options: { root?: string } = {}) {
	return (tree: CodeNode) => {
		const visit = (node: CodeNode) => {
			if (node.type === 'code') {
				const spec = parseSnippetMeta(node.meta);
				if (spec) {
					node.value = readSnippet(spec, options.root);
				}
			}
			if (node.type === 'mdxJsxFlowElement' && node.name === 'CodeTabs') {
				const tabs = codeTabsArray(node);
				if (tabs) fillFileTabs(tabs, options.root);
			}
			node.children?.forEach(visit);
		};
		visit(tree);
	};
}
