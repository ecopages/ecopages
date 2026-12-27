import { randomUUID } from 'node:crypto';

export const readVisit = () => ({ id: randomUUID(), note: 'only-on-the-server' });
