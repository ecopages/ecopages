import { withContentMdxPlugins } from '@ecopages/content-processor/mdx';
import remarkGfm from 'remark-gfm';
import { rehypeScrollParts } from './rehype-scroll-parts';

/** MDX plugin options wired into `ecopagesJsxPlugin({ mdx: blogMdxPluginOptions })`. */
export const blogMdxPluginOptions = {
	...withContentMdxPlugins({
		remarkPlugins: [remarkGfm],
		rehypePlugins: [rehypeScrollParts],
	}),
};
