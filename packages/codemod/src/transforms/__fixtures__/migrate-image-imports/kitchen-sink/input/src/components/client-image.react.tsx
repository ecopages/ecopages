/** @jsxImportSource react */
import { EcoImage } from '@ecopages/image-processor/component/react';
import { kitaKamakuraPng } from 'ecopages:images';
import { useState, type ReactNode } from 'react';

/** An image that no server HTML holds: React renders `EcoImage` in the browser after a click. */
export function ClientImage(): ReactNode {
	const [isShown, setIsShown] = useState(false);
	return isShown ? (
		<EcoImage {...kitaKamakuraPng} alt="Kita Kamakura from the browser" layout="constrained" width={420} />
	) : (
		<button type="button" className="button" onClick={() => setIsShown(true)}>
			Show the image
		</button>
	);
}
