import { defineGet } from '@ecopages/core';

export const GET = defineGet({
	handler: async ({ request, response }) => response.json({ url: request.url }),
});
