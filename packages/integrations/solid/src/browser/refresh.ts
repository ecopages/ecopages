import { registerHmrHandler } from '@ecopages/core/dev-client';

type AcceptCallback = (module: unknown) => void;

/** The part of Vite's `import.meta.hot` that Solid's refresh runtime uses. */
type HotModule = {
	/** Shared by every version of the module. */
	data: Record<string, unknown>;
	accept(callback?: AcceptCallback): void;
	invalidate(): void;
};

type HotRecord = { data: Record<string, unknown>; callback?: AcceptCallback; applying: boolean; declined: boolean };

const records = new Map<string, HotRecord>();

function registerRecord(moduleUrl: string): HotRecord {
	const record: HotRecord = { data: {}, applying: false, declined: false };
	registerHmrHandler(moduleUrl, async (url) => {
		const module: unknown = await import(/* @vite-ignore */ url);
		record.declined = false;
		record.applying = true;
		record.callback?.(module);
		record.applying = false;
		return !record.declined;
	});
	return record;
}

/**
 * The hot module object of the module at `moduleUrl`.
 *
 * @remarks
 * Solid refuses an update by calling `invalidate`. While the update applies, that declines it, and core applies its
 * fallback. Solid waits for a hydration that is running, so it can also refuse later, and then the page reloads.
 */
export function createHotModule(moduleUrl: string): HotModule {
	const key = new URL(moduleUrl).pathname;
	const record = records.get(key) ?? registerRecord(moduleUrl);
	records.set(key, record);
	return {
		data: record.data,
		accept: (callback) => {
			record.callback = callback;
		},
		invalidate: () => {
			if (record.applying) record.declined = true;
			else location.reload();
		},
	};
}
