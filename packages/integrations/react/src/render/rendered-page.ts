import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The React Page being rendered, for the Components rendered as part of its tree: whether it hydrates, and whether it
 * has `stream: true`. Unset when no React Page is being rendered.
 */
export const renderedPage = new AsyncLocalStorage<{ hydrates: boolean; streams: boolean }>();
