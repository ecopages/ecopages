import { useState } from 'react';

/** The two sample buttons, which say which one was pressed. */
export function DemoButtons() {
	const [pressed, setPressed] = useState<string>();

	return (
		<>
			<button
				type="button"
				onClick={() => setPressed('Primary')}
				className="px-4 py-2 bg-primary-800 hover:bg-primary-900 active:bg-primary-950 text-white rounded-md transition-colors shadow-sm font-medium"
			>
				Primary Button
			</button>
			<button
				type="button"
				onClick={() => setPressed('Secondary')}
				className="px-4 py-2 border border-surface-300 dark:border-surface-700 hover:border-primary-500 dark:hover:border-primary-500 text-surface-700 dark:text-surface-300 hover:text-primary-800 dark:hover:text-primary-400 rounded-md transition-colors bg-white dark:bg-transparent font-medium"
			>
				Secondary Button
			</button>
			<span role="status" className="text-sm text-surface-600 dark:text-surface-400">
				{pressed ? `${pressed} pressed` : 'None pressed yet'}
			</span>
		</>
	);
}
