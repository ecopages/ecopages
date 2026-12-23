import { defineGet } from '@ecopages/core';
import { hasGate, releaseContent } from '../data/streaming-gates';

/** Lets a test release the content a streaming demo page holds for its `gate` query. */
export const release = defineGet({
	path: '/streaming/release',
	handler: ({ query, response }) => {
		releaseContent(String(query.gate), String(query.part));
		return response.json({ released: query.part });
	},
});

/** Tells a test that the server started on the held content, so what it does next happens during the response. */
export const gate = defineGet({
	path: '/streaming/gate',
	handler: ({ query, response }) => response.json({ exists: hasGate(String(query.gate), String(query.part)) }),
});
