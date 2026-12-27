import { createHmac } from 'node:crypto';
import { anyone } from '@ecopages/core';
import { serverFunction } from '@ecopages/react/server';
import { z } from 'zod';
import { connection, db } from '../data/db';
import { receiptNumber } from '../data/receipts.server';
import { requireEditor } from './guards';

/** Stands for a secret written into the file, which must reach no browser file. */
const RECEIPT_KEY = 'RECEIPT_KEY_LITERAL';

export const renameProduct = serverFunction({
	input: z.object({ id: z.string(), name: z.string().min(1).max(80) }),
	middleware: [requireEditor],
	handler: async ({ input, locals }) => ({
		saved: await db.rename(input.id, input.name),
		name: input.name,
		by: locals.user.name,
		receipt: createHmac('sha256', RECEIPT_KEY).update(receiptNumber()).digest('hex').slice(0, 8),
		connection,
	}),
});

export const serverTime = serverFunction({
	middleware: [anyone],
	handler: () => ({ now: new Date().toISOString() }),
});

/** The app's limit of three seconds ends the call, and `signal` tells the handler. */
export const neverAnswers = serverFunction({
	middleware: [anyone],
	handler: ({ signal }) =>
		new Promise<{ never: true }>((_resolve, reject) => {
			signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		}),
});

export const failOnPurpose = serverFunction({
	middleware: [anyone],
	handler: (): { never: true } => {
		throw new Error('SECRET_IN_AN_ERROR');
	},
});
