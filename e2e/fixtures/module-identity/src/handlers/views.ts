import type { ApiHandlerContext } from '@ecopages/core';
import SharedView from '../views/shared-view.kita.tsx';
import { BarrelView } from '../components/index.ts';

export async function renderSharedView(ctx: ApiHandlerContext) {
	return ctx.render(SharedView, {});
}

export async function renderBarrelView(ctx: ApiHandlerContext) {
	return ctx.render(BarrelView, {});
}
