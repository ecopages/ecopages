import { applyPartial } from '@ecopages/core/client';

const target = document.querySelector<HTMLElement>('[data-testid="partial-target"]')!;
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-load-partial]')) {
	button.addEventListener('click', async () => {
		await applyPartial(target, await fetch(button.dataset.loadPartial!));
		target.setAttribute('data-loaded-partial', button.dataset.loadPartial!);
	});
}
