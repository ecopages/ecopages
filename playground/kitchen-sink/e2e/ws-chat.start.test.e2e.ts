import { expect, test } from '../../../e2e/app-fixture.ts';
import { sendChatMessage, waitForChatConnected } from './ws-chat-page';

test('a built app under `ecopages start` broadcasts a chat message to everyone in the room', async ({
	context,
	page: sender,
}) => {
	const receiver = await context.newPage();
	const roomPath = `/ws-chat/?room=${crypto.randomUUID()}`;
	for (const page of [sender, receiver]) {
		await page.goto(roomPath);
		await waitForChatConnected(page);
	}

	await sendChatMessage(sender, 'Hello from a built app');

	for (const page of [sender, receiver]) {
		await expect(
			page.locator('[data-chat-messages] .chat-lab__message-text').filter({ hasText: 'Hello from a built app' }),
		).toHaveCount(1);
	}
});
