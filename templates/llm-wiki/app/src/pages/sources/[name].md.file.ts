import { eco } from '@ecopages/core';
import { env } from '@/lib/env';
import { listSourceNames, readSource } from '@/lib/wiki/sources';

/** Every raw source in the vault's `sources/`, as it is, at `/sources/<name>.md`. */
export default eco.file({
	paths: async () => (await listSourceNames(env.SOURCES_DIR)).map((name) => ({ params: { name } })),
	content: ({ params }) => readSource(env.SOURCES_DIR, String(params.name)),
});
