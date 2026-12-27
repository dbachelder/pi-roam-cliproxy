// models.json as this plugin writes it: what a person has there stays, and a key goes only to its own address.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { modelsOf, setModels } from "../models.ts";
import { CLIENT_KEY, KEY, type StandInProxy, standInProxy } from "./stand-in-proxy.ts";

let folder: string;
let file: string;
let stand: StandInProxy;
const proxy = () => ({ url: stand.url, key: KEY });
const written = async () => JSON.parse(await readFile(file, "utf8"));

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "cliproxy-models-"));
	file = join(folder, "models.json");
	stand = await standInProxy();
});
afterEach(async () => {
	stand.close();
	await rm(folder, { recursive: true });
});

it("makes both providers in a new file, the client key in a file only its owner reads", async () => {
	await setModels(proxy(), file, ["opus", "sol"]);
	const keyFile = join(folder, "cliproxy-client-key");
	const apiKey = `!cat '${keyFile}'`;
	const model = { contextWindow: 272_000, maxTokens: 128_000, reasoning: true, input: ["text", "image"] };
	assert.deepEqual(await written(), {
		providers: {
			"cliproxy-claude": {
				api: "anthropic-messages",
				authHeader: true,
				baseUrl: stand.url,
				apiKey,
				models: [{ id: "opus", ...model }],
			},
			"cliproxy-gpt": {
				api: "openai-responses",
				authHeader: true,
				baseUrl: `${stand.url}/v1`,
				apiKey,
				models: [{ id: "sol", ...model }],
			},
		},
	});
	assert.equal(await readFile(keyFile, "utf8"), CLIENT_KEY);
	assert.equal((await stat(keyFile)).mode & 0o777, 0o600);
});

it("keeps what a person wrote, and drops a provider left without models", async () => {
	const other = { baseUrl: "http://localhost:11434/v1", models: [{ id: "local" }] };
	const mine = { id: "opus", contextWindow: 5, note: "mine" };
	const claude = { baseUrl: stand.url, apiKey: "!my-key", api: "anthropic-messages", models: [mine] };
	const gpt = { baseUrl: `${stand.url}/v1`, apiKey: "!my-key", models: [{ id: "sol" }] };
	await writeFile(file, JSON.stringify({ providers: { other, "cliproxy-claude": claude, "cliproxy-gpt": gpt } }));
	await setModels(proxy(), file, ["opus", "haiku"]);
	const { providers } = await written();
	assert.deepEqual(Object.keys(providers), ["other", "cliproxy-claude"]);
	assert.deepEqual(providers.other, other);
	assert.equal(providers["cliproxy-claude"].apiKey, "!my-key");
	assert.deepEqual(providers["cliproxy-claude"].models[0], mine);
	assert.equal(providers["cliproxy-claude"].models[1].id, "haiku");
});

it("doesn't send another address's key to this proxy", async () => {
	const claude = { baseUrl: "https://elsewhere.example.test", apiKey: "!their-key", models: [{ id: "opus" }] };
	await writeFile(file, JSON.stringify({ providers: { "cliproxy-claude": claude } }));
	await setModels(proxy(), file, ["opus"]);
	assert.match((await written()).providers["cliproxy-claude"].apiKey, /cliproxy-client-key/);
});

it("leaves a file with comments alone", async () => {
	const text = '{ "providers": {} } // mine';
	await writeFile(file, text);
	await assert.rejects(setModels(proxy(), file, ["opus"]), /a person's to edit/);
	assert.equal(await readFile(file, "utf8"), text);
});

it("lists what is on offer, with a model of the file the proxy doesn't name", async () => {
	const claude = { baseUrl: stand.url, models: [{ id: "opus" }, { id: "own" }] };
	await writeFile(file, JSON.stringify({ providers: { "cliproxy-claude": claude } }));
	assert.deepEqual(
		(await modelsOf(proxy(), file)).map(({ id, on }) => [id, on]),
		[
			["own", true],
			["opus", true],
			["haiku", false],
			["sol", false],
		],
	);
});
