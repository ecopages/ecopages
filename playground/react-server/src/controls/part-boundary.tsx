import { Component, type ReactNode } from 'react';

export class PartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override render(): ReactNode {
		if (!this.state.failed) return this.props.children;
		return (
			<button type="button" onClick={() => this.setState({ failed: false })}>
				Something went wrong. Try again
			</button>
		);
	}
}
