// The Browser pane: the session's browser as everyone in the session sees it, with its tabs, address and tools above
// the live page and who is acting below it.

import { Button, IconButton, Input, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowBackIcon,
	CheckIcon,
	ChevronRightIcon,
	CloseSmallIcon,
	DrawIcon,
	ErrorLine,
	ImageIcon,
	KeyboardIcon,
	Menu,
	MoreHorizIcon,
	NotAvailable,
	PublicIcon,
	RefreshIcon,
	StopCircleIcon,
	useMessages,
	useNarrowViewport,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { addressOf } from "./address-text.ts";
import styles from "./browser-pane.module.css";
import { messages } from "./messages.ts";
import { usePageInput } from "./page-input.ts";
import { Recorder, videoType } from "./recorder.ts";
import { useView, type View } from "./use-view.ts";
import type { BrowserState } from "./wire.ts";

export function BrowserPaneView({ session }: SidePartProps<string | undefined>) {
	return <SessionPane key={session} session={session} />;
}

function SessionPane({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const canvas = useRef<HTMLCanvasElement>(null);
	const box = useRef<HTMLElement>(null);
	const sink = useRef<HTMLTextAreaElement>(null);
	const address = useRef<HTMLInputElement>(null);
	const [picking, setPicking] = useState(false);
	const recording = useRecording(canvas);
	const view = useView(session, canvas, box, recording.drawn);
	const { state, acts, send, added } = view;
	const stage = useRef<HTMLDivElement>(null);
	const fitted = useFitted(stage, state);
	const live = state?.active != null;
	const leave = useCallback(() => address.current?.focus(), []);
	const cancelPick = useCallback(() => setPicking(false), []);
	usePageInput({ canvas, sink, on: acts && live, picking, send, leave, cancelPick });
	// One pick, then the page is itself again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs at each pick.
	useEffect(() => setPicking(false), [added]);
	const pick = () => {
		setPicking(!picking);
		// Its Escape is heard there.
		sink.current?.focus({ preventScroll: true });
	};
	const shown = view.drawn && live;
	return (
		<section className={styles.pane} data-browser-pane="" ref={box}>
			{view.refused ? (
				<NotAvailable />
			) : state === undefined ? (
				<Text className={styles.faded}>{t("connecting")}</Text>
			) : (
				<>
					{state.tabs.length > 0 ? <Tabs acts={acts} send={send} state={state} /> : null}
					{acts ? (
						<Toolbar
							address={address}
							onKeyboard={() => sink.current?.focus()}
							onPick={pick}
							picking={picking}
							view={view}
						>
							<MoreMenu recording={recording} view={view} />
						</Toolbar>
					) : null}
					<Problem view={view} />
				</>
			)}
			<div className={styles.stage} ref={stage}>
				{live || state === undefined ? null : <Empty acts={acts} />}
				<div className={styles.page} data-picking={picking ? "" : undefined} hidden={!shown} style={fitted}>
					<canvas
						aria-label={t("page")}
						className={styles.canvas}
						data-browser-page=""
						data-height={state?.height}
						data-width={state?.width}
						ref={canvas}
						role="img"
					/>
					{picking && view.probed !== undefined && state !== undefined ? (
						<Outline box={view.probed} state={state} />
					) : null}
					<textarea
						aria-label={t("page")}
						autoCapitalize="off"
						autoComplete="off"
						autoCorrect="off"
						className={styles.sink}
						data-browser-sink=""
						ref={sink}
						spellCheck={false}
						tabIndex={shown && acts ? 0 : -1}
					/>
				</div>
				{view.options === undefined ? null : <Options options={view.options} view={view} />}
			</div>
			{state === undefined || view.refused || !live ? null : (
				<Footer picking={picking} recording={recording} view={view} />
			)}
		</section>
	);
}

/** The page's size on screen: whole in its stage, never larger than it is. Measured: container units stay 0 here. */
function useFitted(stage: { readonly current: HTMLElement | null }, state: BrowserState | undefined): CSSProperties {
	const [room, setRoom] = useState({ width: 0, height: 0 });
	useEffect(() => {
		if (stage.current === null) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry !== undefined) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height });
		});
		observer.observe(stage.current);
		return () => observer.disconnect();
	}, [stage]);
	const { width, height } = state ?? { width: 16, height: 10 };
	const scale = Math.min(1, room.width / width, room.height / height);
	return { inlineSize: width * scale, blockSize: height * scale };
}

function Tabs({ state, acts, send }: { readonly state: BrowserState } & Pick<View, "acts" | "send">) {
	const { t } = useMessages(messages);
	return (
		<nav aria-label={t("tabs")} className={styles.tabs}>
			{state.tabs.map(({ id, title, url }) => {
				const name = title || (url === "about:blank" ? t("emptyTab") : url);
				const current = id === state.active;
				return (
					<span className={styles.tab} data-current={current ? "" : undefined} key={id}>
						<button
							aria-current={current ? "page" : undefined}
							className={styles.tabName}
							data-browser-tab={id}
							disabled={!acts}
							onClick={() => send({ type: "show", tab: id })}
							title={url}
							type="button"
						>
							{name}
						</button>
						{acts ? (
							<IconButton
								aria-label={t("closeTab", name)}
								hierarchy="tertiary"
								onClick={() => send({ type: "close", tab: id })}
							>
								<CloseSmallIcon />
							</IconButton>
						) : null}
					</span>
				);
			})}
			{acts ? (
				<Tool label={t("newTab")} onClick={() => send({ type: "open" })}>
					<AddIcon />
				</Tool>
			) : null}
		</nav>
	);
}

type ToolbarProps = {
	readonly view: View;
	readonly address: { current: HTMLInputElement | null };
	readonly picking: boolean;
	readonly onPick: () => void;
	readonly onKeyboard: () => void;
	readonly children: ReactNode;
};

function Toolbar({ view, address, picking, onPick, onKeyboard, children }: ToolbarProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const { send } = view;
	const state = view.state!;
	const live = state.active !== null;
	return (
		<div className={styles.toolbar} data-narrow={narrow ? "" : undefined}>
			<Tool disabled={!live} label={t("back")} onClick={() => send({ type: "move", to: "back" })}>
				<ArrowBackIcon />
			</Tool>
			{narrow ? null : (
				<Tool disabled={!live} label={t("forward")} onClick={() => send({ type: "move", to: "forward" })}>
					<ChevronRightIcon />
				</Tool>
			)}
			<Tool
				disabled={!live}
				label={t(state.loading ? "stop" : "reload")}
				onClick={() => send({ type: "move", to: state.loading ? "stop" : "reload" })}
			>
				{state.loading ? <CloseSmallIcon /> : <RefreshIcon />}
			</Tool>
			<Address address={address} view={view} />
			<Tool disabled={!live} label={t("pick")} on={picking} onClick={onPick}>
				<DrawIcon />
			</Tool>
			{narrow ? (
				<Tool disabled={!live} label={t("keyboard")} onClick={onKeyboard}>
					<KeyboardIcon />
				</Tool>
			) : null}
			{children}
		</div>
	);
}

/** The address: what the page's is, until the person writes another. */
function Address({ view, address }: Pick<ToolbarProps, "view" | "address">) {
	const { t } = useMessages(messages);
	const { state, send } = view;
	const tab = state?.tabs.find(({ id }) => id === state.active);
	const at = tab === undefined || tab.url === "about:blank" ? "" : tab.url;
	const [typed, setTyped] = useState<string>();
	const [bad, setBad] = useState(false);
	return (
		<form
			className={styles.address}
			onSubmit={(event) => {
				event.preventDefault();
				const url = addressOf(typed ?? at);
				setBad(url === undefined);
				if (url === undefined) return;
				view.forget("why");
				send(tab === undefined ? { type: "open", url } : { type: "go", url });
				setTyped(undefined);
				address.current?.blur();
			}}
		>
			<Input
				aria-invalid={bad || undefined}
				aria-label={t("address")}
				autoCapitalize="off"
				autoComplete="off"
				autoCorrect="off"
				data-browser-address=""
				inputMode="url"
				maxLength={4_000}
				onBlur={() => {
					if (typed === at || typed === "") setTyped(undefined);
				}}
				onChange={(event) => {
					setTyped(event.currentTarget.value);
					setBad(false);
				}}
				// After the press, which would put the caret where it was.
				onClick={(event) => {
					const { selectionStart, selectionEnd } = event.currentTarget;
					if (typed === undefined && selectionStart === selectionEnd) event.currentTarget.select();
				}}
				onKeyDown={(event) => {
					if (event.key === "Escape") setTyped(undefined);
				}}
				placeholder={t("addressHint")}
				ref={address}
				spellCheck={false}
				title={bad ? t("noAddress") : undefined}
				value={typed ?? at}
			/>
		</form>
	);
}

function MoreMenu({ view, recording }: { readonly view: View; readonly recording: Recording }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const state = view.state!;
	const live = state.active !== null;
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={<IconButton aria-label={t("more")} data-browser-more="" density="default" hierarchy="tertiary" />}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						<Menu.Item
							data-browser-shot=""
							disabled={!live}
							icon={<ImageIcon />}
							onClick={() => view.send({ type: "shot" })}
						>
							{t("shot")}
						</Menu.Item>
						<Menu.Item
							data-browser-record=""
							disabled={!live || !view.drawn || !recording.can}
							icon={<StopCircleIcon />}
							onClick={recording.toggle}
							title={recording.can ? undefined : t("noRecording")}
						>
							{t(recording.since === undefined ? "record" : "stopRecording")}
						</Menu.Item>
						<Menu.Item
							disabled={!live}
							icon={<ChevronRightIcon />}
							onClick={() => view.send({ type: "move", to: "forward" })}
						>
							{t("forward")}
						</Menu.Item>
						<Menu.Separator />
						<Menu.Group>
							<Menu.GroupLabel>{t("viewport")}</Menu.GroupLabel>
							{(["desktop", "tablet", "phone"] as const).map((viewport) => (
								<Menu.Item
									data-browser-viewport={viewport}
									disabled={!live}
									icon={state.viewport === viewport ? <CheckIcon /> : <span />}
									key={viewport}
									onClick={() => view.send({ type: "viewport", viewport })}
								>
									{t(viewport)}
								</Menu.Item>
							))}
						</Menu.Group>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function Problem({ view }: { readonly view: View }) {
	const { t } = useMessages(messages);
	const problem = view.state?.problem ?? null;
	return (
		<>
			<ErrorLine text={view.why} />
			<ErrorLine text={problem === null || view.why !== undefined ? undefined : t(problem)} />
		</>
	);
}

function Empty({ acts }: { readonly acts: boolean }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.empty} data-browser-empty="">
			<PublicIcon aria-hidden />
			<Text>{t(acts ? "empty" : "emptyWatching")}</Text>
		</div>
	);
}

/** Where the picker points, over the page. */
function Outline({ box, state }: { readonly box: NonNullable<View["probed"]>; readonly state: BrowserState }) {
	const share = (value: number, of: number) => `${(value / of) * 100}%`;
	return (
		<div
			aria-hidden
			className={styles.outline}
			style={{
				insetInlineStart: share(box.x, state.width),
				insetBlockStart: share(box.y, state.height),
				inlineSize: share(box.width, state.width),
				blockSize: share(box.height, state.height),
			}}
		/>
	);
}

/** A page's drop-down, whose own list the picture can't show. */
function Options({ options, view }: { readonly options: NonNullable<View["options"]>; readonly view: View }) {
	const { t } = useMessages(messages);
	const close = () => view.forget("options");
	return (
		<div
			aria-label={t("options")}
			className={styles.options}
			data-browser-options=""
			onKeyDown={(event) => {
				if (event.key === "Escape") close();
			}}
			role="dialog"
		>
			{options.map(({ label, chosen, off }, index) => (
				<Button
					autoFocus={chosen}
					disabled={off}
					hierarchy={chosen ? "secondary" : "tertiary"}
					// biome-ignore lint/suspicious/noArrayIndexKey: the page's list as it was; its index is what is chosen.
					key={index}
					onClick={() => {
						view.send({ type: "choose", index });
						close();
					}}
				>
					{label || "–"}
				</Button>
			))}
			<Button hierarchy="tertiary" onClick={close}>
				{t("cancel")}
			</Button>
		</div>
	);
}

function Footer({
	view,
	picking,
	recording,
}: {
	readonly view: View;
	readonly picking: boolean;
	readonly recording: Recording;
}) {
	const { t } = useMessages(messages);
	const { control } = view.state!;
	const said = !view.acts
		? control === "taken"
			? t("takenByOther")
			: t("watching")
		: picking
			? t("pickHint")
			: view.added > 0 && control === "free"
				? t("added")
				: t(control);
	return (
		<div className={styles.footer} title={view.acts ? undefined : t("watchingWhy")}>
			<Text className={styles.said} data-browser-said="" role="status">
				{said}
			</Text>
			{recording.since === undefined ? null : (
				<Button
					data-browser-stop=""
					density="compact"
					hierarchy="tertiary"
					onClick={recording.toggle}
					semantic="negative"
				>
					{t("recording", clock(recording.seconds))}
				</Button>
			)}
			{view.acts ? (
				<Button
					data-browser-control=""
					density="compact"
					hierarchy={control === "taken" ? "secondary" : "tertiary"}
					onClick={() => view.send({ type: "control", take: control !== "taken" })}
				>
					{t(control === "taken" ? "giveBack" : "takeControl")}
				</Button>
			) : null}
		</div>
	);
}

type Recording = {
	readonly can: boolean;
	readonly since: number | undefined;
	readonly seconds: number;
	readonly toggle: () => void;
	readonly drawn: () => void;
};

/** Recording what the pane shows; leaving the pane saves it. */
function useRecording(canvas: { readonly current: HTMLCanvasElement | null }): Recording {
	const recorder = useRef<Recorder>(undefined);
	const [since, setSince] = useState<number>();
	const [now, setNow] = useState(0);
	useEffect(() => {
		if (since === undefined) return;
		const timer = setInterval(() => setNow(Date.now()), 1_000);
		return () => clearInterval(timer);
	}, [since]);
	useEffect(() => () => recorder.current?.stop(), []);
	const type = videoType();
	const toggle = useCallback(() => {
		if (recorder.current !== undefined) {
			recorder.current.stop();
			return;
		}
		if (canvas.current === null || type === undefined) return;
		recorder.current = new Recorder(canvas.current, type, () => {
			recorder.current = undefined;
			setSince(undefined);
		});
		setNow(Date.now());
		setSince(Date.now());
	}, [canvas, type]);
	const drawn = useCallback(() => {
		if (canvas.current !== null) recorder.current?.draw(canvas.current);
	}, [canvas]);
	const seconds = since === undefined ? 0 : Math.max(0, Math.floor((now - since) / 1_000));
	return { can: type !== undefined, since, seconds, toggle, drawn };
}

function clock(seconds: number): string {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type ToolProps = {
	readonly label: string;
	readonly children: ReactNode;
	readonly onClick: () => void;
	readonly disabled?: boolean;
	readonly on?: boolean;
};

function Tool({ label, children, onClick, disabled, on }: ToolProps) {
	return (
		<IconButton
			aria-label={label}
			aria-pressed={on}
			density="default"
			disabled={disabled}
			hierarchy={on === true ? "secondary" : "tertiary"}
			onClick={onClick}
			title={label}
		>
			{children}
		</IconButton>
	);
}
