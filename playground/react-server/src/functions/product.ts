import { anyone, serverFunction } from '@ecopages/react-server';
import { z } from 'zod';
import { connection, db } from '../data/db';
import { requireEditor } from './guards';

export const renameProduct = serverFunction({
	input: z.object({ id: z.string(), name: z.string().min(1).max(80) }),
	middleware: [requireEditor],
	handler: async ({ input, locals }) => ({
		saved: await db.rename(input.id, input.name),
		name: input.name,
		by: locals.user.name,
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
