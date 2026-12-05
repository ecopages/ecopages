import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import MagicString from 'magic-string';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { createJsxImportSourcePragma } from './jsx-import-source.utils.ts';
import type { EcoBuildOnTransformResult, EcoBuildPlugin } from '../build/contracts/build-types.ts';
import type { BuildEnvironment } from '../build/contracts/build-contracts.ts';
import { composeSourceMaps, isUsableSourceMap } from '../build/source-maps.ts';
import { createMappedSourceTransformResult } from '../build/mapped-source-transform.ts';
import { parseModuleSource } from '../cache/module-parse-cache.ts';
import { getStylesheetKinds, PLAIN_CSS_KINDS, type StylesheetKinds } from './stylesheet-kinds.ts';
import { contentHash } from '../utils/content-hash.ts';
import { escapeRegExp } from '../utils/regex-escaping.ts';
import { toSourceKey, type SourceKeys } from '../utils/source-key.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import {
	collectStaticImports,
	createDiscoveryCache,
	createUndeliverableStylesheetError,
	declaresEcoFactory,
	ECO_FACTORY_KINDS,
	forgetCanonicalDiscoveryOwner,
	isEcoFactoryCallee,
	mayCallEcoFactory,
	discoverComponentImports,
	isDeliveredStylesheetImport,
	isReachedByDiscovery,
	type DiscoveredImports,
	type DiscoveryCache,
	type DiscoveryOptions,
} from './component-import-discovery.ts';
import { loadTsconfigPathPrefixes } from './tsconfig-import-resolver.ts';
import { findIntegrationForFile } from './find-integration-for-file.ts';
import type { ComponentIdentity } from '../types/component-identity.ts';

/**
 * Options for the plugin that attributes Eco Component identities.
 *
 * @remarks
 * The plugin currently uses Build-layer transform, source-map, and parse-cache helpers; #556 tracks
 * moving the reusable plugin transforms behind the Build layer.
 */
export interface EcoComponentDirPluginOptions {
	config: EcoPagesAppConfig;
	/**
	 * The environment the build compiles for.
	 *
	 * @remarks
	 * A browser build gets no plain-module Component imports: only server-side collection reads the discovered
	 * Components, and in the browser such an import would load the Component's module for nothing, including one
	 * another Integration owns into a React island.
	 */
	environment: BuildEnvironment;
}

type AstNode = {
	type?: string;
	start?: number;
	end?: number;
	[key: string]: unknown;
};

type SourceEdit =
	| { start: number; end: number; replacement: string }
	| { start: number; end: number; prefix: string; suffix: string };

type SourceEditOptions = {
	prepend?: string;
	append?: string;
};

function applySourceEdits(
	contents: string,
	edits: SourceEdit[],
	filePath: string,
	options: SourceEditOptions = {},
): EcoBuildOnTransformResult {
	if (edits.length === 0 && !options.prepend && !options.append) {
		return { code: contents };
	}

	const editSource = (source: MagicString): void => {
		for (const edit of edits.sort((left, right) => right.start - left.start)) {
			if ('prefix' in edit) {
				source.appendLeft(edit.start, edit.prefix);
				source.appendRight(edit.end, edit.suffix);
				continue;
			}

			if (edit.start === edit.end) {
				source.appendLeft(edit.start, edit.replacement);
			} else if (edit.replacement === '') {
				source.remove(edit.start, edit.end);
			} else {
				source.overwrite(edit.start, edit.end, edit.replacement);
			}
		}

		if (options.prepend) source.prepend(options.prepend);
		if (options.append) source.append(options.append);
	};
	return createMappedSourceTransformResult(contents, filePath, editSource);
}

function isAstNode(value: unknown): value is AstNode {
	return typeof value === 'object' && value !== null;
}

function node(value: unknown): AstNode | undefined {
	return typeof value === 'object' && value !== null ? (value as AstNode) : undefined;
}

function nodes(value: unknown): AstNode[] {
	return Array.isArray(value) ? value.map(node).filter((value): value is AstNode => value !== undefined) : [];
}

function isEcoFactoryCall(node: AstNode, kind?: (typeof ECO_FACTORY_KINDS)[number]): boolean {
	return (
		node.type === 'CallExpression' &&
		isEcoFactoryCallee(node.callee, kind === undefined ? ECO_FACTORY_KINDS : [kind])
	);
}

function isIdentityBinding(node: unknown): boolean {
	if (!isAstNode(node) || node.type !== 'CallExpression' || !isAstNode(node.callee)) return false;
	return node.callee.type === 'Identifier' && node.callee.name === 'bindComponentIdentity';
}

/**
 * Visits each `eco.*()` call with the name of the declaration it belongs to.
 *
 * @remarks
 * The name is the nearest enclosing variable or function binding, or `default` inside `export default`; a call
 * bound to neither gets an empty name.
 */
function walkEcoFactoryCalls(node: unknown, binding: string, visit: (call: AstNode, binding: string) => void): void {
	if (Array.isArray(node)) {
		for (const child of node) walkEcoFactoryCalls(child, binding, visit);
		return;
	}
	if (!isAstNode(node)) return;
	if (isEcoFactoryCall(node)) visit(node, binding);
	let scope = binding;
	if (node.type === 'ExportDefaultDeclaration') scope = 'default';
	if ((node.type === 'VariableDeclarator' || node.type === 'FunctionDeclaration') && isAstNode(node.id)) {
		if (node.id.type === 'Identifier') scope = String(node.id.name);
	}
	for (const value of Object.values(node)) walkEcoFactoryCalls(value, scope, visit);
}

/**
 * Returns the function that names a file the way server modules and the ledger store it: its source key
 * (`toSourceKey`), relative to the app root inside it and by package outside it.
 *
 * @remarks
 * Both sides are real paths, so a root reached through a symlink, such as macOS `/tmp`, relativizes the
 * real module ids the bundler reports. A file not on disk, such as a virtual module, takes the real path of its
 * folder.
 */
function createSourceKeyResolver(
	projectRoot: string,
	canonicalProjectRoot?: string,
	sourceKeys?: SourceKeys,
): { toSourceKey: (file: string) => string; toCanonicalSourceKey: (file: string) => string } {
	if (sourceKeys)
		return { toSourceKey: (file) => sourceKeys.key(file), toCanonicalSourceKey: (file) => sourceKeys.key(file) };
	const toRealPath = (file: string): string => {
		if (fileSystem.exists(file)) return fileSystem.realpath(file);
		const dir = path.dirname(file);
		return fileSystem.exists(dir) ? path.join(fileSystem.realpath(dir), path.basename(file)) : path.resolve(file);
	};
	const realRoot = canonicalProjectRoot ?? toRealPath(projectRoot);
	return {
		toSourceKey: (file) => toSourceKey(realRoot, toRealPath(file)),
		toCanonicalSourceKey: (file) => toSourceKey(realRoot, file),
	};
}

/**
 * @remarks
 * `file` is the source key (`toSourceKey`) and `id` hashes it, so an emitted module names its source the same
 * wherever the app was built and keeps working after the app folder moves.
 */
function createIdentity(identitySource: string, sourceKey: string, integration: string): ComponentIdentity {
	return { id: BigInt(`0x${contentHash(identitySource, 16)}`).toString(36), file: sourceKey, integration };
}

function createIdentityLiteral({ id, file, integration, defaultPage }: ComponentIdentity): string {
	const marker = defaultPage ? ', defaultPage: true' : '';
	return `{ id: ${JSON.stringify(id)}, file: ${JSON.stringify(file)}, integration: ${JSON.stringify(integration)}${marker} }`;
}

function createNamedImportEdit(
	program: AstNode,
	sourceModule: string,
	importedName: string | readonly string[],
): SourceEdit | undefined {
	const importedNames = typeof importedName === 'string' ? [importedName] : [...importedName];
	const imports = (program.body as unknown[]).filter(
		(node): node is AstNode =>
			isAstNode(node) &&
			node.type === 'ImportDeclaration' &&
			isAstNode(node.source) &&
			node.source.value === sourceModule,
	);
	const valueImport = imports.find((node) => node.importKind !== 'type');
	if (!valueImport) {
		return { start: 0, end: 0, replacement: `import { ${importedNames.join(', ')} } from '${sourceModule}';\n` };
	}

	const specifiers = Array.isArray(valueImport.specifiers) ? valueImport.specifiers.filter(isAstNode) : [];
	const existingNames = new Set(
		specifiers.flatMap((specifier) => {
			if (specifier.type !== 'ImportSpecifier' || !isAstNode(specifier.imported)) return [];
			const name = specifier.imported.name ?? specifier.imported.value;
			return typeof name === 'string' ? [name] : [];
		}),
	);
	const missing = importedNames.filter((name) => !existingNames.has(name));
	if (missing.length === 0) return undefined;

	const namedSpecifiers = specifiers.filter((specifier) => specifier.type === 'ImportSpecifier');
	if (namedSpecifiers.length > 0) {
		const lastSpecifier = namedSpecifiers[namedSpecifiers.length - 1]!;
		if (typeof lastSpecifier.end === 'number') {
			return {
				start: lastSpecifier.end,
				end: lastSpecifier.end,
				replacement: `, ${missing.join(', ')}`,
			};
		}
	}

	if (specifiers.some((specifier) => specifier.type === 'ImportNamespaceSpecifier')) {
		return { start: 0, end: 0, replacement: `import { ${missing.join(', ')} } from '${sourceModule}';\n` };
	}

	const defaultSpecifier = specifiers.find((specifier) => specifier.type === 'ImportDefaultSpecifier');
	if (defaultSpecifier && typeof defaultSpecifier.end === 'number') {
		return {
			start: defaultSpecifier.end,
			end: defaultSpecifier.end,
			replacement: `, { ${missing.join(', ')} }`,
		};
	}

	return { start: 0, end: 0, replacement: `import { ${missing.join(', ')} } from '${sourceModule}';\n` };
}

/**
 * Imports the Eco Components plain modules import, so the declaration's component getter can name them.
 *
 * @remarks
 * The imports go at the end of the module: the plain module that imports each Component already evaluates
 * it, so the extra import does not change evaluation order. Specifiers are resolved absolute paths, so they
 * do not depend on how the bundler names the importer.
 */
function createPlainModuleComponentImports(discovered: DiscoveredImports): { locals: string[]; code: string } {
	const locals: string[] = [];
	let code = '';
	if (discovered.plainModuleComponents.length === 0) return { locals, code };
	discovered.plainModuleComponents.forEach(({ file, imported }, index) => {
		const local = `__ecoPlainModuleComponent${index}`;
		const specifier = JSON.stringify(file);
		const name = /^[A-Za-z_$][\w$]*$/.test(imported) ? imported : JSON.stringify(imported);
		code +=
			imported === 'default'
				? `\nimport ${local} from ${specifier};`
				: `\nimport { ${name} as ${local} } from ${specifier};`;
		locals.push(local);
	});
	return { locals, code: code ? `${code}\n` : '' };
}

/**
 * Serializes discovery as the third argument of `bindComponentIdentity`.
 *
 * @remarks
 * Every stylesheet and watch file is written as its source key, a package stylesheet as the key of the file its
 * import resolved to, which `packageStylesheets` lists. Core reads each by its key, so no emitted module holds a
 * path of the machine that built it, and nothing searches for a package by name.
 */
function serializeDiscoveryArgument(
	discovered: DiscoveredImports | undefined,
	toSourceKey: (file: string) => string,
	plainModuleComponents: string[] = [],
): string {
	if (
		!discovered ||
		(discovered.components.length === 0 &&
			discovered.stylesheets.length === 0 &&
			discovered.plainModuleStylesheets.length === 0 &&
			discovered.plainModuleComponents.length === 0 &&
			discovered.watchFiles.length === 0)
	) {
		return '';
	}
	const components = [...discovered.components, ...plainModuleComponents].join(', ');
	const stylesheets = discovered.stylesheets.map(toSourceKey);
	const plain =
		discovered.plainModuleStylesheets.length > 0
			? `, plainModuleStylesheets: ${JSON.stringify(discovered.plainModuleStylesheets.map(toSourceKey))}`
			: '';
	const packages =
		discovered.packageStylesheets.length > 0
			? `, packageStylesheets: ${JSON.stringify(discovered.packageStylesheets.map(toSourceKey))}`
			: '';
	const watchFiles =
		discovered.watchFiles.length > 0
			? `, watchFiles: ${JSON.stringify(discovered.watchFiles.map(toSourceKey))}`
			: '';
	return `, { components: () => [${components}], stylesheets: ${JSON.stringify(stylesheets)}${plain}${packages}${watchFiles} }`;
}

/**
 * Whether the component meta transform moves the side-effect stylesheet imports of `filePath`
 * into its own Component Dependencies, removing them from the module.
 *
 * @remarks
 * Only a module with an `eco.*()` call delivers its own imports. A plain module loses them too, but only a
 * declaration that imports it delivers them, which an HTML Page module script is not, so the HTML Page scan
 * still reports them.
 */
export function stripsSideEffectStylesheetImports(
	config: EcoPagesAppConfig,
	filePath: string,
	contents: string,
): boolean {
	if (!contents.includes('eco.') || !createComponentMetaFilter(config).test(filePath)) return false;
	if (!findIntegrationForFile(config.integrations, filePath)) return false;
	try {
		return declaresEcoFactory(parseModuleSource(filePath, contents, { sourceType: 'module' }).program);
	} catch {
		return false;
	}
}

/**
 * Options for {@link attributeComponentIdentity}.
 */
export type ComponentIdentityAttributionOptions = {
	/** The Integration that owns the module, or `undefined` for a module no Integration owns. */
	integration: string | undefined;
	projectRoot: string;
	jsxImportSource?: string;
	/** Resolves the Integration that owns any file, for the cross-Integration check of discovery. */
	integrationOf?: DiscoveryOptions['integrationOf'];
	/** Receives each side-effect stylesheet import removed from a module without `eco.*()` calls. */
	onStrippedStylesheet?: (source: string) => void;
	/**
	 * Whether a module without `eco.*()` calls loses its delivered stylesheet imports; defaults to `true`.
	 *
	 * @remarks
	 * The build plugin turns it off for a package module outside the app root that discovery has not reached.
	 */
	stripPlainModuleStylesheets?: boolean;
	/** Discovery results shared by the transforms of one build. */
	discoveryCache?: DiscoveryCache;
	/** The stylesheets the build delivers; defaults to plain `.css`. */
	stylesheets?: StylesheetKinds;
	/** The real path of `projectRoot`, when the caller already resolved it; resolved from `projectRoot` otherwise. */
	canonicalProjectRoot?: string;
	/**
	 * The app's source keys, which key each identity file and record its package, so the process that compiles the
	 * module resolves the keys it embeds. Without them the keys only name the files.
	 */
	sourceKeys?: SourceKeys;
	/**
	 * Whether the discovered Components of plain modules are imported into the declaring module so collection can
	 * read them; defaults to `true`. A browser build turns it off, since nothing there reads them.
	 */
	plainModuleComponentImports?: boolean;
};

/**
 * Removes the side-effect stylesheet imports, local or from a package, of a module without `eco.*()` calls.
 *
 * @remarks
 * Discovery hands those stylesheets to the nearest Eco declaration that imports the module, so no server or
 * browser build sees the import; the build plugin fails at the end of a build for a module no declaration
 * reached. A CSS Module import stays, since the module uses its class map. Its scoped CSS reaches the Page as a
 * Dependency of the declaration that imports the module, or that lists the stylesheet itself, so a CSS Module that
 * no declaration reaches is not an error: a browser script may import the class map of a stylesheet its component
 * lists. It throws for a CSS Module no Processor scopes.
 */
function stripPlainModuleStylesheetImports(
	program: AstNode,
	filePath: string,
	options: ComponentIdentityAttributionOptions,
): SourceEdit[] {
	const edits: SourceEdit[] = [];
	const pathPrefixes = loadTsconfigPathPrefixes(options.projectRoot);
	const kinds = options.stylesheets ?? PLAIN_CSS_KINDS;
	for (const entry of collectStaticImports(program)) {
		if (!isDeliveredStylesheetImport(entry, filePath, options.projectRoot, pathPrefixes, kinds)) continue;
		if (!entry.sideEffectOnly) continue;
		edits.push({ start: entry.start, end: entry.end, replacement: '' });
		options.onStrippedStylesheet?.(entry.source);
	}
	return edits;
}

/** The first argument of each `eco.*()` call not yet bound, with the identity literal to bind it to. */
function collectFactoryArguments(
	program: AstNode,
	sourceKey: string,
	integration: string,
): Array<{ start: number; end: number; identityLiteral: string }> {
	const factoryArguments: Array<{ start: number; end: number; identityLiteral: string }> = [];
	for (const [call, identity] of collectCallIdentities(program, sourceKey, integration)) {
		const firstArgument = Array.isArray(call.arguments) ? call.arguments[0] : undefined;
		if (!isAstNode(firstArgument) || isIdentityBinding(firstArgument)) continue;
		if (typeof firstArgument.start !== 'number' || typeof firstArgument.end !== 'number') continue;
		factoryArguments.push({
			start: firstArgument.start,
			end: firstArgument.end,
			identityLiteral: createIdentityLiteral(identity),
		});
	}
	return factoryArguments;
}

/**
 * Attributes real `eco.*()` factory calls with canonical component identity.
 *
 * @remarks
 * Each call gets its own `id`, hashed from the file, the declaration name, and how many earlier calls in the
 * file share that name. Server and browser builds of one source derive the same id, and a named declaration
 * keeps it while other code in the file changes. Calls bound to no name (an inline argument, a call inside an
 * anonymous function) are numbered in source order, so adding or removing another unnamed call before them
 * changes their id. `file` stays the module's root-relative source key for every call in the file. A module without calls only
 * loses its side-effect stylesheet imports (see {@link stripPlainModuleStylesheetImports}).
 */
export function attributeComponentIdentity(
	contents: string,
	filePath: string,
	options: ComponentIdentityAttributionOptions,
): EcoBuildOnTransformResult {
	const { integration, projectRoot, jsxImportSource } = options;
	const pragma =
		integration && jsxImportSource && !contents.includes('@jsxImportSource')
			? createJsxImportSourcePragma(jsxImportSource)
			: undefined;
	const mayDeclare = integration !== undefined && mayCallEcoFactory(contents);
	if (!mayDeclare && !contents.includes('import')) {
		return applySourceEdits(contents, [], filePath, { prepend: pragma });
	}

	let program: AstNode;
	try {
		program = parseModuleSource(filePath, contents, { sourceType: 'module' }).program as unknown as AstNode;
	} catch {
		return applySourceEdits(contents, [], filePath, { prepend: pragma });
	}

	if (!mayDeclare || !declaresEcoFactory(program)) {
		forgetCanonicalDiscoveryOwner(projectRoot, filePath);
		const edits =
			options.stripPlainModuleStylesheets === false
				? []
				: stripPlainModuleStylesheetImports(program, filePath, options);
		return applySourceEdits(contents, edits, filePath, {
			prepend: pragma,
		});
	}

	const { toCanonicalSourceKey } = createSourceKeyResolver(
		projectRoot,
		options.canonicalProjectRoot,
		options.sourceKeys,
	);
	const sourceKey = toCanonicalSourceKey(filePath);
	const factoryArguments = collectFactoryArguments(program, sourceKey, integration);

	if (factoryArguments.length === 0) {
		return applySourceEdits(contents, [], filePath, { prepend: pragma });
	}

	const discovered = discoverComponentImports(program, filePath, projectRoot, {
		integrationOf: options.integrationOf,
		ownerSource: contents,
		cache: options.discoveryCache,
		stylesheets: options.stylesheets,
	});
	const plainModuleImports =
		options.plainModuleComponentImports === false
			? { locals: [], code: '' }
			: createPlainModuleComponentImports(discovered);
	const discoveryArgument = serializeDiscoveryArgument(discovered, toCanonicalSourceKey, plainModuleImports.locals);
	const edits: SourceEdit[] = factoryArguments.map((firstArgument) => ({
		start: firstArgument.start,
		end: firstArgument.end,
		prefix: `bindComponentIdentity(${firstArgument.identityLiteral}, `,
		suffix: `${discoveryArgument})`,
	}));
	edits.push(...discovered.removals);
	const importEdit = createNamedImportEdit(program, '@ecopages/core', 'bindComponentIdentity');
	if (importEdit) edits.push(importEdit);
	return applySourceEdits(contents, edits, filePath, {
		prepend: pragma,
		append: plainModuleImports.code || undefined,
	});
}

function findMdxConfigDeclarator(program: AstNode): AstNode | undefined {
	for (const statement of nodes(program?.body)) {
		if (statement.type !== 'ExportNamedDeclaration' || !statement.declaration) {
			continue;
		}

		const decl = node(statement.declaration);
		if (decl?.type !== 'VariableDeclaration') {
			continue;
		}

		for (const declarator of nodes(decl.declarations)) {
			if (node(declarator.id)?.name === 'config') {
				return declarator;
			}
		}
	}

	return undefined;
}

function buildMdxConfigIdentityEdits(options: {
	contents: string;
	configDeclarator: AstNode | undefined;
	identityLiteral: string;
	discoveryArgument: string;
	removals: SourceEdit[];
}): SourceEdit[] {
	const edits: SourceEdit[] = [...options.removals];
	const init = options.configDeclarator ? node(options.configDeclarator.init) : undefined;

	if (!init || typeof init.start !== 'number' || typeof init.end !== 'number') {
		return edits;
	}

	edits.push({
		start: init.start,
		end: init.end,
		prefix: `bindComponentIdentity(${options.identityLiteral}, `,
		suffix: `${options.discoveryArgument})`,
	});

	return edits;
}

function buildMdxIdentityAppend(options: {
	configDeclarator: AstNode | undefined;
	identityLiteral: string;
	discoveryArgument: string;
}): string {
	let appended = '';
	if (!options.configDeclarator) {
		appended += `\nexport const config = bindComponentIdentity(${options.identityLiteral}, {}${options.discoveryArgument});\n`;
	}
	appended += `attachDiscoveredDependencies(config);\nif (typeof MDXContent === 'function') MDXContent.config = config;\n`;
	return appended;
}

/** The expression under TypeScript `as`, `satisfies` and non-null wrappers, and parentheses. */
function unwrapExpression(value: unknown): AstNode | undefined {
	let current = node(value);
	while (
		current &&
		(current.type === 'TSAsExpression' ||
			current.type === 'TSSatisfiesExpression' ||
			current.type === 'TSNonNullExpression' ||
			current.type === 'ParenthesizedExpression')
	) {
		current = node(current.expression);
	}
	return current;
}

/**
 * Reads, without transforming the module, the identity of each export whose value is an `eco.*()` call.
 *
 * @remarks
 * The identities are the ones {@link attributeComponentIdentity} binds when it builds the same source, so a
 * browser graph can name a Component another Integration owns without importing its module. An export counts only
 * when its value is the call itself: `export const X = eco.component(...)`, `export default eco.component(...)`, or
 * a top-level `const` holding the call that an `export { local as name }` or `export default local` names. A value
 * a function returns, or any other expression, has no entry, and so does a module that does not parse. A call whose
 * options are not an object literal, or set `integration` or spread another object, has no entry either, since its
 * Component may belong to another Integration than the file.
 * `filePath` is compared as given, so pass the real path the bundler reports.
 */
export function readExportedComponentIdentities(
	contents: string,
	filePath: string,
	options: { integration: string; projectRoot: string },
): Map<string, ComponentIdentity> {
	if (!mayCallEcoFactory(contents)) return new Map();
	let program: AstNode;
	try {
		program = parseModuleSource(filePath, contents, { sourceType: 'module' }).program as unknown as AstNode;
	} catch {
		return new Map();
	}
	const sourceKey = createSourceKeyResolver(options.projectRoot).toCanonicalSourceKey(filePath);
	const callIdentities = collectCallIdentities(program, sourceKey, options.integration);
	if (callIdentities.size === 0) return new Map();
	const identityOf = (value: unknown) => {
		const expression = unwrapExpression(value);
		return expression && ownedByFile(expression) ? callIdentities.get(expression) : undefined;
	};
	return collectExportValues(nodes(program.body), identityOf);
}

/**
 * Whether the default export of `contents` is a literal `eco.page(...)` call, directly or through a top-level
 * `const`: what makes a module a view.
 *
 * @remarks
 * The same literal call the identity transform finds, so a module is a view exactly when the build attributes a Page
 * to it. A default it re-exports from another module is not one, as a route file must hold its Page's call, and
 * neither is a module that does not parse.
 */
export function exportsEcoPageAsDefault(contents: string, filePath: string): boolean {
	if (!mayCallEcoFactory(contents)) return false;
	let program: AstNode;
	try {
		const parsed = parseModuleSource(filePath, contents, { sourceType: 'module' });
		if (parsed.errors.length > 0) return false;
		program = parsed.program as unknown as AstNode;
	} catch {
		return false;
	}
	return findDefaultPageCall(program) !== undefined;
}

/**
 * The literal `eco.page(...)` call `program` default-exports, directly or through a top-level `const`.
 *
 * @remarks
 * The one reading of a module's Page: {@link exportsEcoPageAsDefault} classifies a view by it, and
 * {@link collectCallIdentities} marks that call's identity `defaultPage`, which the route and View Reference checks
 * read, so a file is a view exactly when its Page passes them.
 */
function findDefaultPageCall(program: AstNode): AstNode | undefined {
	const pageCallOf = (value: unknown) => {
		const expression = unwrapExpression(value);
		return expression && isEcoFactoryCall(expression, 'page') ? expression : undefined;
	};
	return collectExportValues(nodes(program.body), pageCallOf).get('default');
}

/**
 * The identity each `eco.*()` call gets, in source order.
 *
 * @remarks
 * The one place calls are numbered: {@link attributeComponentIdentity} binds these identities and
 * {@link readExportedComponentIdentities} reads them, so the two cannot disagree.
 */
function collectCallIdentities(
	program: AstNode,
	sourceKey: string,
	integration: string,
): Map<AstNode, ComponentIdentity> {
	const identities = new Map<AstNode, ComponentIdentity>();
	const bindingOccurrences = new Map<string, number>();
	walkEcoFactoryCalls(program, '', (call, binding) => {
		const occurrence = bindingOccurrences.get(binding) ?? 0;
		bindingOccurrences.set(binding, occurrence + 1);
		identities.set(call, createIdentity(`${sourceKey}:${binding}:${occurrence}`, sourceKey, integration));
	});
	const defaultPageCall = findDefaultPageCall(program);
	const defaultPageIdentity = defaultPageCall && identities.get(defaultPageCall);
	if (defaultPageIdentity) defaultPageIdentity.defaultPage = true;
	return identities;
}

/**
 * Whether an `eco.*()` call's Component belongs to the Integration that owns its file: its options are an object
 * literal with neither an `integration` property nor a spread that could carry one.
 */
function ownedByFile(call: AstNode): boolean {
	const options = Array.isArray(call.arguments) ? node(call.arguments[0]) : undefined;
	if (options?.type !== 'ObjectExpression') return false;
	return !nodes(options.properties).some((property) => {
		if ((property.type !== 'Property' && property.type !== 'ObjectProperty') || property.computed) return true;
		const key = node(property.key);
		return key !== undefined && (key.name ?? key.value) === 'integration';
	});
}

/** What `valueOf` gives each top-level `const`, exported or not, whose initializer it answers for. */
function collectConstValues<T>(statements: AstNode[], valueOf: (value: unknown) => T | undefined): Map<string, T> {
	const identities = new Map<string, T>();
	for (const statement of statements) {
		const declaration = statement.type === 'ExportNamedDeclaration' ? node(statement.declaration) : statement;
		if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue;
		for (const declarator of nodes(declaration.declarations)) {
			const id = node(declarator.id);
			const identity = valueOf(declarator.init);
			if (id?.type === 'Identifier' && identity) identities.set(String(id.name), identity);
		}
	}
	return identities;
}

function exportedName(value: unknown): string | undefined {
	const exported = node(value);
	if (!exported) return undefined;
	return exported.type === 'Identifier' ? String(exported.name) : String(exported.value);
}

/** The names a local `export` statement gives a top-level `const`, with the const's name. */
function localExportNames(statement: AstNode): Array<[exported: string, local: string]> {
	const names: Array<[string, string]> = [];
	const declaration = node(statement.declaration);
	if (declaration?.type === 'VariableDeclaration') {
		for (const declarator of nodes(declaration.declarations)) {
			const id = node(declarator.id);
			if (id?.type === 'Identifier') names.push([String(id.name), String(id.name)]);
		}
	}
	for (const specifier of nodes(statement.specifiers)) {
		const local = node(specifier.local);
		const exported = exportedName(specifier.exported);
		if (specifier.exportKind !== 'type' && local?.type === 'Identifier' && exported) {
			names.push([exported, String(local.name)]);
		}
	}
	return names;
}

/**
 * What `valueOf` gives each local export, from its value directly or through a top-level `const`.
 *
 * @remarks
 * An export from another module (`export { default } from './x'`) has no entry: the module that holds the call is
 * the one it belongs to.
 */
function collectExportValues<T>(statements: AstNode[], valueOf: (value: unknown) => T | undefined): Map<string, T> {
	const constIdentities = collectConstValues(statements, valueOf);
	const identities = new Map<string, T>();
	for (const statement of statements) {
		if (statement.type === 'ExportDefaultDeclaration') {
			const declaration = node(statement.declaration);
			const local =
				declaration?.type === 'Identifier' ? constIdentities.get(String(declaration.name)) : undefined;
			const identity = valueOf(declaration) ?? local;
			if (identity) identities.set('default', identity);
			continue;
		}
		if (statement.type !== 'ExportNamedDeclaration' || statement.source || statement.exportKind === 'type')
			continue;
		for (const [exported, local] of localExportNames(statement)) {
			const identity = constIdentities.get(local);
			if (identity) identities.set(exported, identity);
		}
	}
	return identities;
}

/**
 * Attributes a compiled MDX module with canonical component identity and discovered dependencies.
 *
 * @remarks
 * Pass the MDX compiler's map as `previousMap` so the returned map traces back to the `.mdx` file; without
 * it the map is relative to the compiled module.
 *
 * `stylesheets` are the kinds of the app's stylesheet Processor, passed by the Integration that creates the MDX
 * loader; without them only `.css` imports are discovered.
 */
export function attributeMdxComponentIdentity(
	contents: string,
	filePath: string,
	integration: string,
	projectRoot: string,
	previousMap?: unknown,
	stylesheets?: StylesheetKinds,
): EcoBuildOnTransformResult {
	if (!projectRoot) {
		throw new Error(`[ecopages] Cannot process MDX dependencies for "${filePath}": projectRoot is required.`);
	}

	let program: AstNode;
	try {
		program = parseModuleSource(filePath, contents, { lang: 'jsx', sourceType: 'module' })
			.program as unknown as AstNode;
	} catch {
		return { code: contents, map: previousMap };
	}

	const configDeclarator = findMdxConfigDeclarator(program);

	if (configDeclarator && isIdentityBinding(configDeclarator.init)) {
		return { code: contents, map: previousMap };
	}

	const discovered = discoverComponentImports(program, filePath, projectRoot, { stylesheets });
	const { toSourceKey } = createSourceKeyResolver(projectRoot);
	const sourceKey = toSourceKey(filePath);
	const identityLiteral = createIdentityLiteral(createIdentity(sourceKey, sourceKey, integration));
	const plainModuleImports = createPlainModuleComponentImports(discovered);
	const discoveryArgument = serializeDiscoveryArgument(discovered, toSourceKey, plainModuleImports.locals);

	const edits = buildMdxConfigIdentityEdits({
		contents,
		configDeclarator,
		identityLiteral,
		discoveryArgument,
		removals: discovered.removals,
	});
	const appended = buildMdxIdentityAppend({ configDeclarator, identityLiteral, discoveryArgument });

	const importEdit = createNamedImportEdit(program, '@ecopages/core', [
		'bindComponentIdentity',
		'attachDiscoveredDependencies',
	]);
	if (importEdit) edits.push(importEdit);

	const transformed = applySourceEdits(contents, edits, filePath, {
		append: `\n${appended}${plainModuleImports.code}`,
	});
	return {
		...transformed,
		map:
			isUsableSourceMap(previousMap) && isUsableSourceMap(transformed.map)
				? composeSourceMaps(transformed.map, previousMap)
				: transformed.map,
	};
}

/**
 * Matches the ids of modules with a script extension that an Integration owns, before an optional query.
 *
 * @remarks
 * With no such extension it matches no id, rather than an empty alternation matching all of them.
 */
function createComponentMetaFilter(config: EcoPagesAppConfig): RegExp {
	const extensions = config.integrations
		.flatMap((integration) => integration.extensions)
		.filter((extension) => ['.ts', '.tsx', '.js', '.jsx'].some((suffix) => extension.endsWith(suffix)));
	if (extensions.length === 0) {
		return /(?!)/;
	}
	return new RegExp(`(${extensions.map(escapeRegExp).join('|')})(\\?.*)?$`);
}

/**
 * Builds the test for whether a module's text can name a stylesheet of `kinds`.
 *
 * @remarks
 * A module no Integration owns is only ever stripped of stylesheet imports, so one whose text names no
 * stylesheet extension needs neither a parse nor the path checks that decide whether it is stripped. The
 * test is a superset of `kinds.isStylesheet`, which compares lowercased names, so it never skips an import
 * that would be stripped.
 */
function createStylesheetMentionTest(kinds: StylesheetKinds): (code: string) => boolean {
	const pattern = new RegExp(kinds.extensions.map(escapeRegExp).join('|'), 'i');
	return (code) => pattern.test(code);
}

/**
 * Creates the build plugin that attributes component identity in every Integration's script files and
 * removes the stylesheet imports discovery delivers from every local script module.
 *
 * @remarks
 * Core adds it to every build request after the app's plugins and before its `import.meta` transform, so no
 * contributed plugin sees the attribution of another. A module no Integration owns can still be a plain
 * module discovery walks, so the filter takes every script, and leaves such a module alone only under
 * `node_modules`. An Integration-owned module is attributed wherever it lives, an installed package's included, as
 * a View Reference names a view of an installed package like one of the app. A module outside the app
 * root, such as a linked workspace package, is a package: its stylesheet imports are only removed once
 * discovery has reached it, and it never fails the reach check. A build can transform a
 * plain module before the declaration that imports it, so the check that a declaration reached each
 * module that lost a stylesheet import runs once the whole build is transformed.
 *
 * A transform id is the bundler's resolved module path, so symbolic links are already resolved and the app-root
 * check compares it as it is.
 */
export function createEcoComponentMetaPlugin(options: EcoComponentDirPluginOptions): EcoBuildPlugin {
	const { integrations, rootDir } = options.config;
	const { sourceKeys } = requireAppRuntime(options.config);
	const integrationOf = (file: string) => findIntegrationForFile(integrations, file);
	const stylesheets = getStylesheetKinds(options.config);
	const mentionsStylesheet = createStylesheetMentionTest(stylesheets);
	return {
		name: 'eco-component-identity-attribution',
		setup(build) {
			const strippedStylesheets = new Map<string, string>();
			const discoveryCache = createDiscoveryCache();
			const canonicalRoot = fileSystem.exists(rootDir) ? fileSystem.realpath(rootDir) : path.resolve(rootDir);
			const appRoot = `${canonicalRoot}/`;
			build.transform({ filter: /\.[cm]?[jt]sx?(\?.*)?$/ }, (code, rawId) => {
				const id = rawId.replace(/[?#].*$/, '');
				const integration = findIntegrationForFile(integrations, id);
				if (!integration && (id.includes('/node_modules/') || !mentionsStylesheet(code))) return { code };
				const insideApp = id.startsWith(appRoot);
				const stripPlainModuleStylesheets = insideApp || isReachedByDiscovery(rootDir, id);
				if (!integration && !stripPlainModuleStylesheets) {
					return { code };
				}
				return attributeComponentIdentity(code, id, {
					integration: integration?.name,
					projectRoot: rootDir,
					canonicalProjectRoot: canonicalRoot,
					sourceKeys,
					plainModuleComponentImports: options.environment !== 'browser',
					jsxImportSource: integration?.jsxImportSource,
					integrationOf,
					stripPlainModuleStylesheets,
					discoveryCache,
					stylesheets,
					onStrippedStylesheet: (source) => {
						if (insideApp && !strippedStylesheets.has(id)) strippedStylesheets.set(id, source);
					},
				});
			});
			build.onEnd(() => {
				for (const [file, source] of strippedStylesheets) {
					if (!isReachedByDiscovery(rootDir, file))
						throw createUndeliverableStylesheetError(rootDir, file, source);
				}
			});
		},
	};
}

export default createEcoComponentMetaPlugin;
