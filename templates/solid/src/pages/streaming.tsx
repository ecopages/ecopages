import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '@/components/counter';
import { LateCard } from '@/components/late-card';
import { loadForecast, loadTides } from '@/data/reports';
import { BaseLayout } from '@/layouts/base-layout';
import './index.css';
import './streaming.css';

export default eco.page<object, JSX.Element>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Streaming', description: 'A Page that sends its slow parts when they are ready.' }),
	render: () => (
		<div class="showcase">
			<div>
				<h1 class="section-title">Streaming</h1>
				<p class="section-desc">
					This text is sent at once. The forecast follows after one second and the tides after three. Run the{' '}
					<code>start</code> script and reload this page to watch it.
				</p>
			</div>
			<div class="showcase-grid">
				<LateCard title="Forecast" load={loadForecast}>
					<Counter />
				</LateCard>
				<LateCard title="Tides" load={loadTides} />
			</div>
		</div>
	),
});
