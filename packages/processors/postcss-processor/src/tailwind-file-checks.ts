import {
	assertTailwindModuleAllowed,
	resolveTailwindModule,
	resolveTailwindStylesheet,
} from '@ecopages/core/internal/build';
import { tokenizeCss } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type postcss from 'postcss';

/** An at-rule that makes Tailwind v4 read a file, and the file it names as written. */
type FileStatement = { name: string; specifier: string };

const FILE_AT_RULE = /@(?:import|reference|plugin|config)\b/u;
const STYLESHEET_AT_RULES = new Set(['import', 'reference']);
const MODULE_AT_RULES = new Set(['plugin', 'config']);

/**
 * The {@link FileStatement}s of `css`. An `@import url()` is not one, since Tailwind leaves it to the browser. Throws
 * for a `@plugin` or `@config` whose value is not one quoted string.
 *
 * @remarks
 * Tailwind cuts the first and the last character off the value of a `@plugin` or `@config`, whatever they are, so
 * `@config (./file.json)` loads a file too.
 */
function listFileStatements(css: string): FileStatement[] {
	if (!FILE_AT_RULE.test(css)) return [];
	const tokens = tokenizeCss(css).filter(({ type }) => type !== 'space' && type !== 'comment');
	const textOf = (index: number) => css.slice(tokens[index]?.start, tokens[index]?.end ?? 0);
	return tokens.flatMap((_token, index) => {
		if (textOf(index) !== '@') return [];
		const name = textOf(index + 1);
		const isModule = MODULE_AT_RULES.has(name);
		if (!isModule && !STYLESHEET_AT_RULES.has(name)) return [];
		const value = textOf(index + 2);
		const quoted = /^(["'])(?<specifier>.*)\1$/su.exec(value);
		if (isModule && !(quoted && ['', ';', '{', '}'].includes(textOf(index + 3)))) {
			throw new Error(`The value of @${name} must be one quoted path, such as @${name} "./file.js".`);
		}
		return quoted ? [{ name, specifier: quoted.groups!.specifier! }] : [];
	});
}

/**
 * Throws when `statement`, resolved from `folder`, or a stylesheet it reaches makes Tailwind v4 read a file that is
 * not a stylesheet, or load a denied one.
 */
function checkStatement(statement: FileStatement, folder: string, appRoot: string, checked: Set<string>): void {
	const { name, specifier } = statement;
	if (MODULE_AT_RULES.has(name)) {
		resolveTailwindModule(specifier, folder, appRoot);
		return;
	}
	if (/^(?:data:|https?:\/\/)/u.test(specifier)) return;
	const file = resolveTailwindStylesheet(specifier, folder);
	if (checked.has(file)) return;
	checked.add(file);
	for (const nested of listFileStatements(fileSystem.readFileSync(file))) {
		checkStatement(nested, path.dirname(file), appRoot, checked);
	}
}

/**
 * Fails a stylesheet that would make Tailwind v4 read a file it must not, before Tailwind runs.
 *
 * @remarks
 * `@tailwindcss/postcss` takes no resolver, and reads each `@reference` and each `@import` `postcss-import` left,
 * with all they reach, from the disk. Tailwind resolves from the folder of the entry, except the relative path of a
 * `@plugin` or `@config`, which it resolves from the file that wrote it.
 */
export function checkTailwindV4Files(appRoot: string): postcss.Plugin {
	return {
		postcssPlugin: 'ecopages-check-tailwind-files',
		Once(root, { result }) {
			const entryFolder = result.opts.from ? path.dirname(path.resolve(result.opts.from)) : path.cwd();
			const checked = new Set<string>();
			root.walkAtRules(/^(?:import|reference|plugin|config)$/u, (node) => {
				const source = node.source?.input.file;
				try {
					const [statement] = listFileStatements(`@${node.name} ${node.params}`);
					if (!statement) return;
					const isRelativeModule = MODULE_AT_RULES.has(node.name) && /^\.\.?\//u.test(statement.specifier);
					const folder = isRelativeModule && source ? path.dirname(path.fromNative(source)) : entryFolder;
					checkStatement(statement, folder, appRoot, checked);
				} catch (error) {
					throw node.error(error instanceof Error ? error.message : String(error));
				}
			});
		},
	};
}

/** Fails a stylesheet whose `@config` names a denied file, before Tailwind v3 loads it. */
export function checkTailwindV3Config(appRoot: string): postcss.Plugin {
	return {
		postcssPlugin: 'ecopages-check-tailwind-config',
		Once(root, { result }) {
			root.walkAtRules('config', (node) => {
				const source = node.source?.input.file ?? result.opts.from;
				const specifier = /(['"])(.*?)\1/u.exec(node.params)?.[2];
				if (!source || !specifier) return;
				const folder = path.dirname(path.fromNative(source));
				const file = path.resolve(folder, specifier);
				if (!fileSystem.exists(file)) return;
				try {
					assertTailwindModuleAllowed(specifier, folder, file, appRoot);
				} catch (error) {
					throw node.error(error instanceof Error ? error.message : String(error));
				}
			});
		},
	};
}
