// The pool in a real browser on a throwaway Pi over a stand-in proxy, photographed: run by hand (the command is in
// README.md). Pictures go to $PI_ROAM_SHOTS.
import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { PoolKind } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { credential, KEY, standInProxy } from "./stand-in-proxy.ts";

const shots = process.env.PI_ROAM_SHOTS ?? "/tmp/cliproxy-shots";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/** Session and week used, by subscription. */
const USED: Readonly<Record<string, readonly [number, number]>> = {
	"dan-main": [5, 12],
	"review-1": [100, 61],
	"review-2": [38, 86],
	"review-3": [20, 30],
	"review-4": [0, 3],
};

it("photographs the pool", async (t) => {
	mkdirSync(shots, { recursive: true });
	const stand = await standInProxy();
	stand.files = [
		credential("dan-main", { priority: 100, success: 836, failed: 0, last_refresh: inHours(-2) }),
		credential("review-1", { priority: 50, quota_blocked: true, status_message: "usage_limit_reached" }),
		credential("review-2", { priority: 40 }),
		credential("review-3", {
			priority: 30,
			requires_sign_in: true,
			refresh_error: { message: "invalid_grant: Refresh token not found or invalid" },
		}),
		credential("review-4", { priority: 20, disabled: true, renewal_state: "disabled" }),
		credential("roomie", { provider: "codex", success: 325, id_token: { chatgpt_account_id: "account" } }),
	];
	stand.told = (name, url) => {
		const [session, week] = USED[name] ?? [0, 0];
		if (url.endsWith("/usage") && url.includes("anthropic"))
			return {
				limits: [
					{ kind: "session", percent: session, resets_at: inHours(2.4) },
					{ kind: "weekly_all", percent: week, resets_at: inHours(103) },
					{
						kind: "weekly_scoped",
						percent: 8,
						scope: { model: { display_name: "Opus" } },
						resets_at: inHours(103),
					},
				],
				extra_usage: { is_enabled: name === "review-2", monthly_limit: 5_000, used_credits: 1_250 },
			};
		if (url.endsWith("/profile"))
			return { organization: { organization_type: "claude_team", rate_limit_tier: "default_claude_max_5x" } };
		if (url.endsWith("/wham/usage"))
			return {
				plan_type: "team",
				rate_limit: {
					primary_window: { used_percent: 17, limit_window_seconds: 18_000, reset_at: Date.now() / 1000 + 9_000 },
					secondary_window: {
						used_percent: 44,
						limit_window_seconds: 604_800,
						reset_at: Date.now() / 1000 + 300_000,
					},
				},
			};
		return { entitlement: { expires_at: inHours(240), renews_at: inHours(240) } };
	};
	const plugin = await pluginCopy();
	const viewport = { width: 1100, height: 1250, phone: false };
	const page = await openPage({ plugins: [plugin], as: owner, viewport, allowWarnings: "only for pictures" }, context);
	t.after(async () => {
		await page.close(context);
		stand.close();
		await rm(plugin, { recursive: true });
	});
	const { browser, server } = page;
	const one = async (kind: string) =>
		until(
			(await server.host.get(OneThing, { kind } as never, context)).thing,
			(id) => id !== "",
			within(kind, context),
		);
	const pool = await one(PoolKind.name);
	await one(FileVaultKind.name);
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const path = `/w/${pi}/t/${pool}`;
	const shoot = async (name: string) => {
		await pause(700);
		await browser.screenshot(`${shots}/${name}.png`);
	};
	await page.open(path);
	await browser.wait(`document.querySelector('[data-cliproxy="none"]') !== null`);
	await shoot("none");
	await page.open(`${path}/settings`);
	await shoot("settings-new");
	const client = await server.client(await owner(server, context), context);
	await client.root(async (ctx) => {
		const manage = withTicks(await ctx.get(PoolKind.contract, { workspace: pi, thing: pool as never }), "manage")!;
		await manage.connect({ url: stand.url, key: KEY }, ctx);
	}, context);
	await shoot("settings");
	await page.open(path);
	await browser.wait(`document.querySelectorAll("[data-cliproxy-account]").length === 6`);
	await browser.wait(`document.querySelectorAll('[role="meter"]').length > 6`);
	await shoot("board");
	await browser.colorScheme("dark");
	await shoot("board-dark");
	await browser.click("[data-cliproxy-waits] button");
	await browser.wait(`document.querySelector("[data-cliproxy-sign-in]") !== null`);
	await shoot("sign-in");
	await browser.click('[data-cliproxy-sign-in] [class*="open"]');
	await shoot("sign-in-started");
	await browser.colorScheme("light");
	await browser.size({ width: 420, height: 900, phone: true });
	await page.open(path);
	await browser.wait(`document.querySelectorAll("[data-cliproxy-account]").length === 6`);
	await shoot("narrow");
	await page.open("/");
	await pause(1_500);
	await shoot("home");
});
