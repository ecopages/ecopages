/** @jsxImportSource @solidjs/web */
import { lazy } from 'solid-js';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import { UsesContext } from '../layouts/routed.layout.solid.tsx';
import { Counter } from './counter.solid.tsx';
import { Late } from './late.solid.tsx';
import { LitCounter } from './lit-counter.lit.tsx';
import { ReactCounter } from './react-counter.react.tsx';

const LazyPanel = lazy(() => import('./nested-panel.solid.tsx'));

/** What each routed Page shows: its own state, the context of the Layout, islands, `lazy` code and a `<Loading>`. */
export function RoutedContent(props: { name: string; gate?: string | string[] }) {
	return (
		<article data-testid={`page-${props.name}`}>
			<UsesContext name={props.name} />
			<Counter name={`count-${props.name}`} />
			<EcoEmbed component={ReactCounter} props={{ name: `react-${props.name}` }} />
			<EcoEmbed component={LitCounter} props={{ name: `lit-${props.name}` }} />
			<LazyPanel name={`lazy-${props.name}`} />
			<Late name={`late-${props.name}`} gate={props.gate}>
				<Counter name={`late-count-${props.name}`} />
			</Late>
		</article>
	);
}
