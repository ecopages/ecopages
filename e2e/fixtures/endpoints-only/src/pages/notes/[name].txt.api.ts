import { defineGet } from '@ecopages/core';

export const paths = () => [{ params: { name: 'listed' } }];

export const GET = defineGet({
	handler: async ({ params, response }) => response.text(`note ${String(params.name)}`),
});
