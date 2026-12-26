import { randomUUID } from 'node:crypto';

/** A module named `.server`, which the browser build refuses in any code that reaches the browser. */
export const receiptNumber = (): string => `RECEIPT_NUMBER_FROM_THE_SERVER ${randomUUID().slice(0, 8)}`;
