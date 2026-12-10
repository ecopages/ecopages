import { Processor } from '@ecopages/core/processor';
import type { ProcessorWatchChanges, ProcessorWatchConfig } from '@ecopages/core/processor';
import { invalidateWikiSearchCache } from '@/lib/search/wiki';
import { ingestVault, resolveSourcesDir, resolveVaultDir } from '@/lib/wiki/ingest';

/**
 * Mirrors `wiki/*.md` into `src/content/wiki` so it can be exposed as an
 * Ecopages content collection.
 *
 * @remarks
 * Watches the wiki and sources directories (configured via `WIKI_DIR` and
 * `SOURCES_DIR` env vars). The content processor watches the generated content
 * directory; this processor only synchronizes it, drops the cached `/api/search`
 * index and reloads browsers. The browser index is the Generated File
 * `src/pages/search-index.json.file.ts`, written from the synchronized pages.
 */
export class ObsidianIngestProcessor extends Processor {
	constructor() {
		const watch: ProcessorWatchConfig = {
			paths: [resolveVaultDir(process.cwd()), resolveSourcesDir(process.cwd())],
			extensions: ['.md'],
		};

		super({
			name: 'obsidian-ingest',
			watch,
		});

		watch.onChanges = (changes) => this.handleVaultEvent(changes);
	}

	private getAppRoot(): string {
		return this.context?.rootDir ?? this.context?.config.rootDir ?? process.cwd();
	}

	/**
	 * Constructor watch paths use `process.cwd()` before config exists. Rebind to
	 * the resolved app root so a launch from the monorepo root still watches
	 * `wiki/`, not `<cwd>/wiki`.
	 */
	private bindWatchPaths(): void {
		if (this.watchConfig) {
			this.watchConfig.paths = [resolveVaultDir(this.getAppRoot()), resolveSourcesDir(this.getAppRoot())];
		}
	}

	/**
	 * Runs before the content processor's `setup()` scans the collections, because processors set up in the order
	 * they are registered and `eco.config.ts` lists this one first. Core sets Processors up before it reads any
	 * Page in `dev`, `build` and `preview`.
	 */
	async setup(): Promise<void> {
		this.bindWatchPaths();
		await ingestVault({ appRoot: this.getAppRoot() });
	}

	private async handleVaultEvent({ bridge }: ProcessorWatchChanges): Promise<void> {
		await ingestVault({ appRoot: this.getAppRoot() });
		invalidateWikiSearchCache();
		bridge.reload();
	}
}

export const obsidianIngestPlugin = (): ObsidianIngestProcessor => new ObsidianIngestProcessor();
