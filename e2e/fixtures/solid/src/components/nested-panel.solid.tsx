/** @jsxImportSource @solidjs/web */
import { Counter } from './counter.solid.tsx';

export default function NestedPanel(props: { name?: string }) {
	return <Counter name={props.name ?? 'nested-counter'} />;
}
