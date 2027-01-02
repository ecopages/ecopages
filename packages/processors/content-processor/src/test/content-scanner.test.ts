import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { ContentScanner } from '../content-scanner.ts';

const contentRoot = '/tmp/content';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('ContentScanner updateEntryForPath', () => {
	it('returns manifest or no-op for change events, never structure', async () => {
		const introPath = path.join(contentRoot, 'intro.mdx');
		vi.spyOn(fileSystem, 'glob').mockResolvedValue(['intro.mdx']);
		vi.spyOn(fileSystem, 'readFile').mockImplementation(async (filePath) => {
			if (filePath === introPath) {
				return '---\ntitle: Intro\n---\n# Intro';
			}

			return '---\ntitle: Intro\n---\n# Intro updated';
		});

		const scanner = new ContentScanner({
			extensions: ['.mdx'],
			contentRoot,
			schema: {
				'~standard': {
					version: 1,
					vendor: 'test',
					validate: (value: unknown) => ({ value: value as { title: string } }),
				},
			},
		});

		await scanner.getManifest();
		const result = await scanner.updateEntryForPath(introPath, 'change');

		expect(result).not.toBe('structure');
	});
});

describe('ContentScanner slugFromRelativePath ordering', () => {
	const schema = {
		'~standard': {
			version: 1 as const,
			vendor: 'test',
			validate: (value: unknown) => ({ value: value as { title: string } }),
		},
	};

	it('strips multi-dot extensions cleanly even when declared before plain .mdx', async () => {
		vi.spyOn(fileSystem, 'glob').mockResolvedValue([
			'tests/shared-demo.radiant.mdx',
			'tests/shared-demo-react.react.mdx',
			'intro.mdx',
		]);
		vi.spyOn(fileSystem, 'readFile').mockResolvedValue('---\ntitle: Intro\n---\n# Intro');

		const scanner = new ContentScanner({
			contentRoot,
			extensions: ['.mdx', '.radiant.mdx', '.react.mdx'],
			schema,
		});

		const manifest = await scanner.getManifest();

		expect(manifest.map((entry) => entry.slug)).toEqual(['intro', 'tests/shared-demo', 'tests/shared-demo-react']);
	});
});

describe('ContentScanner cache', () => {
	it('retries the directory scan after a load failed on invalid frontmatter', async () => {
		let body = '---\ntitle: 1\n---\n# Intro';
		vi.spyOn(fileSystem, 'glob').mockResolvedValue(['intro.mdx']);
		vi.spyOn(fileSystem, 'readFile').mockImplementation(async () => body);

		const scanner = new ContentScanner({
			extensions: ['.mdx'],
			contentRoot,
			schema: {
				'~standard': {
					version: 1,
					vendor: 'test',
					validate: (value: unknown) => {
						const { title } = value as { title: unknown };
						return typeof title === 'string'
							? { value: { title } }
							: { issues: [{ message: 'title must be a string' }] };
					},
				},
			},
		});

		await expect(scanner.getManifest()).rejects.toThrow();

		body = '---\ntitle: Intro\n---\n# Intro';

		await expect(scanner.getManifest()).resolves.toMatchObject([{ slug: 'intro', title: 'Intro' }]);
	});
});

describe('ContentScanner duplicate slugs', () => {
	const schema = {
		'~standard': {
			version: 1 as const,
			vendor: 'test',
			validate: (value: unknown) => ({ value: value as object }),
		},
	} as ConstructorParameters<typeof ContentScanner>[0]['schema'];

	it('rejects two files with one slug and names both, then recovers once one is gone', async () => {
		const glob = vi
			.spyOn(fileSystem, 'glob')
			.mockResolvedValue(['a/intro.react.mdx', 'b/intro.mdx', 'a/intro.mdx']);
		vi.spyOn(fileSystem, 'readFile').mockResolvedValue('# Intro');
		const scanner = new ContentScanner({ contentRoot, extensions: ['.mdx', '.react.mdx'], schema });

		await expect(scanner.getManifest()).rejects.toThrow(
			`Two content files have the slug "a/intro": ${contentRoot}/a/intro.mdx and ${contentRoot}/a/intro.react.mdx.`,
		);

		glob.mockResolvedValue(['b/intro.mdx', 'a/intro.mdx']);
		await expect(scanner.getManifest()).resolves.toMatchObject([{ slug: 'a/intro' }, { slug: 'b/intro' }]);
	});
});
