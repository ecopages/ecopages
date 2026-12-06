import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';

/**
 * Mounts a React root of its own outside the Page's, as a library with an imperative API does, and never unmounts
 * it.
 */
export function SecondRoot() {
	useEffect(() => {
		if (document.getElementById('second-root')) return;
		const container = document.createElement('div');
		container.id = 'second-root';
		document.documentElement.append(container);
		createRoot(container).render(<span data-testid="second-root">second root</span>);
	}, []);
	return null;
}
