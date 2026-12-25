/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

/** No Page renders this, only a partial, so its props need not travel as JSON. */
export const Dated = eco.component<{ date: Date }, JSX.Element>({
	render: (props) => <time>{props.date.toISOString()}</time>,
});
