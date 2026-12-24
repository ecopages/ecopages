import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import { CHAT_MESSAGES } from '@/handlers/ws-chat-room';
import { getPageTestId } from '@/data/primary-links';

export default eco.page({
	dependencies: {
		scripts: [
			{
				src: './ws-chat.script.ts',
				attributes: {
					'data-eco-rerun': 'true',
				},
			},
		],
		stylesheets: ['./ws-chat.css'],
	},
	layout: BaseLayout,
	metadata: () => ({
		title: 'WS Chat lab',
		description: 'Ephemeral mini-chat demonstrating WebSocket injection via app.websocket().',
	}),
	render: () => {
		const seedMessages = CHAT_MESSAGES;

		return (
			<div class="chat-lab page" data-testid={getPageTestId('/ws-chat')}>
				<header class="page-header">
					<h1 class="page-title">WebSocket chat</h1>
					<p class="page-lead">
						A handler from <code>defineWebSocket()</code>, registered with <code>app.websocket()</code>,
						serves every room at <code>/ws/chat/:roomId</code>. Open a second tab to see messages arrive in
						both.
					</p>
				</header>

				<section class="chat-lab__workspace">
					<div class="chat-lab__sidebar">
						<p class="chat-lab__panel-label">Connection</p>
						<div class="chat-lab__status-row">
							<span class="chat-lab__status-dot" data-chat-status-dot />
							<span class="chat-lab__status-text" data-chat-status>
								Connecting…
							</span>
						</div>
						<label class="chat-lab__panel-label" for="chat-username">
							Your username
						</label>
						<input
							id="chat-username"
							class="chat-lab__input"
							type="text"
							placeholder="anonymous"
							maxlength={32}
							data-chat-username
						/>
					</div>

					<div class="chat-lab__main">
						<div
							class="chat-lab__messages"
							data-chat-messages
							aria-live="polite"
							aria-label="Chat messages"
						>
							{seedMessages.map((m) => (
								<div class="chat-lab__message" data-message-id={m.id}>
									<span class="chat-lab__message-user">{m.username}</span>
									<span class="chat-lab__message-text">{m.text}</span>
								</div>
							))}
						</div>

						<form class="chat-lab__compose" data-chat-form>
							<input
								id="chat-input"
								aria-label="Message"
								class="chat-lab__input chat-lab__input--grow"
								type="text"
								placeholder="Type a message…"
								maxlength={280}
								autocomplete="off"
								data-chat-input
							/>
							<button id="chat-send" type="button" class="chat-lab__send-btn" data-chat-send>
								Send
							</button>
						</form>
					</div>
				</section>
			</div>
		);
	},
});
