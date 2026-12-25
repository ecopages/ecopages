/** @jsxImportSource @ecopages/jsx */
import { customElement, prop, RadiantElement } from '@ecopages/radiant';

/** A button that counts its own clicks, above whatever children the element is given. */
@customElement('tally-box')
export class TallyBox extends RadiantElement<{ count: number }> {
	@prop({ type: Number, defaultValue: 0 }) declare count: number;

	override render() {
		return (
			<div>
				<button type="button" on:click={() => this.count++}>
					Tally {this.$.count}
				</button>
				{this.slotted}
			</div>
		);
	}
}
