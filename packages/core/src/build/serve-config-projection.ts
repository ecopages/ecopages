import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { SERVE_CONFIG_FIELDS, type ServeConfigData } from '../deployment/serve-config.ts';
import { realpathOfDirectory } from './preserve-import-meta-transform.ts';
import { listPublicErrorPageStatuses } from './public-error-pages.ts';
import { describeStylesheetKinds } from '../plugins/stylesheet-kinds.ts';

/**
 * Throws `fail(keyPath, problem)` at the first value under `value` that is not JSON: a function, a symbol, a bigint,
 * a number that is not finite, a class instance, or a cycle.
 *
 * @remarks
 * `keyPath` names the value from the root, as `router.options.onNavigate` or `dependencies[0]`. An `undefined`
 * property is allowed, since JSON leaves it out; an `undefined` array item is not, since JSON turns it into `null`.
 */
function assertJsonValue(
	value: unknown,
	keyPath: string,
	fail: (keyPath: string, problem: string) => never,
	ancestors: Set<object> = new Set(),
): void {
	const problem = primitiveProblem(value);
	if (problem !== undefined) fail(keyPath, problem);
	if (value === null || typeof value !== 'object') return;
	if (ancestors.has(value)) fail(keyPath, 'refers back to an object that holds it');
	const prototype = Object.getPrototypeOf(value);
	if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
		fail(keyPath, `is an instance of ${value.constructor?.name || 'a class'}`);
	}
	ancestors.add(value);
	for (const [childPath, item] of childrenOf(value, keyPath)) {
		if (item === undefined && Array.isArray(value)) fail(childPath, 'is undefined');
		if (item !== undefined) assertJsonValue(item, childPath, fail, ancestors);
	}
	ancestors.delete(value);
}

/** Why `value` is not JSON when it is neither an object nor `null`, or `undefined` when it is JSON or an object. */
function primitiveProblem(value: unknown): string | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? undefined : `is ${value}`;
	if (value === null || typeof value === 'object' || typeof value === 'string' || typeof value === 'boolean') {
		return undefined;
	}
	return `is a ${typeof value}`;
}

/** The key path and value of each item of an array or property of a plain object under `keyPath`. */
function childrenOf(value: object, keyPath: string): [string, unknown][] {
	if (Array.isArray(value)) return value.map((item, index) => [`${keyPath}[${index}]`, item]);
	return Object.entries(value).map(([key, item]) => [keyPath ? `${keyPath}.${key}` : key, item]);
}

/**
 * The data of `eco.serve.mjs` for `appConfig`, whose graph is emitted into `graphDir`.
 *
 * @throws When an Integration's serve options, or a serve field of the config, is not JSON, naming the Integration or
 * the field and the key path of the value.
 */
export function createServeConfigData(appConfig: EcoPagesAppConfig, graphDir: string): ServeConfigData {
	const integrations = appConfig.integrations.map(({ name, serve }) => {
		const options = serve.options ?? {};
		assertJsonValue(options, '', (keyPath, problem) => {
			throw new Error(
				`Integration "${name}" declares serve options that are not JSON: ${keyPath ? `options.${keyPath}` : 'options'} ${problem}. A production start builds the serve half from ${serve.module} with the options eco.serve.mjs records, so they must be JSON: pass data, such as a module specifier and its JSON options, instead of a function or an object.`,
			);
		});
		return { module: serve.module, options };
	});
	const data: ServeConfigData = {
		rootFromGraph: path.relative(realpathOfDirectory(graphDir), realpathOfDirectory(appConfig.rootDir)) || '.',
		integrations,
		stylesheets: describeStylesheetKinds(appConfig.processors.values()),
		sitemapPath: appConfig.sitemapPath,
		publicErrorPages: listPublicErrorPageStatuses(appConfig),
	};
	for (const field of SERVE_CONFIG_FIELDS) {
		const value = appConfig[field];
		if (value === undefined) continue;
		if (field !== 'maxRequestBodySize' && field !== 'maxWebSocketMessageSize') {
			assertJsonValue(value, field, (keyPath, problem) => {
				throw new Error(
					`The config option ${keyPath} ${problem}. A production start reads it from eco.serve.mjs, so it must be JSON.`,
				);
			});
		}
		Object.assign(data, { [field]: value });
	}
	return data;
}

/**
 * The source of `eco.serve.mjs`: a factory that returns the serve config a production start loads instead of the
 * config, `createServeConfig()`.
 *
 * @remarks
 * Each Integration's `./serve` entry is a static import of its package specifier, so the graph build, the one-core
 * rule and the standalone copy see it as any other package import. The factory builds new serve halves on each call,
 * so two apps in one process share none. Each object or array is emitted as `JSON.parse()` of its JSON text, not as
 * an object literal, where a `"__proto__"` key would set the prototype instead of creating the key the build saw.
 */
export function createServeConfigSource(data: ServeConfigData): string {
	const modules = [...new Set(data.integrations.map(({ module }) => module))];
	const factoryOf = (module: string) => `i${modules.indexOf(module)}`;
	const literal = (value: unknown) => {
		if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
		const json = JSON.stringify(value);
		return typeof value === 'object' && value !== null ? `JSON.parse(${JSON.stringify(json)})` : json;
	};
	return [
		...modules.map(
			(module, index) => `import { createServeIntegration as i${index} } from ${JSON.stringify(module)};`,
		),
		'',
		`export const data = {`,
		...Object.entries(data).map(([key, value]) => `\t${JSON.stringify(key)}: ${literal(value)},`),
		'};',
		'',
		'export default function createServeConfig() {',
		'\treturn {',
		'\t\tdata,',
		'\t\tintegrations: [',
		...data.integrations.map(
			({ module }, index) => `\t\t\t${factoryOf(module)}(structuredClone(data.integrations[${index}].options)),`,
		),
		'\t\t],',
		'\t};',
		'}',
		'',
	].join('\n');
}
