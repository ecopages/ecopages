import { eco } from '@ecopages/core';

export default eco.html({
	render: ({ children, metadata, headContent }) => (
		<html lang="en">
			<head>
				<meta charset="UTF-8" />
				<title>{metadata.title}</title>
				{headContent as 'safe'}
			</head>
			<body>{children as 'safe'}</body>
		</html>
	),
});
