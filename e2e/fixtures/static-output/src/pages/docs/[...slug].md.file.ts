import { eco } from '@ecopages/core';

export default eco.file({
	paths: async () => [{ params: { slug: ['guide', 'install'] } }],
	content: ({ params }) => `# ${[params.slug].flat().join('/')}\n`,
});
