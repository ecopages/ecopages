import { anyone } from '@ecopages/core';
import { serverFunction } from '@ecopages/react/server';
import { z } from 'zod';

const SHARED_SERVER_ONLY = 'SHARED_SERVER_ONLY';

export const orderStatus = serverFunction({
	input: z.object({ order: z.number().int() }),
	middleware: [anyone],
	handler: ({ input }) => ({ order: input.order, status: 'packed', from: SHARED_SERVER_ONLY }),
});

/** Beside a function the demo calls, and called by nothing: the build must give it no endpoint. */
export const cancelOrder = serverFunction({
	input: z.object({ order: z.number().int() }),
	middleware: [anyone],
	handler: ({ input }) => ({ order: input.order, status: 'cancelled', from: SHARED_SERVER_ONLY }),
});
