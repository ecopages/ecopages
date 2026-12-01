import type { ApiHandlerContext } from '@ecopages/core';
import SharedView from '../views/shared-view.kita.tsx';

export async function renderSharedView(ctx: ApiHandlerContext) {
	return ctx.render(SharedView, {});
}
