// What only meets in the whole app: Home's tile, the address it opens and the board's own presses; and the composer of
// a session on a model that Pi read from models.json as this plugin wrote it.
import { rm } from "node:fs/promises";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { Credential } from "../accounts.ts";
import { PoolKind } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { credential, KEY, standInProxy } from "./stand-in-proxy.ts";

/** A Pi in a browser, connected to a stand-in proxy with `files`. */
async function connected(t: TestContext, files: readonly Credential[]) {
	const stand = await standInProxy();
	stand.files = [...files];
	const plugin = await pluginCopy();
	const page = await openPage(
		{ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: { width: 1100, height: 900, phone: false } },
		context,
	);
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
	const client = await server.client(await owner(server, context), context);
	await client.root(async (ctx) => {
		const manage = withTicks(await ctx.get(PoolKind.contract, { workspace: pi, thing: pool as never }), "manage")!;
		await manage.connect({ url: stand.url, key: KEY }, ctx);
	}, context);

	return { stand, page, browser, server, client, pi, pool, one };
}

it("leads from Home to the subscription that needs a sign-in, and signs it in", async (t) => {
	const { stand, page, browser } = await connected(t, [
		credential("ann"),
		credential("bob", { requires_sign_in: true }),
	]);

	await page.open("/");
	const tile = '[data-app-tile="dbachelder.cliproxy.tile"]';
	await browser.wait(`document.querySelector('${tile}')?.textContent.includes("CLIProxy: 1 needs you") === true`);
	await browser.click(tile);
	await browser.wait(`document.querySelector('[data-cliproxy-waits="bob.json"]') !== null`);
	await browser.click("[data-cliproxy-waits] button");
	await browser.wait(`document.querySelector("[data-cliproxy-sign-in]") !== null`);
	await browser.click('[data-cliproxy-sign-in] [class*="open"]');
	await browser.wait(
		`document.querySelector('[data-cliproxy-sign-in] a[href="https://provider.example.test/authorize"]') !== null`,
	);
	stand.files = stand.files.map((file) => ({ ...file, requires_sign_in: false }));
	await browser.type("[data-cliproxy-sign-in] input", "http://localhost:54545/callback?code=c&state=state-1");
	await browser.click('[data-cliproxy-sign-in] button[type="submit"]');
	await browser.wait(`document.querySelector("[data-cliproxy-sign-in]") === null`);
	await browser.wait(`document.querySelectorAll('[data-cliproxy-account][data-health="ok"]').length === 2`);
	await browser.wait(`document.querySelector("[data-cliproxy-needs-you]") === null`);
});

it("shows the limits in place of the cost below a session on one of the proxy's models, and only there", async (t) => {
	const { stand, page, browser, server, client, pi, pool, one } = await connected(t, [
		credential("spent", { priority: 9, quota_blocked: true }),
		credential("ann", { priority: 5 }),
		credential("bob", { requires_sign_in: true }),
		credential("team", { provider: "codex", id_token: { chatgpt_account_id: "account" } }),
	]);
	const hours = (count: number) => new Date(Date.now() + count * 3_600_000).toISOString();
	stand.told = (name, url) =>
		url.endsWith("/usage") && url.includes("anthropic")
			? {
					limits: [
						{ kind: "session", percent: name === "ann" ? 8 : 40, resets_at: hours(2) },
						{ kind: "weekly_all", percent: name === "ann" ? 13 : 100, resets_at: hours(60) },
					],
				}
			: url.endsWith("/wham/usage")
				? {
						rate_limit: {
							primary_window: {
								used_percent: 17,
								limit_window_seconds: 18_000,
								reset_at: Date.parse(hours(3)) / 1000,
							},
							secondary_window: {
								used_percent: 44,
								limit_window_seconds: 604_800,
								reset_at: Date.parse(hours(90)) / 1000,
							},
						},
					}
				: {};
	const me = await owner(server, context);
	const by = { kind: "person", person: me.person } as const;
	const other = await testModelProvider(server, { workspace: pi, by: me }, context);
	const defaults = ids.thing(await one(SessionDefaultsKind.name), SessionDefaultsKind);
	/** The address of a new session on `model`. */
	const session = (provider: ProviderId, model: string) =>
		client.root(async (ctx) => {
			const edit = withTicks(
				await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing: defaults }),
				"edit",
			)!;
			await edit.setFields({ model: { provider, model: ids.model(model), thinking: "off" } }, ctx);
			const { workspace } = await server.host.root(async (root) => {
				const made = { workspace: pi, name: model, input: {}, by };
				return makeWorkspace(await root.get(Things, {}), SessionWorkspace, made, root);
			}, context);
			return `/w/${pi}/${workspace}`;
		}, context);
	const proxied = await client.root(async (ctx) => {
		const manage = withTicks(await ctx.get(PoolKind.contract, { workspace: pi, thing: pool as never }), "manage")!;
		await manage.setModels({ ids: ["opus"] }, ctx);
		await manage.refresh(ctx);
		const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
		const { rows } = await until(
			models.listed,
			(listed) => listed.rows.some(({ name }) => name === "cliproxy-claude"),
			within("the proxy's provider", ctx),
		);
		return rows.find(({ name }) => name === "cliproxy-claude")!.provider;
	}, context);

	const cost = `document.querySelector('[data-figure="cost"]')?.checkVisibility()`;
	const figure = `document.querySelector("[data-cliproxy-figure]")`;
	await page.open(await session(proxied, "opus"));
	// Over both in use: the one at its week's limit has no session left either, and bob's sign-in is gone.
	await browser.wait(`${figure}?.textContent === "5h 54% · 7d 57%"`);
	await browser.wait(`${cost} === false`);
	// The picker's name for the provider, in brackets after the model's.
	const label = `[...document.querySelectorAll("[data-composer-footer] span")].find((each) => /^\\(.+\\)$/.test(each.textContent))`;
	await browser.wait(`${label}?.checkVisibility() === false`);
	await browser.click("[data-cliproxy-figure]");
	await browser.wait(`document.querySelectorAll("[data-cliproxy-figure-account]").length === 4`);
	const shots = process.env.PI_ROAM_SHOTS;
	if (shots !== undefined) {
		await browser.settled("[data-cliproxy-figure-detail]");
		await browser.screenshot(`${shots}/composer.png`);
		await browser.colorScheme("dark");
		// The composer's fill fades to its new colour.
		await new Promise((resolve) => setTimeout(resolve, 700));
		await browser.screenshot(`${shots}/composer-dark.png`);
	}
	await page.open(await session(other, "faux-1"));
	await browser.wait(`${cost} === true`);
	await browser.wait(`${label}?.checkVisibility() === true`);
	await browser.wait(`${figure} === null`);
});
