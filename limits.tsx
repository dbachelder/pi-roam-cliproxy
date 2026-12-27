// A limit as a meter, and what the board and the composer's figure say alike about limits and providers.
import { Meter } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SignInProvider, Window } from "./contract.ts";
import styles from "./limits.module.css";
import { messages } from "./messages.ts";
import { lengthOf, timeAt } from "./time.ts";

/** Used this far, a meter warns; this far, it is as good as full. */
const WARN = 80;
const FULL = 95;

export const SIGN_IN_PROVIDERS: readonly SignInProvider[] = ["claude", "codex"];

export const signsInHere = (provider: string): provider is SignInProvider =>
	(SIGN_IN_PROVIDERS as readonly string[]).includes(provider);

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

export function useWindowName(): (window: Window) => string {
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
