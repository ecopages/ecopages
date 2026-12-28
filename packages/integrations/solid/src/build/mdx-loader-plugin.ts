import type { RequestPipelineMetricsState } from '@ecopages/core/build';
import type { StylesheetKinds } from '@ecopages/core/integration';
import { createMdxLoaderPlugin as createMdxLoaderPluginCore, type MdxLoaderPlugin } from '@ecopages/mdx/core/loader';
import {
	mergePluginLists,
	resolveMdxCompilerOptions as resolveMdxCompilerOptionsCore,
	type MdxCompilerOptionsInput,
} from '@ecopages/mdx/core/utils';
import type { CompileOptions } from '@mdx-js/mdx';
import { MDX_RUNTIME_PACKAGE, SOLID_PLUGIN_NAME } from '../solid.constants.ts';

/**
 * MDX configuration for the Solid Integration.
 *
 * Mirrors `reactPlugin({ mdx })` and `ecopagesJsxPlugin({ mdx })`: plugin lists live at this level, while
 * `extensions` defaults to `['.mdx']`.
 */
export type SolidMdxOptions = MdxCompilerOptionsInput;

type EstreeNode = {
	type: string;
	[key: string]: unknown;
};

type EstreeProgram = EstreeNode & {
	type: 'Program';
	body: EstreeNode[];
};

const COMPONENTS_HELPER = '_$ecoMdxComponents';

function createRuntimeImport(): EstreeNode {
	return {
		type: 'ImportDeclaration',
		specifiers: [
			{
				type: 'ImportSpecifier',
				imported: { type: 'Identifier', name: 'resolveMdxComponents' },
				local: { type: 'Identifier', name: COMPONENTS_HELPER },
			},
		],
		source: { type: 'Literal', value: MDX_RUNTIME_PACKAGE },
	};
}

function callHelper(argument: EstreeNode): EstreeNode {
	return {
		type: 'CallExpression',
		callee: { type: 'Identifier', name: COMPONENTS_HELPER },
		arguments: [argument],
		optional: false,
	};
}

function isWrapperDestructuring(pattern: EstreeNode): boolean {
	if (pattern.type !== 'ObjectPattern' || !Array.isArray(pattern.properties)) return false;
	return pattern.properties.some(
		(property) =>
			property.type === 'Property' &&
			(property.key as EstreeNode | undefined)?.name === 'wrapper' &&
			(property.value as EstreeNode | undefined)?.name === 'MDXLayout',
	);
}

function isDirectComponentDestructuring(id: EstreeNode | undefined, init: EstreeNode): boolean {
	if (id?.type !== 'ObjectPattern') return false;
	return !(init.type === 'Identifier' && init.name === '_components');
}

function wrapComponentsInFunction(fn: EstreeNode, target: 'mdx-map' | 'mdx-wrapper'): boolean {
	const body = fn.body as EstreeNode | undefined;
	if (body?.type !== 'BlockStatement' || !Array.isArray(body.body)) return false;
	let wrapped = false;
	for (const statement of body.body as EstreeNode[]) {
		if (statement.type !== 'VariableDeclaration' || !Array.isArray(statement.declarations)) continue;
		for (const declarator of statement.declarations as EstreeNode[]) {
			if (!declarator.init) continue;
			const id = declarator.id as EstreeNode | undefined;
			const init = declarator.init as EstreeNode;
			const matches =
				target === 'mdx-map'
					? (id?.type === 'Identifier' && id.name === '_components') ||
						isDirectComponentDestructuring(id, init)
					: id !== undefined && isWrapperDestructuring(id);
			if (!matches) continue;
			declarator.init = callHelper(init);
			wrapped = true;
		}
	}
	return wrapped;
}

/**
 * Recma plugin that adapts MDX's `_components` map and `MDXLayout` wrapper for Solid 2.
 *
 * @remarks
 * `@mdx-js/mdx` emits `<_components.h1>` where `_components.h1` defaults to the string `"h1"`. Solid's compiler
 * treats every member-expression JSX tag as a component call (`_components.h1(props)`), which throws on strings.
 * Importing `resolveMdxComponents` from `@ecopages/solid/mdx-runtime` turns string entries into Solid 2 static
 * `dynamic()` components while passing function components through untouched.
 */
export function recmaSolidMdxComponents() {
	return (tree: EstreeProgram): void => {
		let wrapped = false;
		for (const statement of tree.body) {
			if (
				statement.type === 'FunctionDeclaration' &&
				(statement.id as EstreeNode | undefined)?.name === '_createMdxContent'
			) {
				if (wrapComponentsInFunction(statement, 'mdx-map')) wrapped = true;
				continue;
			}
			if (statement.type === 'ExportDefaultDeclaration') {
				const declaration = statement.declaration as EstreeNode | undefined;
				if (
					declaration?.type === 'FunctionDeclaration' &&
					(declaration.id as EstreeNode | undefined)?.name === 'MDXContent'
				) {
					if (wrapComponentsInFunction(declaration, 'mdx-wrapper')) wrapped = true;
				}
			}
		}
		if (wrapped) {
			tree.body.unshift(createRuntimeImport());
		}
	};
}

/**
 * Resolves user MDX options into `@mdx-js/mdx` compile options for Solid 2.
 *
 * @remarks
 * `jsx: true` keeps JSX intact so `@solidjs/compiler` compiles it for server SSR and browser DOM hydration.
 * `elementAttributeNameCase: 'html'` and `stylePropertyNameCase: 'css'` match what Solid's `ssrElement`, `ssrStyle`
 * and DOM `spread` expect (`class`, `tabindex`, `stroke-width`, `background-color`).
 */
export function resolveSolidMdxCompilerOptions(mdxOptions: SolidMdxOptions): CompileOptions {
	const resolved = resolveMdxCompilerOptionsCore(mdxOptions, {
		jsxImportSource: '@solidjs/web',
		defaults: {
			format: 'detect',
			outputFormat: 'program',
			jsx: true,
			elementAttributeNameCase: 'html',
			stylePropertyNameCase: 'css',
		},
	});
	return {
		...resolved,
		jsx: true,
		recmaPlugins: mergePluginLists(resolved.recmaPlugins, [recmaSolidMdxComponents]),
	};
}

export interface CreateSolidMdxLoaderPluginOptions {
	compilerOptions: CompileOptions;
	extensions: string[];
	projectRoot: string;
	requestPipelineMetrics: RequestPipelineMetricsState;
	stylesheets?: StylesheetKinds;
	basePath?: string;
}

export function createSolidMdxLoaderPlugin(options: CreateSolidMdxLoaderPluginOptions): MdxLoaderPlugin {
	return createMdxLoaderPluginCore({
		name: 'solid-mdx-loader',
		integrationName: SOLID_PLUGIN_NAME,
		compilerOptions: options.compilerOptions,
		extensions: options.extensions,
		defaultMdExtensions: [],
		loader: 'jsx',
		projectRoot: options.projectRoot,
		requestPipelineMetrics: options.requestPipelineMetrics,
		stylesheets: options.stylesheets,
		basePath: options.basePath,
	});
}
