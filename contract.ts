// The pool kind (`dbachelder.cliproxy.pool`): the CLIProxyAPI this Pi's models go through, one per Pi. Its board tells
// how each subscription in it is doing; its methods set it up. All of it is an Admin's. Data only: every facet imports it.
import { arr, bool, type IdOf, method, nul, num, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { cliproxyPlugin } from "./plugin.ts";

/** One limit of a subscription and how much of it is used. Times here are milliseconds since the epoch. */
export const Window = obj({
	/** `session` (some hours), `weekly` (all models), `scoped` (one model or feature, `name`), `other`. */
	kind: oneOf("session", "weekly", "scoped", "other"),
	name: opt(str()),
	/** 0 to 100, and more where a provider says so. */
	used: num(),
	resetsAt: opt(num()),
});
export type Window = Static<typeof Window>;

/**
 * How a subscription is doing. Three need a person: `signIn` (its sign-in no longer works), `held` (the proxy took it out:
 * the account is on hold or its renewal was refused) and `lapsed` (it isn't paid any more). `limited`: nothing left until
 * a limit resets; `low`: little left; `off`: turned off by hand.
 */
export const Health = oneOf("signIn", "held", "lapsed", "limited", "low", "ok", "off");
export type Health = Static<typeof Health>;

/** Health a person has to do something about. */
export const NEEDS_YOU: readonly Health[] = ["signIn", "held", "lapsed"];

/** What a subscription costs beyond its plan. */
const Extra = obj({ used: num(), limit: opt(num()), currency: str() });

/** A subscription in the proxy. */
export const Account = obj({
	/** The proxy's file of it, which its calls name it by. */
	name: str(),
	/** The person's name for it: its e-mail address. */
	label: str(),
	/** `claude`, `codex` or another of the proxy's. */
	provider: str(),
	health: Health,
	/** The proxy's or the provider's own words for what is wrong. */
	why: opt(str()),
	plan: opt(str()),
	/** The proxy uses the highest first. */
	priority: num(),
	windows: arr(Window),
	/** When a limited one can be used again, as the proxy holds it back. */
	backAt: opt(num()),
	extra: opt(Extra),
	/** The paid period's end: it renews then, or ends (`ends`). */
	paidUntil: opt(num()),
	ends: opt(bool()),
	/** Its sign-in: renewed last, and good until (the proxy renews it before). */
	renewedAt: opt(num()),
	signInUntil: opt(num()),
	/** Requests through it since the proxy started. */
	succeeded: num(),
	failed: num(),
	/** When its limits were read, and why they couldn't be last time. */
	usageAt: opt(num()),
	usageError: opt(str()),
});
export type Account = Static<typeof Account>;

/** The subscriptions as last read; `error`: why they couldn't be read since `at`. */
export const Board = obj({ at: opt(num()), error: opt(str()), accounts: arr(Account) });
export type Board = Static<typeof Board>;

/** The providers a person can sign in to here. */
export const SignInProvider = oneOf("claude", "codex");
export type SignInProvider = Static<typeof SignInProvider>;

/** Their models' providers in this Pi, by their names in models.json. */
export const MODEL_PROVIDERS: { readonly [Each in SignInProvider]: string } = {
	claude: "cliproxy-claude",
	codex: "cliproxy-gpt",
};

/** A model the proxy's subscriptions offer, and whether this Pi has it. */
export const Model = obj({ id: str(), name: str(), provider: SignInProvider, on: bool() });
export type Model = Static<typeof Model>;

const LongText = str({ min: 1, max: 8_000 });

export const PoolKind = cliproxyPlugin.thing("pool", {
	version: 1,
	state: {
		/** The proxy's address; "": none connected. */
		url: str(),
		board: Board,
	},
	methods: {
		/** Reads the proxy and every subscription's limits now. */
		refresh: method(undefined, nul()),
		/** Connects a running proxy, once it takes the management key. Without `key` the kept one, for the same address. */
		connect: method(obj({ url: str({ min: 1, max: 2_000 }), key: opt(LongText) }), nul()),
		/** Forgets the proxy and its key. */
		disconnect: method(undefined, nul()),
		/** Makes a proxy in Docker on this device, in a new folder, and connects it. Owners only. */
		install: method(obj({ folder: str({ min: 1, max: 1_000 }), port: num() }), nul()),
		/** Starts a sign-in; `account`: again for that one, which refuses another account. */
		startSignIn: method(
			obj({ provider: SignInProvider, account: opt(str({ max: 500 })) }),
			obj({ url: str(), state: str() }),
		),
		/** Ends it with the address the provider sent the browser to. */
		finishSignIn: method(obj({ state: str({ max: 500 }), answer: LongText }), nul()),
		cancelSignIn: method(obj({ state: str({ max: 500 }) }), nul()),
		/** The models on offer, and the file this Pi's are kept in. */
		models: method(undefined, obj({ file: str(), models: arr(Model) })),
		/** Gives this Pi these models of the proxy, and no others of it. Owners only. */
		setModels: method(obj({ ids: arr(str({ max: 200 })) }), nul()),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: [
				"url",
				"board",
				"refresh",
				"connect",
				"disconnect",
				"install",
				"startSignIn",
				"finishSignIn",
				"cancelSignIn",
				"models",
				"setModels",
			],
		},
	},
	seed: { name: "CLIProxy", input: {} },
});
export type PoolId = IdOf<typeof PoolKind>;
/** A pool's id's schema. */
export const PoolId = str<PoolId>();

export const PoolView = cliproxyPlugin.view("pool");
