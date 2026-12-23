import compiler from '@solidjs/compiler';
import { defineProject } from 'vitest/config';

export default defineProject({
	plugins: [
		{
			name: 'solid-server-jsx',
			enforce: 'pre',
			transform(code, id) {
				if (!id.endsWith('.tsx')) return undefined;
				const { code: compiled, map } = compiler.transform(code, {
					filename: id,
					generate: 'ssr',
					hydratable: true,
					sourceMap: true,
				});
				return { code: compiled, map: map ?? undefined };
			},
		},
	],
	test: {
		name: 'solid',
		environment: 'node',
		unstubEnvs: true,
		unstubGlobals: true,
		restoreMocks: true,
		include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
	},
});
