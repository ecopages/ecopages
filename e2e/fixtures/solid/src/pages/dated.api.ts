import { defineGet } from '@ecopages/core';
import { Dated } from '../components/dated.solid.tsx';

export const GET = defineGet({
	handler: (context) => context.renderPartial(Dated, { date: new Date(0) }),
});
