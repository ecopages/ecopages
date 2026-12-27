import { Stepper } from './stepper';

export type StockListProps = {
	product: { id: string; name: string; count: number; notes: string[] };
	control?: boolean;
};

/** The markup of `StockReport` as an ordinary component, which needs its data in the browser too. */
export function StockList({ product, control }: StockListProps) {
	return (
		<section className="stock-report" data-part={product.id}>
			<h2>
				{product.name}: {product.count} left
			</h2>
			{control ? <Stepper label="compare" /> : null}
			<ul>
				{product.notes.map((note) => (
					<li key={note}>{note}</li>
				))}
			</ul>
		</section>
	);
}
