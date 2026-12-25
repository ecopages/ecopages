import { defineGet } from '@ecopages/core';
import { openGate } from '../lib/gates.ts';

export const GET = defineGet({
	handler: ({ query, response }) => {
		openGate(`${query.gate}:${query.name}`);
		return response.json({ released: query.name });
	},
});
