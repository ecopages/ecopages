import { describe, expect, it } from 'vitest';
import { findTemplatePackageDirectories, needsPageAudit } from './page-audit.ts';

describe('needsPageAudit', () => {
	it('follows the workspace dependencies of the templates', () => {
		const directories = findTemplatePackageDirectories();

		expect(directories).toContain('packages/core');
		expect(directories).toContain('packages/integrations/lit');
		expect(directories).toContain('packages/file-system');
		expect(directories).not.toContain('packages/codemod');
	});

	it.each([
		'templates/blog-jsx/src/pages/index.tsx',
		'packages/core/src/index.ts',
		'packages/processors/postcss-processor/src/index.ts',
		'e2e/fixtures/templates/pages.test.e2e.ts',
		'pnpm-lock.yaml',
	])('asks for the audit after a change of %s', (file) => {
		expect(needsPageAudit(['README.md', file])).toBe(true);
	});

	it('skips the audit when no template and none of their packages changed', () => {
		expect(
			needsPageAudit([
				'apps/docs/src/content/dev/testing.mdx',
				'e2e/fixtures/solid/app.ts',
				'packages/codemod/src/index.ts',
				'',
			]),
		).toBe(false);
	});
});
