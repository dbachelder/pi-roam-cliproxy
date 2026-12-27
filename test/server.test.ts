// The pool on a real Pi over a stand-in proxy: connecting, reading, signing in again, this Pi's models, who may, and
// that the management key reaches nobody. One server for the file: its cases follow one another.
import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import { after, before, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type PoolId, PoolKind } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { credential, KEY, type StandInProxy, standInProxy } from "./stand-in-proxy.ts";

let plugin: string;
let stand: StandInProxy;
let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let pool: PoolId;

const oneThing = async (kind: KindName) =>
	until((await t.host.get(OneThing, { kind }, context)).thing, (id) => id !== "", within(`Pi's ${kind}`, context));

const managed = async (ctx: Ctx<PiRoamPrincipal>) =>
	withTicks(await ctx.get(PoolKind.contract, { workspace: pi, thing: pool }), "manage")!;

/** Runs `fn` with the pool as `who` manages it. */
async function managing<T>(
	who: PagePerson,
	fn: (manage: Awaited<ReturnType<typeof managed>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return (await t.client(who, context)).root(async (ctx) => fn(await managed(ctx), ctx), context);
}

before(async () => {
	stand = await standInProxy();
	// The proxy's own words are what is read here: no provider is asked in a test.
	stand.files = [
		credential("ann", { provider: "other" }),
		credential("bob", { provider: "other", requires_sign_in: true }),
	];
	plugin = await pluginCopy();
	t = await testServer({ plugins: [plugin] }, context);
	owner = await machineOwner(t, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	pool = (await oneThing(PoolKind.name)) as PoolId;
	// Pi keeps no secret before its vault is made.
	await oneThing(FileVaultKind.name);
});
after(async () => {
	await t?.close(context);
	stand?.close();
	await rm(plugin, { recursive: true, force: true });
});

it("doesn't connect with a wrong key, or over the network without https", async () => {
	await managing(owner, async (manage, ctx) => {
		await refused(manage.connect({ url: stand.url, key: "wrong" }, ctx), "invalid");
		await refused(manage.connect({ url: "http://proxy.example.test", key: KEY }, ctx), "invalid");
		assert.equal(manage.url.value, "");
	});
});

it("connects, and tells how each subscription is doing without the key", async () => {
	await managing(owner, async (manage, ctx) => {
		await manage.connect({ url: `${stand.url}/management.html`, key: ` ${KEY}\n` }, ctx);
		assert.equal(await until(manage.url, (url) => url !== "", within("the address", ctx)), stand.url);
		const board = await until(manage.board, ({ accounts }) => accounts.length > 0, within("the board", ctx));
		assert.deepEqual(
			board.accounts.map(({ label, health }) => [label, health]),
			[
				["ann@example.test", "ok"],
				["bob@example.test", "signIn"],
			],
		);
		assert.ok(!JSON.stringify(board).includes(KEY));
	});
});

it("doesn't send the kept key to another address", async () => {
	const other = await standInProxy();
	await managing(owner, (manage, ctx) => refused(manage.connect({ url: other.url }, ctx), "invalid"));
	assert.deepEqual(other.calls, []);
	other.close();
});

it("signs a subscription in again, and shows it working", async () => {
	await managing(owner, async (manage, ctx) => {
		const { state } = await manage.startSignIn({ provider: "claude", account: "bob.json" }, ctx);
		assert.equal(stand.calls.at(-1)?.path, "/oauth/auth-url?provider=claude&name=bob.json");
		const ended = (of: string) => `http://localhost:54545/callback?code=c&state=${of}`;
		await refused(manage.finishSignIn({ state, answer: ended("another") }, ctx), "invalid");
		stand.files = stand.files.map((file) => ({ ...file, requires_sign_in: false }));
		await manage.finishSignIn({ state, answer: ended(state) }, ctx);
		const sent = stand.calls.find(({ path }) => path === "/oauth/callback");
		assert.deepEqual(sent?.body, { state, redirect_url: ended(state) });
		const well = (board: { readonly accounts: readonly { readonly health: string }[] }) =>
			board.accounts.every(({ health }) => health === "ok");
		await until(manage.board, well, within("both working", ctx));
	});
});

it("keeps what it read while the proxy fails, and says so", async () => {
	const { files } = stand;
	stand.files = undefined as never;
	await managing(owner, async (manage, ctx) => {
		await manage.refresh(ctx);
		const board = await until(manage.board, ({ error }) => error !== undefined, within("the failure", ctx));
		assert.equal(board.accounts.length, 2);
	});
	stand.files = files;
});

it("gives this Pi the models an owner picks, in its own models.json", async () => {
	await managing(owner, async (manage, ctx) => {
		await manage.setModels({ ids: ["opus"] }, ctx);
		const { file, models } = await manage.models(ctx);
		assert.deepEqual(
			models.filter(({ on }) => on).map(({ id }) => id),
			["opus"],
		);
		const { providers } = JSON.parse(await readFile(file, "utf8"));
		assert.deepEqual(Object.keys(providers), ["cliproxy-claude"]);
	});
});

it("is an Admin's, and what touches this device an owner's", async () => {
	const admin = await person(t, { name: "Ada", in: [pi], role: "admin" }, context);
	await managing(admin, async (manage, ctx) => {
		await manage.refresh(ctx);
		await refused(manage.setModels({ ids: [] }, ctx), "forbidden", "ownersOnly");
		await refused(manage.install({ folder: "/tmp/never", port: 9_317 }, ctx), "forbidden", "ownersOnly");
	});
	const editor = await person(t, { name: "Leo", in: [pi], role: "editor" }, context);
	await refused(
		managing(editor, async () => null),
		"forbidden",
	);
});
