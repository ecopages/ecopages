import {
	assertTailwindModuleAllowed,
	resolveTailwindModule,
	resolveTailwindStylesheet,
	tokenizeCss,
} from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type postcss from 'postcss';

/** An at-rule that makes Tailwind v4 read a file, and the file it names as written. */
type FileStatement = { name: string; specifier: string };

const FILE_AT_RULE = /@(?:import|reference|plugin|config)\b/u;

/** The {@link FileStatement}s of `css`. An `@import url()` is not one, since Tailwind leaves it to the browser. */
function listFileStatements(css: string): FileStatement[] {
	if (!FILE_AT_RULE.test(css)) return [];
	const tokens = tokenizeCss(css).filter(({ type }) => type !== 'space' && type !== 'comment');
	return tokens.flatMap((token, index) => {
		const name = tokens[index + 1];
		const value = tokens[index + 2];
		if (css[token.start] !== '@' || name?.type !== 'word' || value?.type !== 'string') return [];
		const statement = css.slice(token.start, name.end);
		if (!FILE_AT_RULE.test(statement)) return [];
		return [{ name: statement.slice(1), specifier: css.slice(value.start + 1, value.end - 1) }];
	});
}

/**
 * Throws when `statement`, resolved from `folder`, or a stylesheet it reaches makes Tailwind v4 read a file that is
 * not a stylesheet, or load a denied one.
 */
function checkStatement(statement: FileStatement, folder: string, appRoot: string, checked: Set<string>): void {
	const { name, specifier } = statement;
	if (name === 'plugin' || name === 'config') {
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
				const [statement] = listFileStatements(`@${node.name} ${node.params}`);
				if (!statement) return;
				const source = node.source?.input.file;
				const isRelativeModule =
					/^(?:plugin|config)$/u.test(node.name) && /^\.\.?\//u.test(statement.specifier);
				const folder = isRelativeModule && source ? path.dirname(path.fromNative(source)) : entryFolder;
				try {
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
