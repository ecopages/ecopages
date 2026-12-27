'use client';

import './toggle.css';
import { createElement, useState } from 'react';

export const Toggle = () => {
	const [on, setOn] = useState(false);
	return createElement(
		'button',
		{ className: 'kit-toggle', 'data-testid': 'kit-toggle', onClick: () => setOn(!on) },
		on ? 'on' : 'off',
	);
};
