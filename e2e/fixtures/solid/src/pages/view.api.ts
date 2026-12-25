import { defineGet } from '@ecopages/core';
import { FramedView } from '../views/framed-view.solid.tsx';

export const GET = defineGet({
	handler: (context) => context.render(FramedView, {}),
});
