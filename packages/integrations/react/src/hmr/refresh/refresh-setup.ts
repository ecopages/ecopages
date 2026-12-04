/**
 * Installs React's DevTools hook for React Refresh, in development, before React DOM loads.
 *
 * @remarks
 * React DOM registers its renderer with `__REACT_DEVTOOLS_GLOBAL_HOOK__` when it evaluates, and React Refresh finds
 * the mounted roots through that renderer. The page loads this module in a script ahead of the React bootstraps,
 * and module scripts evaluate in document order. The hook is React's own global, the only one React Refresh uses.
 *
 * @module
 */

import RefreshRuntime from 'react-refresh/runtime';

RefreshRuntime.injectIntoGlobalHook(window);
