// The board's accounts: the proxy's credentials, each with what its provider told, and how it is doing.
import { type Account, type Health, NEEDS_YOU } from "./contract.ts";
import { timeOf, type Usage } from "./usage.ts";

/** A credential as `GET /credentials` lists it, the fields read here. */
export type Credential = {
	readonly name: string;
	readonly auth_index: string;
	readonly provider: string;
	readonly email?: string | null;
	readonly label?: string | null;
	readonly priority?: number | null;
	readonly disabled?: boolean;
	readonly requires_sign_in?: boolean;
	readonly renewal_state?: string;
	readonly status_message?: string | null;
	readonly refresh_error?: { readonly code?: string | null; readonly message?: string | null } | null;
	readonly access_token_expires_at?: string | null;
	readonly last_refresh?: string | null;
	readonly quota_blocked?: boolean;
	readonly cooldowns?: readonly { readonly scope: string; readonly retry_at: string }[] | null;
	readonly success?: number;
	readonly failed?: number;
	readonly id_token?: { readonly chatgpt_account_id?: string | null; readonly plan_type?: string | null } | null;
};

/** What was last read of a subscription's usage; `refused`: the provider didn't take its sign-in. */
export type Read = {
	readonly at?: number;
	readonly usage?: Usage;
	readonly error?: string;
	readonly refused?: boolean;
};

/** The proxy renews a sign-in before it runs out: this long after, it has stopped. */
const RENEWAL_LATE_MS = 30 * 60_000;
/** Used this far, little is left. */
const LOW = 80;
const FULL = 100;

/** The accounts, those the proxy can use first, in its order, then those that need a person, then those turned off. */
export function accountsOf(
	credentials: readonly Credential[],
	reads: ReadonlyMap<string, Read>,
	now: number,
): Account[] {
	return credentials
		.map((credential) => accountOf(credential, reads.get(credential.auth_index) ?? {}, now))
		.sort((a, b) => rank(a) - rank(b) || b.priority - a.priority || a.label.localeCompare(b.label));
}

const rank = ({ health }: Account) => (health === "off" ? 2 : NEEDS_YOU.includes(health) ? 1 : 0);

function accountOf(credential: Credential, { at, usage, error, refused }: Read, now: number): Account {
	const { refresh_error: failure, status_message: said } = credential;
	const { lapsed, windows = [], ...told } = usage ?? {};
	const signInUntil = timeOf(credential.access_token_expires_at);
	const renewedAt = timeOf(credential.last_refresh);
	const holdsBack = (credential.cooldowns ?? []).filter(({ scope }) => scope === "credential");
	const backAt = Math.max(0, ...holdsBack.map(({ retry_at }) => timeOf(retry_at) ?? 0));
	const health = healthOf(credential, { lapsed, windows, refused, signInUntil, heldBack: holdsBack.length > 0 }, now);
	const why = health === "lapsed" ? lapsed : failure?.message || failure?.code || said || undefined;
	return {
		name: credential.name,
		label: credential.email || credential.label || credential.name,
		provider: credential.provider,
		health,
		// The proxy's last words stay after it recovered: they count only while something is wrong.
		...(why === undefined || health === "ok" || health === "low" ? {} : { why: why.slice(0, 300) }),
		priority: credential.priority ?? 0,
		windows,
		...told,
		...(backAt > now ? { backAt } : {}),
		...(signInUntil === undefined ? {} : { signInUntil }),
		...(renewedAt === undefined ? {} : { renewedAt }),
		succeeded: credential.success ?? 0,
		failed: credential.failed ?? 0,
		...(at === undefined ? {} : { usageAt: at }),
		...(error === undefined ? {} : { usageError: error }),
	};
}

function healthOf(
	credential: Credential,
	{
		lapsed,
		windows,
		refused,
		signInUntil,
		heldBack,
	}: {
		readonly lapsed: string | undefined;
		readonly windows: Account["windows"];
		readonly refused: boolean | undefined;
		readonly signInUntil: number | undefined;
		readonly heldBack: boolean;
	},
	now: number,
): Health {
	// The proxy turns an account off itself when it is on hold: that is not a person's choice.
	if (credential.renewal_state === "disabled") return "held";
	if (credential.disabled === true) return "off";
	const late = signInUntil !== undefined && signInUntil < now - RENEWAL_LATE_MS;
	if (credential.requires_sign_in === true || late || refused === true) return "signIn";
	if (lapsed !== undefined) return "lapsed";
	// A limit on one model or feature leaves the others.
	const used = windows
		.filter(({ kind, resetsAt }) => kind !== "scoped" && (resetsAt === undefined || resetsAt > now))
		.map((window) => window.used);
	const most = Math.max(0, ...used);
	if (credential.quota_blocked === true || heldBack || most >= FULL) return "limited";
	return most >= LOW ? "low" : "ok";
}
