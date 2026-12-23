import { path } from '@ecopages/file-system/path';
import { type HmrAction } from '@ecopages/core/integration';
import { HmrStrategy, HmrStrategyType } from '@ecopages/core/integration/build';
import { isRegisteredDevTransformEntrypoint, isRegisteredScriptEntrypoint } from '@ecopages/core/integration/build';
import type { HmrRegisteredEntrypointsContext } from '@ecopages/core/integration/build';
import { getEjsxHmrOwnership } from './ecopages-jsx-hmr-ownership.ts';

export type EcopagesJsxHmrStrategyContext = HmrRegisteredEntrypointsContext & {
	getSrcDir(): string;
	isPageFile(filePath: string): boolean;
	isLayoutFile(filePath: string): boolean;
	getIncludesDir(): string;
	getTemplateExtensions(): ReadonlyArray<string>;
};

export class EcopagesJsxHmrStrategy extends HmrStrategy {
	override readonly type = HmrStrategyType.INTEGRATION;

	private readonly context: EcopagesJsxHmrStrategyContext;

	constructor(context: EcopagesJsxHmrStrategyContext) {
		super();
		this.context = context;
	}

	override matches(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);

		if (isRegisteredScriptEntrypoint(this.context.getRegisteredEntrypoints(), resolvedPath)) {
			return false;
		}
		const srcDir = path.resolve(this.context.getSrcDir());

		if (!resolvedPath.startsWith(`${srcDir}/`) && resolvedPath !== srcDir) {
			return false;
		}

		const includesDir = path.resolve(this.context.getIncludesDir());
		if (includesDir && (resolvedPath === includesDir || resolvedPath.startsWith(`${includesDir}/`))) {
			return false;
		}

		if (this.isPageOrLayoutSource(resolvedPath)) {
			return this.hasJsxTemplateExtension(resolvedPath);
		}

		const ownership = getEjsxHmrOwnership();
		if (ownership.fileOwners.has(resolvedPath)) {
			return true;
		}

		return false;
	}

	/** Whether Ecopages JSX compiles the module for the dev server. */
	ownsDevTransformEntrypoint(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		if (!isRegisteredDevTransformEntrypoint(this.context.getRegisteredEntrypoints(), resolvedPath)) {
			return false;
		}

		return this.isPageOrLayoutSource(resolvedPath) && this.hasJsxTemplateExtension(resolvedPath);
	}

	override async process(filePath: string): Promise<HmrAction> {
		return {
			type: 'broadcast',
			events: [
				{
					type: 'layout-update',
					path: filePath,
					timestamp: Date.now(),
				},
			],
		};
	}

	private isPageOrLayoutSource(resolvedPath: string): boolean {
		return this.context.isPageFile(resolvedPath) || this.context.isLayoutFile(resolvedPath);
	}

	private hasJsxTemplateExtension(resolvedPath: string): boolean {
		return this.context.getTemplateExtensions().some((extension) => resolvedPath.endsWith(extension));
	}
}
