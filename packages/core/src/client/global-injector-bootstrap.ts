/**
 * Boots the global lazy-script injector once per document.
 *
 * @remarks
 * Core links this module as a package script on every page with lazy Browser Scripts, next to the
 * `ecopages/global-injector-map` data script that lists their triggers. It imports no per-page code, so every
 * page links the same file, and it holds no state: the injector lives in `global-injector-runtime.ts`.
 */
import { startGlobalInjector } from './global-injector-runtime.ts';

startGlobalInjector();
