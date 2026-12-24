import { expect, it } from 'vitest';
import { BuildInputDependencyIndex } from '../build/cache/build-input-dependency-index.ts';
import { pageLoadsModule } from './page-loads-module.ts';

const integrations = [{ extensions: ['.solid.tsx'] }, { extensions: ['.react.tsx'] }];

function createIndex(imports: Readonly<Record<string, readonly string[]>>): BuildInputDependencyIndex {
	const index = new BuildInputDependencyIndex();
	for (const [key, files] of Object.entries(imports))
		index.register({ consumer: 'entrypoint', key }, [key, ...files]);
	return index;
}

it('follows imports to any depth, cycles included, and stops at a module of another Integration', () => {
	const index = createIndex({
		'/page.solid.tsx': ['/card.solid.tsx', '/box.react.tsx'],
		'/card.solid.tsx': ['/labels.ts', '/page.solid.tsx'],
		'/labels.ts': ['/words.ts'],
		'/box.react.tsx': ['/box-label.ts'],
	});
	const loads = (file: string) => pageLoadsModule(index, integrations, '/page.solid.tsx', file);

	expect(loads('/words.ts')).toBe(true);
	expect(loads('/box-label.ts')).toBe(false);
	expect(loads('/unread.ts')).toBe(false);
});
