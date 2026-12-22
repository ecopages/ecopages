/** @jsxImportSource react */
import { useEffect, useId, useRef } from 'react';

/**
 * Shows the id the server generated, and the one React generated in the browser in `data-browser-id`.
 *
 * @remarks
 * In production React keeps a server attribute that differs, with no warning, so `id` alone cannot show a mismatch.
 */
export function GeneratedId({ name }: { name: string }) {
	const id = useId();
	const element = useRef<HTMLElement>(null);
	useEffect(() => {
		element.current?.setAttribute('data-browser-id', id);
	}, [id]);
	return (
		<i id={id} data-generated-id={name} ref={element}>
			{name}
		</i>
	);
}
