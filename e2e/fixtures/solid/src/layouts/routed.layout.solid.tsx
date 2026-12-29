/** @jsxImportSource @solidjs/web */
import { eco, type LayoutProps } from '@ecopages/core';
import { useRouter } from '@ecopages/solid/router';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, onCleanup, Show, useContext } from 'solid-js';
import { Counter } from '../components/counter.solid.tsx';

const Shared = createContext<{ count: () => number; add: () => void }>({ count: () => -1, add: () => {} });

/** Reads the context of {@link Outer}, and records in `cleanups` when it goes away. */
export function UsesContext(props: { name: string }) {
	const shared = useContext(Shared);
	onCleanup(() => {
		if (typeof window === 'undefined') return;
		const scope = window as unknown as { cleanups?: string[] };
		(scope.cleanups ??= []).push(props.name);
	});
	return (
		<button type="button" data-testid={`context-${props.name}`} onClick={() => shared.add()}>
			{props.name} sees {shared.count()}
		</button>
	);
}

export const Outer = eco.layout<JSX.Element, LayoutProps<JSX.Element> & { title?: string }>({
	render: (props) => {
		const [count, setCount] = createSignal(0);
		const [shown, setShown] = createSignal(true);
		const router = useRouter();
		return (
			<Shared value={{ count, add: () => setCount(count() + 1) }}>
				<header>
					<h1 data-testid="title">{props.title}</h1>
					<input data-testid="field" />
					<Counter name="outer" />
					<nav>
						<a href="/routed/a/">a</a>
						<a href="/routed/b/">b</a>
						<a href="/routed/c/">c</a>
						<a href="/routed/aside/">aside</a>
						<a href="/routed/failing/">failing</a>
						<a href="/routed/lazy-script/">lazy script</a>
						<a href="/routed/react/">react</a>
						<a href="/finished/">finished</a>
						<a href="/plain/">plain</a>
						<a href="/routed/b/" data-eco-reload>
							reload b
						</a>
					</nav>
					<button type="button" data-testid="go" onClick={() => void router.navigate('/routed/b/')}>
						Go to b
					</button>
					<button
						type="button"
						data-testid="replace"
						onClick={() => void router.navigate('/routed/c/', { replace: true })}
					>
						Replace by c
					</button>
					<p data-testid="navigating">{router.isNavigating() ? 'navigating' : 'idle'}</p>
				</header>
				<button type="button" data-testid="hide" onClick={() => setShown(!shown())}>
					Hide
				</button>
				<Show when={shown()}>{props.children}</Show>
				<footer data-testid="outer-count">{count()}</footer>
			</Shared>
		);
	},
});

export const Inner = eco.layout<JSX.Element, LayoutProps<JSX.Element> & { note?: string; aside?: boolean }>({
	render: (props) => (
		<section>
			<p data-testid="note">{props.note}</p>
			<Counter name="inner" />
			<Show when={props.aside} fallback={props.children}>
				<aside>{props.children}</aside>
			</Show>
		</section>
	),
});
