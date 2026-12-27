// The row below a session's composer: where the session's model goes through the proxy, the cost, which a subscription
// doesn't have, gives way to the limits of all subscriptions, and the model goes without its provider's name. Anyone who may not see the subscriptions keeps the cost.
import { Meter } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { Popover, useHeld, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { isValidElement, type ReactNode } from "react";
import { type Account, type Board, MODEL_PROVIDERS, NEEDS_YOU, type SignInProvider } from "./contract.ts";
import styles from "./footer.module.css";
import {
	isUsable,
	KINDS,
	type Kind,
	SIGN_IN_PROVIDERS,
	TONE,
	toneOf,
	usedNow,
	usedTogether,
	useProviderName,
	windowOf,
} from "./limits.tsx";
import { messages } from "./messages.ts";
import { usePool } from "./pool.ts";
import { lengthOf, useNow } from "./time.ts";

type Where = { readonly session: SessionId; readonly conversation: ConversationKey };

export function LimitsFooter(row: ComposerFooterViewProps) {
	const where = whereOf(row.figures);
	const { BuiltIn } = row;
	return where === undefined ? <BuiltIn {...row} /> : <Row {...where} row={row} />;
}

function Row({ session, conversation, row }: Where & { readonly row: ComposerFooterViewProps }) {
	const { BuiltIn, pickers, figures } = row;
	const provider = useProxied({ session, conversation });
	return (
		<BuiltIn
			{...row}
			pickers={
				// Around the pickers whatever the model, so a change of model doesn't make them anew.
				<div className={styles.pickers} data-cliproxy-proxied={provider}>
					{pickers}
				</div>
			}
			figures={<Figures provider={provider} figures={figures} />}
		/>
	);
}

/**
 * The conversation the figures are about. The row isn't told, so it is read off the figures' own props; a Pi that
 * passes them otherwise keeps its cost.
 */
function whereOf(figures: ReactNode): Where | undefined {
	if (!isValidElement<Partial<Where>>(figures)) return undefined;
	const { session, conversation } = figures.props;
	return session === undefined || conversation === undefined ? undefined : { session, conversation };
}

const CHOICE = ["model"] as const;

function Figures({
	provider,
	figures,
}: {
	readonly provider: SignInProvider | undefined;
	readonly figures: ReactNode;
}) {
	const { held, path } = usePool(provider !== undefined);
	const { url, board } = held.kind === "ready" ? held.held.data : { url: "", board: undefined };
	const accounts = board?.accounts.filter((account) => account.provider === provider) ?? [];
	if (provider === undefined || board === undefined || url === "" || accounts.length === 0) return figures;
	return (
		<div className={styles.figures}>
			{figures}
			<LimitsFigure provider={provider} board={board} path={path} />
		</div>
	);
}

/** Whose subscriptions the conversation's model uses through the proxy; `undefined`: another way, or not known yet. */
function useProxied(where: Where): SignInProvider | undefined {
	const choice = useHeld(ConversationChoice, where, CHOICE);
	const models = useSessionModels(where.session, "own");
	const model = choice.kind === "ready" ? choice.held.data.model : null;
	if (model === null || models.kind !== "ready") return undefined;
	const row = models.rows.find(({ provider }) => provider === model.provider);
	return SIGN_IN_PROVIDERS.find((each) => [row?.name, row?.providerName].includes(MODEL_PROVIDERS[each]));
}

const SHORT = { session: "sessionShort", weekly: "weeklyShort" } as const;

/** What is used of all the subscriptions the model can draw on; pressed, every subscription there is. */
function LimitsFigure({
	provider,
	board: { accounts },
	path,
}: {
	readonly provider: SignInProvider;
	readonly board: Board;
	readonly path: string | undefined;
}) {
	const { t } = useMessages(messages);
	const now = useNow();
	const popup = usePopup();
	const name = useProviderName(provider);
	const own = accounts.filter((account) => account.provider === provider);
	const together = KINDS.flatMap((kind) => {
		const used = usedTogether(own, kind, now);
		return used === undefined ? [] : [{ kind, used }];
	});
	const none = !own.some(isUsable);
	const say = (nameOf: (kind: Kind) => string) =>
		none
			? t("figureNone")
			: together.map(({ kind, used }) => t("figure", nameOf(kind), Math.round(used))).join(" · ") || t("noLimits");
	const waiting = accounts.filter(({ health }) => NEEDS_YOU.includes(health)).length;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={t("figureName", name, say(t))}
				className={styles.figure}
				data-cliproxy-figure={provider}
				data-tone={none ? "negative" : toneOf(Math.max(0, ...together.map(({ used }) => used)))}
			>
				{say((kind) => t(SHORT[kind]))}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup className={styles.detail} data-cliproxy-figure-detail="">
						<Popover.Title>{t("figureTitle")}</Popover.Title>
						<table className={styles.fleet}>
							<thead>
								<tr>
									<th scope="col">{t("subscription")}</th>
									{KINDS.map((kind) => (
										<th key={kind} scope="col">
											{t("window", t(kind), t(SHORT[kind]))}
										</th>
									))}
								</tr>
							</thead>
							{[...new Set([provider, ...accounts.map((account) => account.provider)])].map((each) => (
								<Fleet
									key={each}
									provider={each}
									accounts={accounts.filter((account) => account.provider === each)}
									now={now}
								/>
							))}
						</table>
						{path !== undefined && (
							<a className={styles.all} href={path}>
								{t("openBoard")}
								{waiting > 0 && ` · ${t("needYou", waiting)}`}
							</a>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** One provider's subscriptions: all together, then each. */
function Fleet({
	provider,
	accounts,
	now,
}: {
	readonly provider: string;
	readonly accounts: readonly Account[];
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const name = useProviderName(provider);
	return (
		<tbody>
			<tr className={styles.together}>
				<th scope="row">{t("together", name, accounts.filter(isUsable).length, accounts.length)}</th>
				{KINDS.map((kind) => (
					<Used key={kind} label={`${name}, ${t(kind)}`} used={usedTogether(accounts, kind, now)} />
				))}
			</tr>
			{accounts.map((account) => (
				<tr key={account.name} data-cliproxy-figure-account={account.name}>
					<th scope="row">
						<span className={styles.name} title={account.label}>
							{account.label}
						</span>
						{account.health !== "ok" && (
							<span className={styles.health} data-tone={TONE[account.health]}>
								{t(account.health)}
							</span>
						)}
					</th>
					{KINDS.map((kind) => {
						const window = windowOf(account, kind);
						const { resetsAt } = window ?? {};
						return (
							<Used
								key={kind}
								label={`${account.label}, ${t(kind)}`}
								used={window && usedNow(window, now)}
								note={
									resetsAt !== undefined && resetsAt > now
										? t("resetsIn", lengthOf(resetsAt - now))
										: undefined
								}
							/>
						);
					})}
				</tr>
			))}
		</tbody>
	);
}

function Used({
	label,
	used,
	note,
}: {
	readonly label: string;
	readonly used: number | undefined;
	readonly note?: string | undefined;
}) {
	const { t } = useMessages(messages);
	if (used === undefined) return <td>–</td>;
	const shown = Math.round(used);
	return (
		<td>
			<Meter.Root
				aria-label={label}
				className={styles.used}
				getAriaValueText={() => t("used", shown)}
				semantic={toneOf(used)}
				value={Math.min(100, used)}
			>
				<span>{t("percent", shown)}</span>
				<Meter.Track>
					<Meter.Indicator />
				</Meter.Track>
				{note !== undefined && <span className={styles.note}>{note}</span>}
			</Meter.Root>
		</td>
	);
}
