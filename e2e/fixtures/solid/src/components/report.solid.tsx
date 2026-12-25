/** @jsxImportSource @solidjs/web */
import type { PageQuery } from '@ecopages/core';
import { Show } from 'solid-js';
import { REPORT_TITLE } from '../lib/titles.ts';
import { Counter } from './counter.solid.tsx';
import { Late } from './late.solid.tsx';

/** Boundaries that settle when the spec opens their gates, one nested and one that fails on the server only. */
export function Report(props: { query?: PageQuery }) {
	return (
		<article>
			<h1>{REPORT_TITLE}</h1>
			<Counter name="page-counter" start={3} />
			<Late name="first" gate={props.query?.gate}>
				<Counter name="first-counter" />
			</Late>
			<Late name="outer" gate={props.query?.gate}>
				<Late name="inner" gate={props.query?.gate}>
					<Counter name="inner-counter" />
				</Late>
			</Late>
			<Show when={props.query?.failing}>
				<Late name="failing" gate={props.query?.gate} fails />
			</Show>
		</article>
	);
}
