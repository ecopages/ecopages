import { path } from '@ecopages/file-system/path';
import type { ComponentIdentity } from '../eco/component-identity.ts';
import { registerDiscoveredDependencies } from '../eco/discovered-dependencies.ts';
import { appLogger } from '../global/app-logger.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoComponent, EcoPageFile, GetMetadata } from '../types/contracts.ts';
import { toRootRelativePath } from '../utils/root-relative-path.ts';
import { isDevelopmentRuntime } from '../utils/runtime.ts';
import { compileHtmlShell, getHtmlTemplateWatchFiles, type HtmlTemplate } from './html-page-template.ts';

export const HTML_PAGES_INTEGRATION_NAME = 'html-pages';

const HTML_TEMPLATE = Symbol('ecopages.html-pages.template');

type HtmlTemplateComponent = EcoComponent & { [HTML_TEMPLATE]?: HtmlTemplate; metadata?: GetMetadata };

const BUILT_IN_SHELL_SOURCE = `<!DOCTYPE html>
<html lang="en">
	<head>
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1">
	</head>
	<body>
		<!-- eco:children -->
	</body>
</html>`;

let builtInShell: EcoComponent | undefined;

/**
 * Logs a development warning found while rendering `file`, once per `key` and file revision.
 *
 * @remarks
 * Some warnings depend on rendering, such as processed `<style>` output or a preload that names
 * a file of the shell, so they cannot be logged when the file compiles. `message` runs only when
 * the warning is logged, so a costly message is built at most once per revision.
 */
export function warnHtmlTemplateRender(
	appConfig: EcoPagesAppConfig,
	file: string,
	key: string,
	message: () => string,
): void {
	if (!isDevelopmentRuntime()) return;
	const warningState = requireAppRuntime(appConfig).htmlPageWarnings;
	const revision = warningState.warnedSourceHashes.get(file);
	let warned = warningState.renderWarnings.get(file);
	if (!warned || warned.revision !== revision) {
		warned = { revision, keys: new Set() };
		warningState.renderWarnings.set(file, warned);
	}
	if (warned.keys.has(key)) return;
	warned.keys.add(key);
	appLogger.warn(message());
}

/**
 * Returns the compiled template behind an HTML Page or Html shell component.
 */
export function getCompiledHtmlTemplate(component: unknown): HtmlTemplate | undefined {
	return (component as HtmlTemplateComponent | undefined)?.[HTML_TEMPLATE];
}

export type SerializedHtmlPageModule = {
	template: HtmlTemplate;
	identity?: ComponentIdentity;
};

function createTemplateComponent(template: HtmlTemplate, identity?: ComponentIdentity): HtmlTemplateComponent {
	const render = () => {
		throw new Error(
			`[ecopages] ${template.file} renders only through the ${HTML_PAGES_INTEGRATION_NAME} Integration.`,
		);
	};
	return Object.assign(render, {
		config: { integration: HTML_PAGES_INTEGRATION_NAME, ...(identity ? { identity } : {}) },
		[HTML_TEMPLATE]: template,
	});
}

/**
 * Wraps a compiled template as the module of its HTML Page or Html shell.
 *
 * @remarks
 * With an identity, it records the template's local assets as watch files, so editing one invalidates the cached
 * HTML of every route the template renders into.
 */
export function assembleHtmlPageFile(template: HtmlTemplate, identity?: ComponentIdentity): EcoPageFile {
	const component = createTemplateComponent(template, identity);
	if (identity) {
		registerDiscoveredDependencies(identity, {
			components: () => [],
			stylesheets: [],
			watchFiles: getHtmlTemplateWatchFiles(template),
		});
	}
	if (template.kind === 'page') {
		const metadata: GetMetadata = ({ appConfig: { defaultMetadata } }) => ({
			...defaultMetadata,
			...template.metadata,
		});
		component.metadata = metadata;
	}
	return { default: component };
}

function relativizeHtmlFilePath(rootDir: string, filePath: string): string {
	return path.isAbsolute(filePath) ? toRootRelativePath(rootDir, filePath) : filePath;
}

function relativizeHtmlTemplate(rootDir: string, template: HtmlTemplate): HtmlTemplate {
	const relativize = (filePath: string) => relativizeHtmlFilePath(rootDir, filePath);
	const assets = template.assets.map((asset) =>
		'filepath' in asset ? { ...asset, filepath: relativize(asset.filepath) } : asset,
	);
	return { ...template, file: relativize(template.file), assets };
}

/**
 * Records a compiled HTML Page or Html shell so production can import it without compiling.
 *
 * @remarks
 * File paths are stored relative to `rootDir` so the emitted module has no
 * absolute paths of the build machine; the identity already names its file by source key.
 */
export function serializeHtmlPageModule(module: EcoPageFile, rootDir: string): SerializedHtmlPageModule {
	const component = module.default as HtmlTemplateComponent;
	const template = component[HTML_TEMPLATE];
	if (!template) {
		throw new Error('[ecopages] Cannot serialize an HTML Page module that has no compiled template.');
	}
	const identity = component.config?.identity;
	return { template: relativizeHtmlTemplate(rootDir, template), identity };
}

function resolveHtmlFilePath(rootDir: string, filePath: string): string {
	return path.isAbsolute(filePath) ? filePath : path.join(rootDir, filePath);
}

function resolveHtmlTemplate(rootDir: string, template: HtmlTemplate): HtmlTemplate {
	const resolve = (filePath: string) => resolveHtmlFilePath(rootDir, filePath);
	const assets = template.assets.map((asset) =>
		'filepath' in asset ? { ...asset, filepath: resolve(asset.filepath) } : asset,
	);
	return { ...template, file: resolve(template.file), assets };
}

/**
 * Restores a compiled HTML Page or Html shell from {@link serializeHtmlPageModule}.
 *
 * @param rootDir - App root used to resolve stored relative file paths.
 */
export function reviveHtmlPageModule(data: SerializedHtmlPageModule, rootDir?: string): EcoPageFile {
	const template = rootDir ? resolveHtmlTemplate(rootDir, data.template) : data.template;
	return assembleHtmlPageFile(template, data.identity);
}

/**
 * Returns the Html shell HTML Pages use when the app has no `src/includes/html.*`.
 */
export function getBuiltInHtmlShell(): EcoComponent {
	builtInShell ??= createTemplateComponent(
		compileHtmlShell('ecopages:built-in-html-shell', BUILT_IN_SHELL_SOURCE, { srcDir: '/' }),
	);
	return builtInShell;
}
