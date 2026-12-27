import type { PageParams, PageQuery } from '@ecopages/core';
import type { AppRuntime, RouteRenderResult } from '@ecopages/core/integration';

/** A rendered page, its resolved metadata, and what the main thread needs to cache it. */
export type LitStaticRenderResult = Pick<RouteRenderResult, 'cacheStrategy' | 'sourceDependencyPaths' | 'metadata'> & {
	html: string;
};

export type LitStaticRenderWorkerInitMessage = {
	type: 'init';
	configModulePath: string;
	runtimeOrigin: string;
	/** Output and work directories of the build being exported; the output holds the ledger the worker restores. */
	directories: { distDir: string; workDir: string };
	/** The server graph the exporting app runs from, which the worker's app runs from too. */
	serverGraph?: AppRuntime['serverGraph'];
	/**
	 * The package folders the build keyed (`SourceKeys.packageFolders`).
	 *
	 * @remarks
	 * The worker imports the modules the build compiled and compiles none, so without them it could not resolve the
	 * package keys those modules name.
	 */
	sourceKeyPackages: Record<string, string>;
};

export type LitStaticRenderWorkerRenderMessage = {
	type: 'render';
	id: string;
	filePath: string;
	/** Route params; multi-value keys stay as `string[]`. */
	params: PageParams;
	/** Serializable route query; preserves multi-value keys as `string[]`. */
	query?: PageQuery;
};

export type LitStaticRenderWorkerShutdownMessage = {
	type: 'shutdown';
};

export type LitStaticRenderWorkerRequestMessage =
	LitStaticRenderWorkerInitMessage | LitStaticRenderWorkerRenderMessage | LitStaticRenderWorkerShutdownMessage;

export type LitStaticRenderWorkerReadyMessage = {
	type: 'ready';
};

export type LitStaticRenderWorkerResultMessage = {
	type: 'result';
	id: string;
} & LitStaticRenderResult;

export type LitStaticRenderWorkerErrorMessage = {
	type: 'error';
	id?: string;
	message: string;
	/** Worker-side error name, kept as the rebuilt error's cause. */
	name?: string;
	/** Worker-side stack, kept as the rebuilt error's cause. */
	stack?: string;
	/** Present when the thrown error was an `HttpError`, so the main thread can rebuild one with the same status. */
	status?: number;
	/** Present when a `Response` was thrown. */
	response?: { status: number; headers: [string, string][] };
};

export type LitStaticRenderWorkerShutdownCompleteMessage = {
	type: 'shutdown-complete';
};

export type LitStaticRenderWorkerResponseMessage =
	| LitStaticRenderWorkerReadyMessage
	| LitStaticRenderWorkerResultMessage
	| LitStaticRenderWorkerErrorMessage
	| LitStaticRenderWorkerShutdownCompleteMessage;
