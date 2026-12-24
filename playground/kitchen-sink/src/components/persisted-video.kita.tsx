/**
 * The video both persisted-video pages show; the key is what lets the router keep the element.
 *
 * @remarks
 * `persisted-video.webm` was made for this page: Chromium recorded a dot moving over a canvas, so no third party holds
 * rights to it.
 */
export function PersistedVideo({ class: className }: { class?: string }) {
	return (
		<video
			data-eco-persist="kitchen-sink-video"
			data-testid="persisted-video"
			src="/persisted-video.webm"
			class={`aspect-video rounded-xl ${className ?? ''}`}
			aria-label="A dot that moves across the frame"
			autoplay
			muted
			loop
			playsinline
			controls
		/>
	);
}
