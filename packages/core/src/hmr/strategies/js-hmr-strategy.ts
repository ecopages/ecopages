/**
 * JavaScript HMR Strategy
 *
 * Handles hot module replacement for JavaScript and TypeScript entrypoints.
 * Decides whether the browser can hot-accept the change or must reload; `HmrManager`
 * has already invalidated the affected dev-transform modules.
 *
 * @module
 */

import { path } from '@ecopages/file-system/path';
import { HmrStrategy, HmrStrategyType, type HmrAction } from '../hmr-strategy.ts';
import { appLogger } from '../../global/app-logger.ts';
import { isRegisteredDevTransformEntrypoint, isRegisteredScriptEntrypoint } from '../hmr-entrypoint-output.ts';
import type { HmrRegisteredEntrypointsContext } from '../hmr-registered-entrypoints-context.ts';

/**
 * Context interface providing access to HmrManager state.
 * Required for JsHmrStrategy to access registered entrypoints and configuration.
 */
export interface JsHmrContext extends HmrRegisteredEntrypointsContext {
	getWatchedFiles(): Map<string, string>;

	getEntrypointDependencyGraph(): {
		getDependencyEntrypoints(filePath: string): Set<string>;
	};

	getSrcDir(): string;

	getTemplateExtensions(): string[];

	/** Whether `filePath` is a stylesheet, which a served module can import as text. */
	isStylesheet(filePath: string): boolean;

	/**
	 * @remarks
	 * Integrations with higher-priority HMR strategies can use this to keep the
	 * generic JS strategy from overwriting their emitted entrypoints when a shared
	 * dependency changes.
	 */
	shouldProcessEntrypoint?(entrypointPath: string): boolean;

	consumeRegisteredScriptReloadRequired?(filePath: string): boolean;

	/** Whether the browser loads the module at `filePath` with the Page at `pageFile`. */
	pageLoadsModule(pageFile: string, filePath: string): boolean;
}

/**
 * Strategy for handling JavaScript/TypeScript file changes with hot reloading.
 */
export class JsHmrStrategy extends HmrStrategy {
	readonly type = HmrStrategyType.SCRIPT;
	private context: JsHmrContext;

	constructor(context: JsHmrContext) {
		super();
		this.context = context;
	}

	/**
	 * @remarks
	 * With a selective dependency graph, a file the dev transform has not served and no served module
	 * imports is left to the fallback reload: hot-updating the watched entrypoints would not apply it.
	 * That covers server-only modules and HTML Page classic scripts, which are compiled outside the dev
	 * transform. Imported stylesheets and JSON files also match, so their importers load the changed module.
	 */
	matches(filePath: string): boolean {
		const watchedFiles = this.context.getWatchedFiles();
		const resolvedPath = path.resolve(filePath);
		const isModule = /\.(ts|tsx|js|jsx|json)$/.test(resolvedPath) || this.context.isStylesheet(resolvedPath);
		const srcDir = path.resolve(this.context.getSrcDir());
		const isInSrc = resolvedPath.startsWith(`${srcDir}/`) || resolvedPath === srcDir;
		const isIntegrationTemplate = this.context
			.getTemplateExtensions()
			.some((extension) => resolvedPath.endsWith(extension));

		if (watchedFiles.size === 0) {
			return false;
		}

		if (!isModule || !isInSrc) {
			return false;
		}

		if (watchedFiles.has(resolvedPath)) {
			return true;
		}

		if (isIntegrationTemplate) {
			return false;
		}

		return this.context.getEntrypointDependencyGraph().getDependencyEntrypoints(resolvedPath).size > 0;
	}

	/** An update of a module shows it on the Pages that load it, not on one that holds it in server HTML only. */
	override updatesPage(filePath: string, pageFile: string): boolean {
		return this.context.pageLoadsModule(path.resolve(pageFile), path.resolve(filePath));
	}

	private resolveImpactedEntrypoints(
		filePath: string,
		watchedFiles: Map<string, string>,
		resolvedChanged: string,
		isRegisteredEntrypointEdit: boolean,
	): string[] {
		const dependencyHits = this.context.getEntrypointDependencyGraph().getDependencyEntrypoints(filePath);
		const impactedEntrypoints = isRegisteredEntrypointEdit
			? [resolvedChanged]
			: Array.from(dependencyHits).filter((entrypoint) => watchedFiles.has(path.resolve(entrypoint)));
		return impactedEntrypoints.filter((entrypoint) => this.context.shouldProcessEntrypoint?.(entrypoint) ?? true);
	}

	private collectDevTransformHmrOutcome(
		buildableEntrypoints: string[],
		watchedFiles: Map<string, string>,
		registeredEntrypoints: ReturnType<JsHmrContext['getRegisteredEntrypoints']>,
	): { devTransformUpdates: string[]; devTransformReloadRequired: boolean } {
		const devTransformUpdates: string[] = [];
		let devTransformReloadRequired = false;

		for (const entrypoint of buildableEntrypoints) {
			const resolvedEntrypoint = path.resolve(entrypoint);
			const outputUrl = watchedFiles.get(resolvedEntrypoint);
			if (!outputUrl) {
				continue;
			}

			if (isRegisteredScriptEntrypoint(registeredEntrypoints, resolvedEntrypoint)) {
				if (this.context.consumeRegisteredScriptReloadRequired?.(resolvedEntrypoint)) {
					devTransformReloadRequired = true;
				} else {
					devTransformUpdates.push(outputUrl);
				}
			} else {
				devTransformUpdates.push(outputUrl);
			}
		}

		return { devTransformUpdates, devTransformReloadRequired };
	}

	async process(filePath: string): Promise<HmrAction> {
		appLogger.debug(`[JsHmrStrategy] Processing ${filePath}`);
		const watchedFiles = this.context.getWatchedFiles();
		const resolvedChanged = path.resolve(filePath);
		const registeredEntrypoints = this.context.getRegisteredEntrypoints();
		const isRegisteredEntrypointEdit = isRegisteredDevTransformEntrypoint(registeredEntrypoints, resolvedChanged);

		if (watchedFiles.size === 0) {
			appLogger.debug(`[JsHmrStrategy] No watched files to rebuild`);
			return { type: 'none' };
		}

		const buildableEntrypoints = this.resolveImpactedEntrypoints(
			filePath,
			watchedFiles,
			resolvedChanged,
			isRegisteredEntrypointEdit,
		);

		if (buildableEntrypoints.length === 0) {
			return { type: 'none' };
		}

		const { devTransformUpdates, devTransformReloadRequired } = this.collectDevTransformHmrOutcome(
			buildableEntrypoints,
			watchedFiles,
			registeredEntrypoints,
		);

		if (devTransformReloadRequired) {
			appLogger.debug(`[JsHmrStrategy] Full reload required: a script entrypoint change handler requested it`);
			return {
				type: 'broadcast',
				events: [{ type: 'reload' }],
			};
		}

		if (devTransformUpdates.length > 0) {
			return {
				type: 'broadcast',
				events: devTransformUpdates.map((p) => ({
					type: 'update',
					path: p,
					timestamp: Date.now(),
				})),
			};
		}

		return { type: 'none' };
	}
}
