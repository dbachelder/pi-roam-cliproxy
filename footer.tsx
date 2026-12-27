// The row below a session's composer: where the session's model goes through the proxy, the cost, which a subscription
// doesn't have, gives way to the limits. Anyone who may not see the subscriptions keeps the cost.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { Popover, useHeld, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { isValidElement, type ReactNode } from "react";
import { type Account, type Board, MODEL_PROVIDERS, NEEDS_YOU, type SignInProvider } from "./contract.ts";
import styles from "./footer.module.css";
import { SIGN_IN_PROVIDERS, usedNow, useProviderName, useWindowName, WindowLimit } from "./limits.tsx";
import { messages } from "./messages.ts";
import { usePool } from "./pool.ts";
import { useNow } from "./time.ts";

type Where = { readonly session: SessionId; readonly conversation: ConversationKey };

export function LimitsFooter({ BuiltIn, ...row }: ComposerFooterViewProps) {
	const where = whereOf(row.figures);
	const figures = where === undefined ? row.figures : <Figures {...where} figures={row.figures} />;
	return <BuiltIn {...row} BuiltIn={BuiltIn} figures={figures} />;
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

function Figures({ session, conversation, figures }: Where & { readonly figures: ReactNode }) {
	const provider = useProxied({ session, conversation });
	const { held, path } = usePool(provider !== undefined);
	const { url, board } = held.kind === "ready" ? held.held.data : { url: "", board: undefined };
	const accounts = board?.accounts.filter((account) => account.provider === provider) ?? [];
	if (provider === undefined || board === undefined || url === "" || accounts.length === 0) return figures;
	return (
		<div className={styles.figures}>
			{figures}
			<LimitsFigure provider={provider} accounts={accounts} board={board} path={path} />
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

const usable = ({ health }: Account) => health === "ok" || health === "low";

function LimitsFigure({
	provider,
	accounts,
	board,
	path,
}: {
	readonly provider: SignInProvider;
	readonly accounts: readonly Account[];
	readonly board: Board;
	readonly path: string | undefined;
}) {
	const { t } = useMessages(messages);
	const now = useNow();
	const popup = usePopup();
	const name = useProviderName(provider);
	const fullest = useFullest(now);
	// The board has them in the proxy's order.
	const first = accounts.find(usable);
	const others = accounts.filter((account) => account !== first);
	const waiting = board.accounts.filter(({ health }) => NEEDS_YOU.includes(health)).length;
	const figure = first === undefined ? t("figureNone") : fullest(first);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={t("figureName", name, figure)}
				className={styles.figure}
				data-cliproxy-figure={provider}
				data-health={first?.health ?? "limited"}
			>
				{figure}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup className={styles.detail} data-cliproxy-figure-detail="">
						<Popover.Title>{t("figureTitle", name)}</Popover.Title>
						{first !== undefined && (
							<section className={styles.first}>
								<strong className={styles.name}>{first.label}</strong>
								<span className={styles.quiet}>{t("figureFirst")}</span>
								{first.windows.map((window, index) => (
									// Two limits may have the same name.
									<WindowLimit key={`${index}-${window.kind}`} window={window} now={now} />
								))}
							</section>
						)}
						{others.length > 0 && (
							<dl aria-label={t("figureOthers")} className={styles.others}>
								{others.map((account) => (
									<div key={account.name}>
										<dt>{account.label}</dt>
										<dd>{usable(account) ? fullest(account) : t(account.health)}</dd>
									</div>
								))}
							</dl>
						)}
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

/** Says a subscription's fullest limit over all models: the one that ends it first. */
function useFullest(now: number): (account: Account) => string {
	const { t } = useMessages(messages);
	const nameOf = useWindowName();
	return ({ windows }) => {
		const [fullest] = windows
			.filter(({ kind }) => kind !== "scoped")
			.sort((a, b) => usedNow(b, now) - usedNow(a, now));
		return fullest === undefined ? t("noLimits") : t("figure", nameOf(fullest), Math.round(usedNow(fullest, now)));
	};
}
