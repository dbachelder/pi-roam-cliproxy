// A limit as a meter, and what the board and the composer's figure say alike about limits and providers.
import { Meter } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type Account, type Health, NEEDS_YOU, type SignInProvider, type Window } from "./contract.ts";
import styles from "./limits.module.css";
import { messages } from "./messages.ts";
import { lengthOf, timeAt } from "./time.ts";

/** Used this far, a meter warns; this far, it is as good as full. */
const WARN = 80;
const FULL = 95;

export const TONE: { readonly [Each in Health]: "neutral" | "positive" | "warning" | "negative" } = {
	signIn: "negative",
	held: "negative",
	lapsed: "negative",
	limited: "warning",
	low: "warning",
	ok: "positive",
	off: "neutral",
};

export const SIGN_IN_PROVIDERS: readonly SignInProvider[] = ["claude", "codex"];

export const signsInHere = (provider: string): provider is SignInProvider =>
	(SIGN_IN_PROVIDERS as readonly string[]).includes(provider);

export const toneOf = (used: number) => (used >= FULL ? "negative" : used >= WARN ? "warning" : "neutral");

export const isUsable = ({ health }: Account) => health === "ok" || health === "low";

/** The limits over all models, in the order they are shown. */
export const KINDS = ["session", "weekly"] as const;
export type Kind = (typeof KINDS)[number];

/** A subscription's limit of `kind`; `undefined`: it has none, or isn't in use, so what was read last says nothing. */
export function windowOf({ health, windows }: Account, kind: Kind): Window | undefined {
	return health === "off" || NEEDS_YOU.includes(health) ? undefined : windows.find((window) => window.kind === kind);
}

/**
 * How much of a limit is used over `accounts` together: the average over those in use. One that reached any limit has
 * nothing left for now, so its session counts as full.
 */
export function usedTogether(accounts: readonly Account[], kind: Kind, now: number): number | undefined {
	const used = accounts.flatMap((account) => {
		const window = windowOf(account, kind);
		if (window === undefined) return [];
		return [kind === "session" && account.health === "limited" ? 100 : usedNow(window, now)];
	});
	return used.length === 0 ? undefined : used.reduce((sum, each) => sum + each, 0) / used.length;
}

export function Limit({
	label,
	used,
	note,
}: {
	readonly label: string;
	readonly used: number;
	readonly note?: string;
}) {
	const { t } = useMessages(messages);
	const shown = Math.round(used);
	return (
		<Meter.Root
			className={styles.limit}
			getAriaValueText={() => t("used", shown)}
			semantic={toneOf(used)}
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

/** One of a subscription's limits, with when it resets. */
export function WindowLimit({ window, now }: { readonly window: Window; readonly now: number }) {
	const { t } = useMessages(messages);
	const { resetsAt } = window;
	const used = usedNow(window, now);
	const waits = used === 0 ? t("notStarted") : undefined;
	const note =
		resetsAt !== undefined && resetsAt > now ? t("resets", timeAt(resetsAt, now), lengthOf(resetsAt - now)) : waits;
	return <Limit label={useWindowName()(window)} used={used} note={note} />;
}

function useWindowName(): (window: Window) => string {
	const { t } = useMessages(messages);
	return ({ name, kind }) => name ?? (kind === "scoped" ? t("other") : t(kind));
}

/** How much of a limit is used now: one that has reset since it was read is empty again. */
export function usedNow({ used, resetsAt }: Window, now: number): number {
	return resetsAt !== undefined && resetsAt <= now ? 0 : used;
}

export function useProviderName(provider: string): string {
	const { t } = useMessages(messages);
	return signsInHere(provider) ? t(provider) : provider;
}
