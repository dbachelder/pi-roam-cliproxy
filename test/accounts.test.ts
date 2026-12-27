// How a subscription is doing, from the proxy's and the provider's words; and the providers' answers read into limits.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accountsOf, type Credential, type Read } from "../accounts.ts";
import { claudeUsage, codexUsage, type Usage } from "../usage.ts";
import { credential } from "./stand-in-proxy.ts";

const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const MINUTE = 60_000;

const one = (more: Partial<Credential>, read: Read = {}) =>
	accountsOf([credential("ann", more)], new Map([["ann", read]]), now)[0]!;
const using = (used: number, more: Partial<Usage> = {}): Read => ({
	at: now,
	usage: { windows: [{ kind: "session", used, resetsAt: now + MINUTE }], ...more },
});

describe("health", () => {
	const cases: readonly [string, Partial<Credential>, Read, string][] = [
		["works", {}, using(10), "ok"],
		["a refused renewal needs a sign-in", { requires_sign_in: true }, {}, "signIn"],
		["an old access token needs a sign-in", { access_token_expires_at: iso(now - 31 * MINUTE) }, {}, "signIn"],
		["one just run out is being renewed", { access_token_expires_at: iso(now - 29 * MINUTE) }, {}, "ok"],
		["one the provider refuses needs a sign-in", {}, { refused: true, error: "status 401" }, "signIn"],
		["one the proxy turned off is held", { disabled: true, renewal_state: "disabled" }, {}, "held"],
		["one turned off by hand needs nobody", { disabled: true, requires_sign_in: true }, {}, "off"],
		["an unpaid one", {}, using(10, { lapsed: "Canceled" }), "lapsed"],
		["used up", {}, using(100), "limited"],
		["held back by the proxy", { quota_blocked: true }, using(10), "limited"],
		["little left", {}, using(80), "low"],
	];
	for (const [name, more, read, health] of cases)
		it(name, () => {
			assert.equal(one(more, read).health, health);
		});

	it("doesn't count a limit of one model, or one that has reset", () => {
		const windows: Usage["windows"] = [
			{ kind: "scoped", used: 100, name: "Opus", resetsAt: now + MINUTE },
			{ kind: "session", used: 100, resetsAt: now - MINUTE },
		];
		assert.equal(one({}, { at: now, usage: { windows } }).health, "ok");
	});

	it("gives the reason only while something is wrong", () => {
		const refresh_error = { code: "invalid_grant", message: "Refresh token revoked" };
		assert.equal(one({ requires_sign_in: true, refresh_error }).why, "Refresh token revoked");
		assert.equal(one({ refresh_error }).why, undefined);
	});

	it("keeps the proxy's order, with those it can't use after it", () => {
		const files = [
			credential("off", { disabled: true, priority: 9 }),
			credential("second", { priority: 1 }),
			credential("first", { priority: 5 }),
			credential("gone", { requires_sign_in: true }),
		];
		assert.deepEqual(
			accountsOf(files, new Map(), now).map(({ label }) => label.split("@")[0]),
			["first", "second", "gone", "off"],
		);
	});
});

describe("limits", () => {
	it("reads Claude's, with its plan and extra usage", () => {
		const usage = claudeUsage(
			{
				limits: [
					{ kind: "session", percent: 5, percent_precise: 5.4, resets_at: "2026-12-27T10:00:00Z" },
					{ kind: "weekly_all", percent: 12, resets_at: null },
					{ kind: "weekly_scoped", percent: 30, scope: { model: { display_name: "Opus" } } },
				],
				extra_usage: {
					is_enabled: true,
					monthly_limit: 5_000,
					used_credits: 1_250,
					currency: "USD",
					decimal_places: 2,
				},
			},
			{
				organization: {
					organization_type: "claude_team",
					rate_limit_tier: "default_claude_max_5x",
					subscription_status: "active",
				},
			},
		);
		assert.deepEqual(usage, {
			windows: [
				{ kind: "session", used: 5.4, resetsAt: Date.parse("2026-12-27T10:00:00Z") },
				{ kind: "weekly", used: 12 },
				{ kind: "scoped", used: 30, name: "Opus" },
			],
			plan: "Team 5x",
			extra: { used: 12.5, limit: 50, currency: "USD" },
		});
	});

	it("reads Claude's older shape, and a subscription that stopped", () => {
		const usage = claudeUsage(
			{ five_hour: { utilization: 7, resets_at: null }, seven_day: { utilization: 40 } },
			{ organization: { subscription_status: "past_due" } },
		);
		assert.deepEqual(usage, {
			windows: [
				{ kind: "session", used: 7 },
				{ kind: "weekly", used: 40 },
			],
			lapsed: "Past due",
		});
	});

	it("reads ChatGPT's by their length, and when it is paid until", () => {
		const usage = codexUsage(
			{
				plan_type: "team",
				rate_limit: {
					primary_window: { used_percent: 20, limit_window_seconds: 604_800, reset_at: 1_800_000_000 },
					secondary_window: null,
				},
				additional_rate_limits: [
					{
						limit_name: "Spark",
						rate_limit: { primary_window: { used_percent: 1, limit_window_seconds: 18_000 } },
					},
				],
			},
			{ entitlement: { renews_at: null, expires_at: "2027-01-05T00:00:00Z", cancels_at: "2027-01-04T00:00:00Z" } },
		);
		assert.deepEqual(usage, {
			windows: [
				{ kind: "weekly", used: 20, resetsAt: 1_800_000_000_000 },
				{ kind: "scoped", used: 1, name: "Spark" },
			],
			plan: "Team",
			paidUntil: Date.parse("2027-01-04T00:00:00Z"),
			ends: true,
		});
	});
});
