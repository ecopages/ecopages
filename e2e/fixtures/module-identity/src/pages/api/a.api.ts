import { HttpError } from '@ecopages/core/errors';
import { defineGet, definePost } from '@ecopages/core';
import { describeState, store } from '../../lib/state.server';

export const GET = defineGet({
	handler: async ({ response }) => response.json(describeState('api-a', HttpError)),
});

export const POST = definePost({
	handler: async ({ response }) => {
		store.counter += 1;
		return response.json(describeState('api-a', HttpError));
	},
});
