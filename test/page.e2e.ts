// From Home to a subscription signed in again, in the whole app: Home's tile, the address it opens and the board's own
// presses only meet there.
import { rm } from "node:fs/promises";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { PoolKind } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { credential, KEY, standInProxy } from "./stand-in-proxy.ts";

it("leads from Home to the subscription that needs a sign-in, and signs it in", async (t) => {
	const stand = await standInProxy();
	stand.files = [credential("ann"), credential("bob", { requires_sign_in: true })];
	const plugin = await pluginCopy();
	const page = await openPage(
		{ plugins: [plugin], as: owner, viewport: { width: 1100, height: 900, phone: false } },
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
