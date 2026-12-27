/** @jsxImportSource @solidjs/web */
import { eco, type PageQuery } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createMemo, Errored, Loading } from 'solid-js';
import { SolidCounter } from '@/components/solid-counter.solid';
import { holdContent } from '@/data/streaming-gates';
import { BaseLayout } from '@/layouts/base-layout';

type PartProps = { query?: PageQuery };

function Timetable(props: PartProps) {
	const text = createMemo(async () => {
		await holdContent(props.query, 'timetable', 800);
		return 'Timetable: the next train leaves at 14:20';
	});

	return (
		<section class="card space-y-3" data-testid="stream-timetable">
			<p>{text()}</p>
			<SolidCounter />
		</section>
	);
}

function Seats(props: PartProps) {
	const text = createMemo(async (): Promise<string> => {
		await holdContent(props.query, 'seats', 1600);
		throw new Error('The seat service is down. This failure is part of the streaming demo.');
	});

	return <p>{text()}</p>;
}

/** @remarks Takes the error, as Solid logs one in development that its fallback does not take. */
const SeatsUnavailable = (_error: () => unknown) => (
	<p class="card" data-testid="stream-seats-error">
		Seats are unavailable
	</p>
);

export default eco.page<object, JSX.Element>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Solid streaming', description: 'Loading on a streamed Solid Page.' }),
	render: (props) => (
		<div class="page" data-testid="page-streaming-solid">
			<h1 class="page-title">Solid streaming</h1>
			<section class="page-section">
				<h2 class="section-title">In the first bytes</h2>
				<div class="card" data-testid="stream-shell">
					<SolidCounter />
				</div>
			</section>
			<section class="page-section">
				<h2 class="section-title">A slow part with a live counter</h2>
				<p class="page-lead">
					<code>{'<Loading>'}</code> shows its fallback until the async computation is ready.
				</p>
				<Loading
					fallback={
						<p class="card animate-pulse text-muted" data-testid="stream-timetable-fallback">
							Loading the timetable
						</p>
					}
				>
					<Timetable query={props.query} />
				</Loading>
			</section>
			<section class="page-section">
				<h2 class="section-title">A part that fails on purpose</h2>
				<p class="page-lead">
					This part always throws, to show the fallback of <code>{'<Errored>'}</code>. “Seats are unavailable”
					is the expected result.
				</p>
				<Errored fallback={SeatsUnavailable}>
					<Loading
						fallback={
							<p class="card animate-pulse text-muted" data-testid="stream-seats-fallback">
								Loading the seats
							</p>
						}
					>
						<Seats query={props.query} />
					</Loading>
				</Errored>
			</section>
		</div>
	),
});
