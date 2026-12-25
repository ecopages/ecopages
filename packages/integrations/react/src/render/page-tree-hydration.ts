import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Whether the React Page being rendered hydrates, for the Components rendered as part of its tree. Unset when no React
 * Page is being rendered.
 */
export const pageTreeHydration = new AsyncLocalStorage<boolean>();
