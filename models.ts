// The proxy's models in this Pi: a provider for Claude's and one for ChatGPT's in the Pi's models.json. What a person
// wrote there stays: other providers, a model's own settings, and the key of a provider that still goes to this proxy.
import { chmod, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { invalid } from "@earendil-works/pi-roam/v1";
import { MODEL_PROVIDERS, type Model, type SignInProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import { ask, type ProxyAt } from "./proxy.ts";

/** The providers in models.json. */
const ENTRIES: {
	readonly [Each in SignInProvider]: { readonly name: string; readonly api: string; readonly path: string };
} = {
	claude: { name: MODEL_PROVIDERS.claude, api: "anthropic-messages", path: "" },
	codex: { name: MODEL_PROVIDERS.codex, api: "openai-responses", path: "/v1" },
};
const PROVIDERS = Object.keys(ENTRIES) as readonly SignInProvider[];
/** Beyond this a request costs a subscription far more of its limits. */
const CONTEXT_MAX = 272_000;
const KEY_FILE = "cliproxy-client-key";

type Definition = {
	readonly id: string;
	readonly display_name?: string;
	readonly context_length?: number;
	readonly max_completion_tokens?: number;
	readonly thinking?: unknown;
	readonly supportedInputModalities?: readonly string[] | null;
};
type FileModel = { readonly id: string } & Readonly<Record<string, unknown>>;
type FileProvider = { readonly baseUrl?: string; readonly apiKey?: string; readonly models?: readonly FileModel[] };
type ModelsFile = { readonly providers: Readonly<Record<string, FileProvider>> };

/** The models the proxy has a definition for, the ones this Pi has marked. */
export async function modelsOf(proxy: ProxyAt, file: string): Promise<Model[]> {
	const [offered, { providers }] = await Promise.all([definitions(proxy), read(file)]);
	return PROVIDERS.flatMap((provider) => {
		const has = new Set(providers[ENTRIES[provider].name]?.models?.map(({ id }) => id));
		const known = offered[provider].map(({ id, display_name: name }) => ({ id, name: name ?? id }));
		// One in the file the proxy doesn't list stays on the list, or saving would drop it unseen.
		const own = [...has].filter((id) => !known.some((each) => each.id === id)).map((id) => ({ id, name: id }));
		return [...own, ...known].map((model) => ({ ...model, provider, on: has.has(model.id) }));
	});
}

/** Makes `ids` the models this Pi has of the proxy. */
export async function setModels(proxy: ProxyAt, file: string, ids: readonly string[]): Promise<void> {
	const offered = await definitions(proxy);
	const before = await read(file);
	const providers: Record<string, FileProvider> = { ...before.providers };
	for (const provider of PROVIDERS) {
		const { name, api, path } = ENTRIES[provider];
		const { baseUrl: was, apiKey, models: had = [], ...rest } = providers[name] ?? {};
		const kept = had.filter(({ id }) => ids.includes(id));
		const added = offered[provider]
			.filter(({ id }) => ids.includes(id) && !had.some((model) => model.id === id))
			.map(modelOf);
		const models = [...kept, ...added];
		if (models.length === 0) {
			delete providers[name];
			continue;
		}
		const baseUrl = `${proxy.url}${path}`;
		// A key written for another address isn't this proxy's.
		const key = was === baseUrl && apiKey !== undefined ? apiKey : await clientKey(proxy, file);
		providers[name] = { api, authHeader: true, ...rest, baseUrl, apiKey: key, models } as FileProvider;
	}
	await replace(file, `${JSON.stringify({ ...before, providers }, null, 2)}\n`);
}

async function definitions(proxy: ProxyAt): Promise<Record<SignInProvider, readonly Definition[]>> {
	const of = async (provider: SignInProvider) => {
		const { models } = await ask<{ readonly models: readonly Definition[] }>(
			proxy,
			`/routing/model-definitions/${provider}`,
		);
		// Those without a length for answers make pictures.
		return models.filter(({ max_completion_tokens: tokens }) => tokens !== undefined);
	};
	const [claude, codex] = await Promise.all([of("claude"), of("codex")]);
	return { claude, codex };
}

function modelOf(definition: Definition): FileModel {
	const input = (definition.supportedInputModalities ?? ["text"]).filter(
		(kind) => kind === "text" || kind === "image",
	);
	return {
		id: definition.id,
		contextWindow: Math.min(definition.context_length ?? CONTEXT_MAX, CONTEXT_MAX),
		maxTokens: definition.max_completion_tokens,
		reasoning: definition.thinking !== undefined,
		input,
	};
}

/** The key models are asked with, as models.json names it: kept in a file of its own beside it, only its owner's. */
async function clientKey(proxy: ProxyAt, file: string): Promise<string> {
	const [key] = await ask<readonly string[]>(proxy, "/config/access/api-keys");
	if (key === undefined)
		throw invalid("args", "cliproxy: the proxy has no client key (`api-keys` in its config.yaml)", {
			message: messages.message("noClientKey"),
		});
	const path = join(dirname(file), KEY_FILE);
	await replace(path, key, 0o600);
	return `!cat '${path.replaceAll("'", `'\\''`)}'`;
}

async function read(file: string): Promise<ModelsFile> {
	let text: string;
	try {
		text = await readFile(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { providers: {} };
		throw error;
	}
	try {
		const parsed = JSON.parse(text) as ModelsFile;
		return { ...parsed, providers: parsed.providers ?? {} };
	} catch {
		// Pi takes comments in it; writing it back would lose them.
		throw invalid("args", `cliproxy: ${file} has comments or a mistake, so it is a person's to edit`, {
			message: messages.message("modelsByHand", file),
		});
	}
}

/** Writes `path` whole or not at all; a link stays a link to what it names. */
async function replace(path: string, text: string, mode?: number): Promise<void> {
	const real = await realpath(path).catch(() => path);
	const next = `${real}.${process.pid}.new`;
	await writeFile(next, text, { mode: 0o600 });
	if (mode !== undefined) await chmod(next, mode);
	await rename(next, real);
}
