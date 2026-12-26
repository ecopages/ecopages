import { isProductionRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { SERVER_PACKAGE } from './find-calls.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

const RENDERER_ENTRY = 'virtual:flight-renderer';
const written = new WeakMap<AppConfig, Promise<string>>();

/**
 * Writes the module an app's Flight parts and functions import, and returns its path.
 *
 * @remarks
 * React's Flight renderer needs React's `react-server` build beside it, which has no `useState` and cannot render HTML.
 * Only that renderer is bundled with it, into one file, so the app keeps one server graph with ordinary React.
 */
export function writeFlightModule(app: AppConfig): Promise<string> {
	const known = written.get(app);
	if (known) return known;
	const writing = write(path.join(app.absolutePaths.workDir, 'react-server'));
	written.set(app, writing);
	writing.catch(() => written.delete(app));
	return writing;
}

const packageDirectory = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../..');

async function write(directory: string): Promise<string> {
	const { rolldown } = await import('rolldown');
	const mode = isProductionRuntime() ? 'production' : 'development';
	const bundle = await rolldown({
		input: { 'flight-renderer': RENDERER_ENTRY },
		cwd: packageDirectory,
		platform: 'node',
		resolve: { conditionNames: ['react-server', 'node', 'import', 'module-sync', 'default'] },
		transform: { define: { 'process.env.NODE_ENV': JSON.stringify(mode) } },
		plugins: [
			{
				name: 'ecopages-flight-renderer-entry',
				resolveId: (id) =>
					id === RENDERER_ENTRY ? path.join(packageDirectory, 'flight-renderer.js') : undefined,
				load: (id) =>
					id === path.join(packageDirectory, 'flight-renderer.js')
						? `export { createElement } from 'react'; export { renderToPipeableStream } from 'react-server-dom-parcel/server.node';`
						: undefined,
			},
		],
	});
	try {
		await bundle.write({ dir: directory, format: 'esm', entryFileNames: '[name].js' });
	} finally {
		await bundle.close();
	}
	const file = path.join(directory, 'flight.js');
	const source = `import { createElement, renderToPipeableStream } from './flight-renderer.js';
import { createFlightRuntime } from '${SERVER_PACKAGE}/runtime/flight-server';
export const flight = createFlightRuntime({ createElement, renderToPipeableStream });
`;
	if (!fileSystem.exists(file) || fileSystem.readFileSync(file) !== source) fileSystem.write(file, source);
	return file;
}

/**
 * The oldest supported version, which has the fixes for GHSA-xqc2-xf4c-x3h3 (19.3.0) and GHSA-fv66-9v8q-g76r (19.2.0).
 */
const MINIMUM_REACT = '19.3.1';

/** Whether `version` is older than `minimum`. A prerelease of `minimum` is. */
function isOlder(version: string, minimum: string): boolean {
	const [release, prerelease] = version.split(/-(.*)/s);
	const wanted = minimum.split('.').map(Number);
	const difference = release
		.split('.')
		.map((part, index) => Number(part) - wanted[index])
		.find((part) => part !== 0);
	return difference === undefined ? prerelease !== undefined : !(difference > 0);
}

/**
 * Fails when React has a known hole or `react-server-dom-parcel` is not its exact version, before anything is built.
 *
 * @remarks
 * The two share private fields, so another version may render, and fail later with an error that names neither.
 *
 * @param from - A file in the package that imports both.
 */
export function assertMatchingReact(from = path.join(packageDirectory, 'package.json')): void {
	const react = installedVersion('react', path.dirname(from));
	const flight = installedVersion('react-server-dom-parcel', path.dirname(from));
	if (react !== undefined && isOlder(react, MINIMUM_REACT)) {
		throw new Error(
			`experimental.serverComponents needs React ${MINIMUM_REACT} or later, which fixes holes through which a request runs code on the server (GHSA-xqc2-xf4c-x3h3, GHSA-fv66-9v8q-g76r). This app has ${react}. Install one later version of react, react-dom and react-server-dom-parcel.`,
		);
	}
	if (react !== undefined && react === flight) return;
	throw new Error(
		`experimental.serverComponents needs react-server-dom-parcel at the exact version of React. This app has react ${react ?? '(not installed)'} and react-server-dom-parcel ${flight ?? '(not installed)'}. Run "npm install react-server-dom-parcel@${react ?? '<version of react>'}", or the same with your package manager.`,
	);
}

/**
 * The version of `name` an import in `folder` gets.
 *
 * @remarks
 * `require.resolve` would also find a package through `NODE_PATH`, which pnpm sets for its commands and an import ignores.
 */
function installedVersion(name: string, folder: string): string | undefined {
	const manifest = path.join(folder, 'node_modules', name, 'package.json');
	if (fileSystem.exists(manifest)) {
		return (JSON.parse(fileSystem.readFileSync(manifest)) as { version: string }).version;
	}
	const parent = path.dirname(folder);
	return parent === folder ? undefined : installedVersion(name, parent);
}
