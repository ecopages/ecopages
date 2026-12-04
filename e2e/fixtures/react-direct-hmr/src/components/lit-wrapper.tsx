import { LitCounter } from '@/components/lit-counter.lit';

export function LitWrapper() {
	return (
		<div data-testid="wrapped">
			<LitCounter count={1} />
		</div>
	);
}
