import { compile } from '@mdx-js/mdx';
import { fileSystem } from '@ecopages/file-system';
import type { Documents } from './document-script.ts';

/** Documents compiled by MDX alone, for a test that has no React Integration. */
export const mdxDocuments: Documents = {
	has: (file) => file.endsWith('.mdx'),
	compile: async (file) => String(await compile(fileSystem.readFileSync(file))),
};
