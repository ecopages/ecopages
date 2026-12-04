import type { getComponentRenderContext } from '@ecopages/core/integration';
import { classId } from './instrumentation.server';

/**
 * The ids of the core a consumer imports: of `eco` from the package root, and of `getComponentRenderContext` from
 * `@ecopages/core/integration`, whose module holds the render context that core's renderer opens around a Page.
 * Consumers that import one core report one id of each.
 */
export function describeCore(eco: object, renderContext: typeof getComponentRenderContext) {
	return { ecoId: classId(eco), renderContextId: classId(renderContext) };
}
