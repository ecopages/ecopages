import { defineGet, eco } from '@ecopages/core';
import { getComponentRenderContext } from '@ecopages/core/integration';
import { describeCore } from '../../lib/core-identity.server';

export const GET = defineGet({
	handler: async ({ response }) => response.json(describeCore(eco, getComponentRenderContext)),
});
