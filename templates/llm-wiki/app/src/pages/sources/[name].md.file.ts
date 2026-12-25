import { eco } from '@ecopages/core';
import { resolveSourcesDir } from '@/lib/wiki/ingest';
import { listSourceNames, readSource } from '@/lib/wiki/sources';

const sourcesDir = () => resolveSourcesDir(process.cwd());

/**
 * Every raw source in the vault's `sources/`, as it is, at `/sources/<name>.md`.
 *
 * @remarks
 * The build writes them all, in the app folder, so a server started from another folder serves the written files.
 */
export default eco.file({
	paths: async () => (await listSourceNames(sourcesDir())).map((name) => ({ params: { name } })),
	content: ({ params }) => readSource(sourcesDir(), String(params.name)),
});
