import { Component, type ReactNode } from 'react';

/** Shows the error of what is inside it, with a button that renders it again. */
export class TryAgain extends Component<{ children: ReactNode }, { problem?: string }> {
	override state: { problem?: string } = {};

	static getDerivedStateFromError(error: unknown) {
		return { problem: String(error) };
	}

	override render(): ReactNode {
		const { problem } = this.state;
		if (problem === undefined) return this.props.children;
		return (
			<p>
				<output data-testid="part-problem">{problem}</output>{' '}
				<button type="button" onClick={() => this.setState({ problem: undefined })}>
					Try again
				</button>
			</p>
		);
	}
}
