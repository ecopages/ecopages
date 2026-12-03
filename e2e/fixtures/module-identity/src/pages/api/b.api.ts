import { HttpError } from '@ecopages/core/errors';
import { defineGet } from '@ecopages/core';
import { describeState } from '../../lib/state.server';

export const GET = defineGet({
	handler: async ({ response }) => response.json(describeState('api-b', HttpError)),
});
