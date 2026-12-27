import { Suspense } from 'react';
import { LateLines, LateOuter } from '../parts/late-lines';

export function LateParts() {
	return (
		<>
			<h1>Late lines</h1>
			<LateLines name="first" ms={20} />
			<LateLines name="second" ms={60} />
			<LateOuter />
			<Suspense fallback={<p>Waiting</p>}>
				<LateLines name="suspense" ms={120} />
				<LateLines name="twin" ms={10} />
			</Suspense>
			<LateLines name="twin" ms={10} />
		</>
	);
}
