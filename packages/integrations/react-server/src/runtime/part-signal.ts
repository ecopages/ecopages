import { getRenderSignal } from '@ecopages/react/render-signal';

/** The signal of the page render a part belongs to. Outside a render it is one that never aborts, so a part can pass it on. */
export const getPartSignal = (): AbortSignal => getRenderSignal() ?? new AbortController().signal;
