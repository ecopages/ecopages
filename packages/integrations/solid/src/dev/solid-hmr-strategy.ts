import { type HmrAction, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { HmrStrategy, HmrStrategyType, isRegisteredScriptEntrypoint } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { SCRIPT_EXTENSION } from '../solid.constants.ts';
import { exportsOnlyComponents } from './refreshable-module.ts';

type HmrContext = ReturnType<
	NonNullable<NonNullable<IntegrationRuntimeContext['runtime']['build']>['hmr']>['getDefaultContext']
>;

type SolidFiles = {
	owns: (file: string) => boolean;
	/** Whether the browser hydrates the Page in the file. */
	isHydrated: (pageFile: string) => boolean;
};

/**
 * Decides what an edit to a Solid module does in the browser.
 *
 * @remarks
 * A module that exports only components updates in place. A Page or a Layout reloads the document: its data comes
 * from the server.
 */
export class SolidHmrStrategy extends HmrStrategy {
	readonly type = HmrStrategyType.INTEGRATION;
	private readonly context: HmrContext;
	private readonly owns: (file: string) => boolean;
	private readonly isHydrated: (pageFile: string) => boolean;

	constructor(context: HmrContext, { owns, isHydrated }: SolidFiles) {
		super();
		this.context = context;
		this.owns = owns;
		this.isHydrated = isHydrated;
	}

	matches(filePath: string): boolean {
		const file = path.resolve(filePath);
		return this.owns(file) && !isRegisteredScriptEntrypoint(this.context.getRegisteredEntrypoints(), file);
	}

	/** Whether the module compiles with Solid's refresh, and an edit to it applies in place. */
	isRefreshable(filePath: string): boolean {
		const file = path.resolve(filePath);
		return (
			SCRIPT_EXTENSION.test(file) &&
			this.owns(file) &&
			!this.context.isPageFile(file) &&
			!this.context.isLayoutFile(file) &&
			fileSystem.exists(file) &&
			exportsOnlyComponents(file, fileSystem.readFileSync(file))
		);
	}

	/** A module that is not refreshable reloads every page; an update in place renders the hydrated Pages of Solid. */
	override updatesPage(filePath: string, pageFile: string): boolean {
		return this.isHydrated(pageFile) || !this.isRefreshable(filePath);
	}

	override appliesInPlaceOnForeignPages(filePath: string): boolean {
		return this.isRefreshable(filePath);
	}

	async process(filePath: string): Promise<HmrAction> {
		const file = path.resolve(filePath);
		const timestamp = Date.now();
		const reload = { type: 'reload' as const, path: file, timestamp };
		if (!this.isRefreshable(file)) return { type: 'broadcast', events: [reload] };
		return {
			type: 'broadcast',
			events: [{ type: 'update', path: this.context.getModuleUrl(file), timestamp, fallback: [reload] }],
		};
	}
}
