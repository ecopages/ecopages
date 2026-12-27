/** @jsxImportSource @solidjs/web */
import { Counter } from './counter.solid.tsx';

/** Loaded with `lazy`, so a default export. */
export default function LatePanel(props: { name?: string }) {
	return <Counter name={props.name ?? 'lazy-counter'} />;
}
