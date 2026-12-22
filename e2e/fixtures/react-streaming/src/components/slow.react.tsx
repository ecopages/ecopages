/** @jsxImportSource react */
import { Suspense, use, type ReactNode } from 'react';

export function Ready({ after, children }: { after: Promise<unknown>; children?: ReactNode }) {
	use(after);
	return children;
}

type SlowProps = {
	name: string;
	after: Promise<unknown>;
	/** Content of the boundary that does not wait. */
	early?: ReactNode;
	children?: ReactNode;
};

/** Shows `Loading <name>` until `after` settles. */
export function Slow({ name, after, early, children }: SlowProps) {
	return (
		<Suspense fallback={<p data-testid={`${name}-fallback`}>Loading {name}</p>}>
			{early}
			<Ready after={after}>{children}</Ready>
		</Suspense>
	);
}
