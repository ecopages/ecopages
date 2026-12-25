import { createMemo, Errored, For, Loading } from 'solid-js';
import { loadComments } from '@/data/comments';
import './comments.css';

function CommentList(props: { slug: string }) {
	const comments = createMemo(() => loadComments(props.slug));
	return (
		<ul class="comments__list">
			<For each={comments()} fallback={<li>No comments yet.</li>}>
				{(comment) => (
					<li class="comments__item">
						<p class="comments__author">{comment.author}</p>
						<p>{comment.text}</p>
					</li>
				)}
			</For>
		</ul>
	);
}

/** The comments of a post. A streamed Page sends the fallback at once and the comments when they are ready. */
export function Comments(props: { slug: string }) {
	return (
		<section class="comments" aria-labelledby="comments-title">
			<h2 id="comments-title">Comments</h2>
			<Errored fallback={<p>The comments are unavailable.</p>}>
				<Loading fallback={<p class="comments__fallback">Loading the comments</p>}>
					<CommentList slug={props.slug} />
				</Loading>
			</Errored>
		</section>
	);
}
