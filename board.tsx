// The usage board: how much is left over all subscriptions, those that need a person, and every one with its limits.
import { Button, Chip, EmptyState, Heading, IconButton, Meter, Skeleton } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ErrorLine,
	RefreshIcon,
	SettingsIcon,
	type ThingViewProps,
	useAction,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import { type Account, type Health, NEEDS_YOU, type PoolKind, type SignInProvider, type Window } from "./contract.ts";
import { messages } from "./messages.ts";
import { type SignInAsked, SignInModal } from "./sign-in-modal.tsx";
import { dayAt, lengthOf, timeAt, useAgo, useNow } from "./time.ts";

/** Used this far, a meter warns; this far, it is as good as full. */
const WARN = 80;
const FULL = 95;

const SIGN_IN_PROVIDERS: readonly SignInProvider[] = ["claude", "codex"];

const TONE: { readonly [Each in Health]: "neutral" | "positive" | "warning" | "negative" } = {
	signIn: "negative",
	held: "negative",
	lapsed: "negative",
	limited: "warning",
	low: "warning",
	ok: "positive",
	off: "neutral",
};

const needsYou = ({ health }: Account) => NEEDS_YOU.includes(health);
const signsInHere = (provider: string): provider is SignInProvider =>
	(SIGN_IN_PROVIDERS as readonly string[]).includes(provider);

export function BoardScreen({ held, thing, workspace }: ThingViewProps<typeof PoolKind, ["url", "board"]>) {
	const { url, board } = held.data;
	const { t } = useMessages(messages);
	const now = useNow();
	const ago = useAgo(now);
	const links = useLinks();
	const reading = useAction(held);
	const [asked, setAsked] = useState<SignInAsked>();
	const manage = held.can.manage;
	const { at, error, accounts } = board;
	const settings = () => links.open({ kind: "thing", workspace, thing }, { kind: "settings" });
	const waiting = accounts.filter(needsYou);

	if (url === "")
		return (
			<div className={styles.pane} data-cliproxy="none">
				<EmptyState.Root>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={2}>{t("notSetUpTitle")}</EmptyState.Title>
							<EmptyState.Description>{t("notSetUpText")}</EmptyState.Description>
						</EmptyState.Copy>
						<Button onClick={settings}>{t("setUp")}</Button>
					</EmptyState.Body>
				</EmptyState.Root>
			</div>
		);
	return (
		<div className={styles.pane} data-cliproxy="board" data-main-foot="">
			<div className={styles.body}>
				<header className={styles.bar}>
					<div className={styles.sum}>
						<Heading level={1} size={3}>
							{at === undefined ? t("view") : t("subscriptions", accounts.length)}
						</Heading>
						{at !== undefined && accounts.length > 0 && (
							<Chip.Root
								variant="soft"
								semantic={waiting.length > 0 ? "negative" : "positive"}
								data-cliproxy-waiting=""
							>
								<Chip.Label>{waiting.length > 0 ? t("needYou", waiting.length) : t("allFine")}</Chip.Label>
							</Chip.Root>
						)}
					</div>
					<span className={styles.quiet}>
						{reading.pending || (at === undefined && error === undefined)
							? t("reading")
							: at !== undefined && t("asOf", ago(at))}
					</span>
					<IconButton
						aria-label={t("refresh")}
						hierarchy="tertiary"
						disabled={reading.pending || manage === undefined}
						onClick={() => manage !== undefined && void reading.run((ctx) => manage.refresh(ctx))}
					>
						<RefreshIcon />
					</IconButton>
					<IconButton aria-label={t("settings")} hierarchy="tertiary" onClick={settings}>
						<SettingsIcon />
					</IconButton>
				</header>
				<ErrorLine text={reading.error} />
				<ErrorLine
					text={error && (at === undefined ? t("readFailedFirst", error) : t("readFailed", error, ago(at)))}
				/>
				{at === undefined && error === undefined && (
					<div className={styles.accounts} aria-hidden="true">
						{[1, 2, 3].map((each) => (
							<Skeleton key={each} loading render={<div className={styles.loading} />} />
						))}
					</div>
				)}
				{waiting.length > 0 && (
					<section className={styles.section} data-cliproxy-needs-you="">
						<Heading level={2} size={5}>
							{t("needsYouHeading")}
						</Heading>
						{waiting.map((account) => (
							<Waiting key={account.name} account={account} onSignIn={setAsked} />
						))}
					</section>
				)}
				{[...new Set(accounts.map(({ provider }) => provider))].map((provider) => (
					<Provider
						key={provider}
						provider={provider}
						accounts={accounts.filter((account) => account.provider === provider)}
						now={now}
					/>
				))}
				{at !== undefined && accounts.length === 0 && (
					<EmptyState.Root>
						<EmptyState.Body>
							<EmptyState.Copy>
								<EmptyState.Title level={2}>{t("noneTitle")}</EmptyState.Title>
								<EmptyState.Description>{t("noneText")}</EmptyState.Description>
							</EmptyState.Copy>
						</EmptyState.Body>
					</EmptyState.Root>
				)}
				{at !== undefined && manage !== undefined && (
					<div className={styles.add}>
						<span className={styles.quiet}>{t("add")}</span>
						{SIGN_IN_PROVIDERS.map((provider) => (
							<Button
								key={provider}
								density="compact"
								hierarchy="secondary"
								iconStart={<AddIcon />}
								onClick={() => setAsked({ provider })}
							>
								{t(provider)}
							</Button>
						))}
					</div>
				)}
			</div>
			{asked !== undefined && manage !== undefined && (
				<SignInModal asked={asked} manage={manage} onClose={() => setAsked(undefined)} />
			)}
		</div>
	);
}

/** A subscription only a person can bring back: what happened, and the way out where it is here. */
function Waiting({
	account,
	onSignIn,
}: {
	readonly account: Account;
	readonly onSignIn: (asked: SignInAsked) => void;
}) {
	const { t } = useMessages(messages);
	const { health, label, name, provider, why } = account;
	const text = health === "held" ? t("heldText") : health === "lapsed" ? t("lapsedText") : t("signInText");
	return (
		<div className={styles.waiting} data-cliproxy-waits={name}>
			<div className={styles.words}>
				<strong className={styles.name}>
					{label} · {useProviderName(provider)}
				</strong>
				<span>{text}</span>
				{why !== undefined && <span className={styles.quiet}>{t("proxySays", why)}</span>}
			</div>
			{health !== "lapsed" && signsInHere(provider) && (
				<Button density="compact" onClick={() => onSignIn({ provider, account })}>
					{t("signIn")}
				</Button>
			)}
		</div>
	);
}

/** One provider's subscriptions, under what is left over them together. */
function Provider({
	provider,
	accounts,
	now,
}: {
	readonly provider: string;
	readonly accounts: readonly Account[];
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const usable = accounts.filter(({ health }) => health === "ok" || health === "low");
	const averages = (["session", "weekly"] as const).flatMap((kind) => {
		const used = usable.flatMap(({ windows }) =>
			windows.filter((window) => window.kind === kind).map((window) => usedNow(window, now)),
		);
		return used.length === 0 ? [] : [{ kind, used: used.reduce((sum, each) => sum + each, 0) / used.length }];
	});
	return (
		<section className={styles.section} data-cliproxy-provider={provider}>
			<div className={styles.head}>
				<Heading level={2} size={5}>
					{useProviderName(provider)}
				</Heading>
				<span className={styles.quiet}>{t("usable", usable.length, accounts.length)}</span>
			</div>
			{accounts.length > 1 && averages.length > 0 && (
				<div className={styles.together}>
					<span className={styles.quiet}>{t("average")}</span>
					<div className={styles.limits}>
						{averages.map(({ kind, used }) => (
							<Limit key={kind} label={t(kind)} used={used} />
						))}
					</div>
				</div>
			)}
			<ul className={styles.accounts}>
				{accounts.map((account) => (
					<Subscription key={account.name} account={account} now={now} />
				))}
			</ul>
		</section>
	);
}

function Subscription({ account, now }: { readonly account: Account; readonly now: number }) {
	const { t } = useMessages(messages);
	const ago = useAgo(now);
	const { health, windows, extra, backAt, paidUntil, why } = account;
	const money = (amount: number) =>
		amount.toLocaleString(undefined, { style: "currency", currency: extra?.currency ?? "USD" });
	const facts: readonly (readonly [string, string])[] = [
		[t("priority"), String(account.priority)],
		[t("requests"), t("requestsOf", account.succeeded.toLocaleString(), account.failed.toLocaleString())],
		[t("signedIn"), account.renewedAt === undefined ? t("never") : ago(account.renewedAt)],
		...(account.signInUntil === undefined ? [] : [[t("signInUntil"), timeAt(account.signInUntil, now)] as const]),
		[t("limitsRead"), account.usageAt === undefined ? t("never") : ago(account.usageAt)],
	];
	return (
		<li className={styles.account} data-cliproxy-account={account.name} data-health={health}>
			<div className={styles.head}>
				<span className={styles.name}>{account.label}</span>
				<Chip.Root className={styles.health} density="compact" semantic={TONE[health]} variant="soft">
					<Chip.Label>{t(health)}</Chip.Label>
				</Chip.Root>
			</div>
			{account.plan !== undefined && <span className={styles.quiet}>{account.plan}</span>}
			{health === "limited" && why !== undefined && <span className={styles.quiet}>{t("proxySays", why)}</span>}
			{backAt !== undefined && backAt > now && <span>{t("backIn", lengthOf(backAt - now))}</span>}
			{windows.length === 0 ? (
				<span className={styles.quiet}>{t("noLimits")}</span>
			) : (
				<div className={styles.limits}>
					{windows.map((window, index) => (
						<Limit
							// Two limits may have the same name.
							key={`${index}-${window.kind}`}
							label={window.name ?? (window.kind === "scoped" ? t("other") : t(window.kind))}
							used={usedNow(window, now)}
							note={
								window.resetsAt !== undefined && window.resetsAt > now
									? t("resets", timeAt(window.resetsAt, now), lengthOf(window.resetsAt - now))
									: t("notStarted")
							}
						/>
					))}
				</div>
			)}
			{account.usageError !== undefined && !needsYou(account) && (
				<span className={styles.quiet}>{t("limitsFailed", account.usageError)}</span>
			)}
			{(extra !== undefined || paidUntil !== undefined) && (
				<dl className={styles.facts}>
					{extra !== undefined && (
						<Fact
							name={t("extra")}
							value={
								extra.limit === undefined
									? money(extra.used)
									: t("extraOf", money(extra.used), money(extra.limit))
							}
						/>
					)}
					{paidUntil !== undefined && (
						<Fact name={account.ends === true ? t("ends") : t("renews")} value={dayAt(paidUntil)} />
					)}
				</dl>
			)}
			<details className={styles.details}>
				<summary>{t("details")}</summary>
				<dl className={styles.facts}>
					{facts.map(([name, value]) => (
						<Fact key={name} name={name} value={value} />
					))}
				</dl>
			</details>
		</li>
	);
}

function Fact({ name, value }: { readonly name: string; readonly value: string }) {
	return (
		<div>
			<dt>{name}</dt>
			<dd>{value}</dd>
		</div>
	);
}

function Limit({ label, used, note }: { readonly label: string; readonly used: number; readonly note?: string }) {
	const { t } = useMessages(messages);
	const shown = Math.round(used);
	return (
		<Meter.Root
			className={styles.limit}
			getAriaValueText={() => t("used", shown)}
			semantic={used >= FULL ? "negative" : used >= WARN ? "warning" : "neutral"}
			value={Math.min(100, used)}
		>
			<div className={styles.head}>
				<Meter.Label>{label}</Meter.Label>
				<span className={styles.percent}>{t("used", shown)}</span>
			</div>
			<Meter.Track>
				<Meter.Indicator />
			</Meter.Track>
			{note !== undefined && <span className={styles.quiet}>{note}</span>}
		</Meter.Root>
	);
}

/** How much of a limit is used now: one that has reset since it was read is empty again. */
function usedNow({ used, resetsAt }: Window, now: number): number {
	return resetsAt !== undefined && resetsAt <= now ? 0 : used;
}

function useProviderName(provider: string): string {
	const { t } = useMessages(messages);
	return signsInHere(provider) ? t(provider) : provider;
}
