// What each provider says about a subscription's limits and payment, read into one shape.
import type { Account, Window } from "./contract.ts";
import { askAs, type ProxyAt } from "./proxy.ts";

/** What a provider told of a subscription. `lapsed`: it isn't paid any more, in the provider's word for it. */
export type Usage = Pick<Account, "windows" | "plan" | "extra" | "paidUntil" | "ends"> & { readonly lapsed?: string };

/** How a subscription is named to the proxy and the provider. */
export type Subscription = { readonly index: string; readonly chatgptAccount?: string | undefined };

const CLAUDE = "https://api.anthropic.com/api/oauth";
const CLAUDE_HEADERS = { "anthropic-beta": "oauth-2025-04-20" };
const CHATGPT = "https://chatgpt.com/backend-api";
const DAY_S = 24 * 60 * 60;
/** Claude's words for a subscription that works. */
const PAID = ["active", "trialing"];

/** Asks a provider for a subscription's usage. */
export type AskUsage = (proxy: ProxyAt, subscription: Subscription) => Promise<Usage>;

/** How each provider is asked; one that isn't here shows its sign-in and requests alone. */
export const USAGE: Readonly<Record<string, AskUsage>> = {
	claude: async (proxy, { index }) => {
		const [usage, profile] = await Promise.all([
			askAs<ClaudeUsage>(proxy, index, `${CLAUDE}/usage`, CLAUDE_HEADERS),
			// The plan's name is worth less than the limits: without it they still show.
			askAs<ClaudeProfile>(proxy, index, `${CLAUDE}/profile`, CLAUDE_HEADERS).catch(() => undefined),
		]);
		return claudeUsage(usage, profile);
	},
	codex: async (proxy, { index, chatgptAccount }) => {
		const headers = {
			"User-Agent": "codex-tui/0.149.1",
			...(chatgptAccount === undefined ? {} : { "Chatgpt-Account-Id": chatgptAccount }),
		};
		const [usage, paid] = await Promise.all([
			askAs<CodexUsage>(proxy, index, `${CHATGPT}/wham/usage`, headers),
			chatgptAccount === undefined
				? undefined
				: askAs<CodexSubscription>(
						proxy,
						index,
						`${CHATGPT}/subscriptions?account_id=${encodeURIComponent(chatgptAccount)}`,
						headers,
					).catch(() => undefined),
		]);
		return codexUsage(usage, paid);
	},
};

type ClaudeWindow = { readonly utilization?: number | null; readonly resets_at?: string | null } | null;
export type ClaudeUsage = {
	readonly five_hour?: ClaudeWindow;
	readonly seven_day?: ClaudeWindow;
	readonly limits?:
		| readonly {
				readonly kind: string;
				readonly percent: number;
				readonly percent_precise?: number | null;
				readonly resets_at?: string | null;
				readonly scope?: {
					readonly model?: { readonly display_name?: string | null } | null;
					readonly surface?: unknown;
				} | null;
		  }[]
		| null;
	readonly extra_usage?: {
		readonly is_enabled?: boolean;
		readonly monthly_limit?: number | null;
		readonly used_credits?: number | null;
		readonly currency?: string | null;
		readonly decimal_places?: number | null;
	} | null;
};
export type ClaudeProfile = {
	readonly organization?: {
		readonly organization_type?: string | null;
		readonly rate_limit_tier?: string | null;
		readonly subscription_status?: string | null;
	} | null;
};

const CLAUDE_KINDS: Readonly<Record<string, Window["kind"]>> = {
	session: "session",
	weekly_all: "weekly",
	weekly_scoped: "scoped",
};

export function claudeUsage(usage: ClaudeUsage, profile: ClaudeProfile | undefined): Usage {
	const { five_hour, seven_day, limits, extra_usage: extra } = usage;
	const windows =
		limits != null && limits.length > 0
			? limits.map(({ kind, percent, percent_precise, resets_at, scope }) =>
					windowOf(
						CLAUDE_KINDS[kind] ?? "other",
						percent_precise ?? percent,
						timeOf(resets_at),
						scope?.model?.display_name ??
							(typeof scope?.surface === "string" ? scope.surface : undefined) ??
							(kind in CLAUDE_KINDS ? undefined : words(kind)),
					),
				)
			: [
					...(five_hour?.utilization == null
						? []
						: [windowOf("session", five_hour.utilization, timeOf(five_hour.resets_at))]),
					...(seven_day?.utilization == null
						? []
						: [windowOf("weekly", seven_day.utilization, timeOf(seven_day.resets_at))]),
				];
	const { organization_type, rate_limit_tier, subscription_status } = profile?.organization ?? {};
	const size = rate_limit_tier?.match(/_(\d+x)$/)?.[1];
	const plan = [words((organization_type ?? "").replace(/^claude_/, "")), size].filter(Boolean).join(" ");
	const unit = 10 ** (extra?.decimal_places ?? 2);
	// Nothing used and nothing allowed is no extra usage, whatever the switch says.
	const spends = extra?.is_enabled === true && ((extra.used_credits ?? 0) > 0 || extra.monthly_limit !== 0);
	return {
		windows,
		...(plan === "" ? {} : { plan }),
		...(!spends
			? {}
			: {
					extra: {
						used: (extra.used_credits ?? 0) / unit,
						currency: extra.currency ?? "USD",
						...(extra.monthly_limit == null ? {} : { limit: extra.monthly_limit / unit }),
					},
				}),
		...(subscription_status == null || PAID.includes(subscription_status)
			? {}
			: { lapsed: words(subscription_status) }),
	};
}

type CodexWindow = {
	readonly used_percent: number;
	readonly limit_window_seconds?: number | null;
	readonly reset_at?: number | null;
} | null;
type CodexLimit = { readonly primary_window?: CodexWindow; readonly secondary_window?: CodexWindow } | null;
export type CodexUsage = {
	readonly plan_type?: string | null;
	readonly rate_limit?: CodexLimit;
	readonly code_review_rate_limit?: CodexLimit;
	readonly additional_rate_limits?:
		| readonly { readonly limit_name?: string | null; readonly rate_limit?: CodexLimit }[]
		| null;
};
export type CodexSubscription = {
	readonly plan_type?: string | null;
	readonly entitlement?: {
		readonly has_active_subscription?: boolean | null;
		readonly expires_at?: string | null;
		readonly renews_at?: string | null;
		readonly cancels_at?: string | null;
		readonly is_delinquent?: boolean | null;
	} | null;
	readonly last_active_subscription?: { readonly will_renew?: boolean | null } | null;
};

export function codexUsage(usage: CodexUsage, paid: CodexSubscription | undefined): Usage {
	const windows = [
		...codexWindows(usage.rate_limit),
		...codexWindows(usage.code_review_rate_limit, "Code review"),
		...(usage.additional_rate_limits ?? []).flatMap(({ limit_name, rate_limit }) =>
			codexWindows(rate_limit, limit_name ?? "Other"),
		),
	];
	const plan = words(paid?.plan_type ?? usage.plan_type ?? "");
	const entitlement = paid?.entitlement;
	const ends = entitlement?.cancels_at != null || paid?.last_active_subscription?.will_renew === false;
	const until = timeOf(
		ends ? (entitlement?.cancels_at ?? entitlement?.expires_at) : (entitlement?.renews_at ?? entitlement?.expires_at),
	);
	const lapsed =
		entitlement?.is_delinquent === true
			? "Payment failed"
			: entitlement?.has_active_subscription === false && plan.toLowerCase() !== "free"
				? "No active subscription"
				: undefined;
	return {
		windows,
		...(plan === "" ? {} : { plan }),
		...(until === undefined ? {} : { paidUntil: until, ends }),
		...(lapsed === undefined ? {} : { lapsed }),
	};
}

function codexWindows(limit: CodexLimit | undefined, name?: string): Window[] {
	return [limit?.primary_window, limit?.secondary_window].flatMap((window) => {
		if (window == null) return [];
		// Which of the two is the week's differs by plan: its length tells.
		const long = (window.limit_window_seconds ?? 0) > DAY_S;
		const resetsAt = window.reset_at == null ? undefined : window.reset_at * 1000;
		return [
			windowOf(name === undefined ? (long ? "weekly" : "session") : "scoped", window.used_percent, resetsAt, name),
		];
	});
}

function windowOf(kind: Window["kind"], used: number, resetsAt?: number, name?: string): Window {
	return { kind, used, ...(resetsAt === undefined ? {} : { resetsAt }), ...(name === undefined ? {} : { name }) };
}

/** A time as the APIs write it, in milliseconds. */
export function timeOf(written: string | null | undefined): number | undefined {
	const time = written == null ? Number.NaN : Date.parse(written);
	return Number.isNaN(time) ? undefined : time;
}

/** `self_serve_business` as "Self serve business". */
function words(code: string): string {
	const spaced = code.replaceAll("_", " ").trim();
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
