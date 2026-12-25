import {
	Component,
	createContext,
	createElement,
	createRef,
	forwardRef,
	lazy,
	memo,
	Suspense,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
	type ComponentProps,
	type ComponentType,
	type ReactNode,
} from 'react';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { renderToPipeableStream, renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markClientReference } from './client-reference.ts';
import { inspectPart, inspectServerParts } from './inspect-part.ts';

const identity = { id: 'part', name: 'Report', file: 'src/report.tsx' };
const handlers = { onClick: () => undefined };
const PackageButton = (props: ComponentProps<'button'>) => <button {...props} {...handlers} />;
const render = (node: ReactNode) => renderToString(inspectPart(node, identity));

afterEach(() => {
	inspectServerParts('refuse');
	vi.restoreAllMocks();
});

describe('inspectPart', () => {
	it('gives the HTML ordinary React gives', () => {
		const Row = ({ id }: { id: number }) => <li>{id}</li>;
		const node = (
			<ul className="rows">
				{[1, 2].map((id) => (
					<Row key={id} id={id} />
				))}
				<>
					<Suspense fallback={<i>wait</i>}>text {3}</Suspense>
				</>
			</ul>
		);
		expect(render(node)).toBe(renderToString(node));
	});

	const Wrapped = memo(forwardRef<HTMLButtonElement>((_props, ref) => <button ref={ref} {...handlers} />));
	Wrapped.displayName = 'Wrapped';
	it.each<[string, ReactNode, RegExp]>([
		['spread props', <p {...handlers}>x</p>, /^Report uses onClick on <p>/],
		[
			'a component of a package',
			<div>
				<PackageButton />
			</div>,
			/^PackageButton uses onClick on <button>/,
		],
		['a memo of a forwardRef', <Wrapped />, /^Wrapped uses onClick on <button>/],
		['a form action', <form {...{ action: () => undefined }} />, /^Report uses action on <form>/],
	])('refuses %s, with the component, the part and its file', (_name, node, message) => {
		expect(() => render(node)).toThrow(message);
		expect(() => render(node)).toThrow('(Report in src/report.tsx)');
	});

	const Theme = createContext('light');
	const useClock = () => {
		const [time, setTime] = useState(0);
		useEffect(() => void setInterval(() => setTime(Date.now()), 1000));
		return time;
	};
	class Panel extends Component {
		override render() {
			return <button {...handlers} />;
		}
	}
	it.each<[string, () => ReactNode, RegExp]>([
		['state with an effect and no handler', () => useState(0)[0], /^Case uses useState\(\)/],
		['a custom hook', () => useClock(), /^Case uses useState\(\)/],
		['an effect alone', () => void useEffect(() => undefined), /^Case uses useEffect\(\)/],
		['a ref', () => <i ref={useRef(null)} />, /^Case uses useRef\(\)/],
		['a created ref', () => <i ref={createRef<HTMLElement>()} />, /^Case uses ref on <i>/],
		['a callback ref', () => <i ref={() => undefined} />, /^Case uses ref on <i>/],
		['a context it reads', () => useContext(Theme), /^Case uses useContext\(\)/],
		['a context it provides', () => <Theme value="dark">x</Theme>, /^Case uses a context/],
		[
			'a store',
			() =>
				useSyncExternalStore(
					() => () => undefined,
					() => 1,
					() => 1,
				),
			/^Case uses useSyncExternalStore\(\)/,
		],
		['a class', () => <Panel />, /^Panel uses a class/],
	])('refuses %s', (_name, Case, message) => {
		expect(() => render(createElement(Object.assign(Case, { displayName: 'Case' })))).toThrow(message);
	});

	it('refuses a branch when a request takes it, and a component that arrives late', async () => {
		const Branch = ({ on }: { on: boolean }) => <button {...(on ? handlers : {})} />;
		expect(render(<Branch on={false} />)).toBe('<button></button>');
		expect(() => render(<Branch on />)).toThrow(/^Branch uses onClick on <button>/);

		const renderLate = (load: () => Promise<{ default: ComponentType }>) =>
			new Promise<string>((resolve, reject) => {
				const stream = renderToPipeableStream(inspectPart(createElement(lazy(load)), identity), {
					onAllReady: () => resolve(text(stream.pipe(new PassThrough()))),
					onError: reject,
				});
			});
		expect(await renderLate(async () => ({ default: () => <p>late</p> }))).toContain('<p>late</p>');
		await expect(renderLate(async () => ({ default: PackageButton }))).rejects.toThrow(
			/^PackageButton uses onClick/,
		);
	});

	it('gives React its hooks back after each component', () => {
		const Counted = markClientReference(() => <b>{useMemo(() => useIdText, [])}</b>, 'module', 'Counted');
		const useIdText = 'kept';
		const Server = () => <Counted />;
		const Plain = () => <u>{useId() ? 'id' : ''}</u>;
		expect(
			renderToString(
				<>
					{inspectPart(<Server />, identity)}
					<Plain />
				</>,
			),
		).toBe('<b>kept</b><u>id</u>');
	});

	it('leaves a client component alone, since it runs in the browser too', () => {
		const Client = markClientReference(() => <button {...handlers} />, 'module', 'Client');
		expect(render(createElement(Client))).toBe('<button></button>');
	});

	it('logs each error once on a production server and still sends the page', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		inspectServerParts('log');
		const LoggedButton = () => <button {...handlers}>{useState(1)[0]}</button>;
		expect(render(<LoggedButton />)).toBe('<button>1</button>');
		render(<LoggedButton />);
		expect(log).toHaveBeenCalledTimes(2);
		expect(log.mock.calls[1].join(' ')).toMatch(
			/does nothing in the browser\. LoggedButton uses onClick on <button>.*Make the component that needs it an island: .*island: true.*\(Report in src\/report\.tsx\)/,
		);
	});
});
