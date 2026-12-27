import type { JSX } from '@solidjs/web';

type IconProps = { size?: number };

function Icon(props: IconProps & { children: JSX.Element }) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width={props.size ?? 24}
			height={props.size ?? 24}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			{props.children}
		</svg>
	);
}

export const Moon = (props: IconProps) => (
	<Icon size={props.size}>
		<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
	</Icon>
);

export const Sun = (props: IconProps) => (
	<Icon size={props.size}>
		<circle cx="12" cy="12" r="4" />
		<path d="M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
	</Icon>
);

export const Monitor = (props: IconProps) => (
	<Icon size={props.size}>
		<rect width="20" height="14" x="2" y="3" rx="2" />
		<path d="M8 21h8m-4-4v4" />
	</Icon>
);
