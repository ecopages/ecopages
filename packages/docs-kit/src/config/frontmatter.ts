import type { StandardSchema, StandardSchemaIssue, StandardSchemaResult } from '@ecopages/core';
import { DEFAULT_DOCS_BADGES } from './options.ts';

/** The frontmatter every docs page has: the fields the kit reads. */
export type DocsFrontmatter = {
	title: string;
	description?: string;
	/** The page's place in its section, lowest first; pages without one sort as `0`, then by title. */
	order?: number;
	/** `false` leaves the page out of `llms.txt` and gives it no Markdown twin. */
	llms?: boolean;
	/** `false` leaves the page out of the search index, whatever `llms` says. */
	search?: boolean;
	/** The key of a badge the site defines in `badges`, such as `experimental`. */
	badge?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads `order` as a number, from a number or a numeric string, as YAML may give either. */
function toOrder(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
	return undefined;
}

type FieldRule = { required?: boolean; message: string; parse: (value: unknown) => unknown };

/** How each field of {@link DocsFrontmatter} is read, `undefined` when the value is invalid. */
function fieldRules(badges: readonly string[]): Record<keyof DocsFrontmatter, FieldRule> {
	return {
		title: {
			required: true,
			message: 'must be a non-empty string.',
			parse: (value) => (typeof value === 'string' && value !== '' ? value : undefined),
		},
		description: {
			message: 'must be a string.',
			parse: (value) => (typeof value === 'string' ? value : undefined),
		},
		order: { message: 'must be a number.', parse: toOrder },
		llms: { message: 'must be a boolean.', parse: (value) => (typeof value === 'boolean' ? value : undefined) },
		search: { message: 'must be a boolean.', parse: (value) => (typeof value === 'boolean' ? value : undefined) },
		badge: {
			message:
				badges.length > 0
					? `must name a badge the site defines: ${badges.join(', ')}.`
					: 'names a badge, but the site defines none.',
			parse: (value) => (typeof value === 'string' && badges.includes(value) ? value : undefined),
		},
	};
}

function validateDocsFrontmatter(
	input: unknown,
	rules: Record<keyof DocsFrontmatter, FieldRule>,
): StandardSchemaResult<DocsFrontmatter> {
	if (!isRecord(input)) return { issues: [{ message: 'Frontmatter must be an object.' }] };
	const issues: StandardSchemaIssue[] = [];
	const value: Record<string, unknown> = {};
	for (const [key, rule] of Object.entries(rules)) {
		if (input[key] === undefined && !rule.required) continue;
		const parsed = rule.parse(input[key]);
		if (parsed === undefined) issues.push({ message: `${key} ${rule.message}`, path: [key] });
		else value[key] = parsed;
	}
	return issues.length > 0 ? { issues } : { value: value as DocsFrontmatter };
}

/**
 * The Standard Schema of {@link DocsFrontmatter} for a site whose badges have the keys `badges`, the docs collection's
 * schema when the site gives none.
 */
export function createDocsFrontmatterSchema(badges: readonly string[]): StandardSchema<unknown, DocsFrontmatter> {
	const rules = fieldRules(badges);
	return {
		'~standard': {
			version: 1,
			vendor: '@ecopages/docs-kit',
			validate: (input) => validateDocsFrontmatter(input, rules),
		},
	};
}

/** The Standard Schema of {@link DocsFrontmatter} with the kit's badges, {@link DEFAULT_DOCS_BADGES}. */
export const docsFrontmatterSchema: StandardSchema<unknown, DocsFrontmatter> = createDocsFrontmatterSchema(
	Object.keys(DEFAULT_DOCS_BADGES),
);

/**
 * The schema of a collection whose site adds fields: the kit's, then the site's on the same frontmatter, with the
 * kit's fields winning, so a site schema cannot redefine a base field. Issues from both are reported together.
 *
 * @param badges - The keys a page's `badge` may name; the kit's badges by default.
 */
export function withDocsFrontmatter<TExtra extends Record<string, unknown>>(
	schema: StandardSchema<unknown, TExtra>,
	badges: readonly string[] = Object.keys(DEFAULT_DOCS_BADGES),
): StandardSchema<unknown, DocsFrontmatter & TExtra> {
	const rules = fieldRules(badges);
	return {
		'~standard': {
			version: 1,
			vendor: '@ecopages/docs-kit',
			validate: async (input) => {
				const base = validateDocsFrontmatter(input, rules);
				const extra = await schema['~standard'].validate(input);
				if (base.issues || extra.issues) return { issues: [...(base.issues ?? []), ...(extra.issues ?? [])] };
				return { value: { ...extra.value, ...base.value } };
			},
		},
	};
}
