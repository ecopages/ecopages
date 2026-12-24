import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** The installed components at work: each control says below what it did. */
export function ComponentSamples() {
	const [message, setMessage] = useState('Type an address or press a button.');

	return (
		<>
			<form
				className="flex flex-col gap-3 sm:flex-row"
				onSubmit={(event) => {
					event.preventDefault();
					setMessage(`Continue with ${new FormData(event.currentTarget).get('email')}.`);
				}}
			>
				<Input type="email" name="email" placeholder="name@example.com" aria-label="Email" required />
				<Button type="submit">Continue</Button>
			</form>
			<div className="flex flex-wrap items-center gap-2">
				{(['secondary', 'outline', 'ghost'] as const).map((variant) => (
					<Button key={variant} variant={variant} onPress={() => setMessage(`You pressed ${variant}.`)}>
						<span className="capitalize">{variant}</span>
					</Button>
				))}
			</div>
			<p role="status" className="text-sm text-muted-foreground">
				{message}
			</p>
		</>
	);
}
