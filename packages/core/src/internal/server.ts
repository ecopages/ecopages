/**
 * Server helpers Integration packages of this repository share with core. They are not public API and change without
 * notice.
 *
 * @remarks
 * A production start loads it, so every export loads no bundler, compiler or dev code. The route of React's server
 * functions runs the middleware of the function a call names, keeps the cross-site check when an app turns `csrf` off,
 * and reads a body only after the access check of that function. React's renderer places the lazy triggers of the HTML
 * it renders, and reads the elements of that HTML as core does before it puts attributes on a root.
 */
export { assertTrustedOrigins, refuseCrossSiteRequest } from '../adapters/shared/http/request-origin.ts';
export { runMiddlewareChain } from '../adapters/shared/http/run-middleware-chain.ts';
export { readSchemaBody } from '../adapters/shared/http/schema-body.ts';
export { EARLY_CLICK_RECORDER, EARLY_CLICKS_ATTRIBUTE } from '../client/early-events.ts';
export { isHiddenTag, placeLazyTriggers, TRIGGER_ROOT_TAG } from '../eco/lazy-trigger-root.ts';
export { hasSingleRootElement, readTags } from '../html/single-root-element.ts';
export { flattenMiddleware, isAnyoneStage, isGuardStage } from '../middleware/create-middleware.ts';
