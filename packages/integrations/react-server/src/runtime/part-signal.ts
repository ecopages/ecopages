import { getRenderSignal } from '@ecopages/react/render-signal';

/**
 * The signal of the page render a part belongs to. A render nothing can stop, such as one whose HTML is cached, has one
 * that never aborts, so a part can always pass it on.
 */
export const getPartSignal = (): AbortSignal => getRenderSignal() ?? new AbortController().signal;
