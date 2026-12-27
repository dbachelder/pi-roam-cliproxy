// A stand-in for CLIProxyAPI's management API on a port of its own.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Credential } from "../accounts.ts";

export const KEY = "management-key-that-must-not-leak";
export const CLIENT_KEY = "client-key-that-must-not-leak";

/** A credential that works, with `more` changed. */
export function credential(name: string, more: Partial<Credential> = {}): Credential {
	return {
		name: `${name}.json`,
		auth_index: name,
		provider: "claude",
		email: `${name}@example.test`,
		priority: 0,
		renewal_state: "renewal_verified",
		access_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
		success: 3,
		failed: 1,
		...more,
	};
}

export async function standInProxy() {
	const proxy = {
		url: "",
		/** The management key it takes. */
		key: KEY,
		files: [credential("ann"), credential("bob", { requires_sign_in: true })] as Credential[],
		/** What the providers answer a subscription, by its name and the address asked; none: status 500. */
		told: (_name: string, _url: string): unknown => undefined,
		/** What `/oauth/status` answers, in turn. */
		statuses: [{ status: "wait" }, { status: "ok" }] as { status: string; error?: string }[],
		/** Every call, with its body. */
		calls: [] as { readonly method: string; readonly path: string; readonly body: unknown }[],
		close: () => {
			server.closeAllConnections();
			server.close();
		},
	};
	const model = (id: string, length: number) => ({
		id,
		display_name: id.toUpperCase(),
		context_length: length,
		max_completion_tokens: 128_000,
		thinking: {},
		supportedInputModalities: ["text", "image", "audio"],
	});
	const answers: Readonly<Record<string, (body: { auth_index: string; url: string }) => unknown>> = {
		"/requests/api-call": ({ auth_index: name, url }) => {
			const told = proxy.told(name, url);
			return { status_code: told === undefined ? 500 : 200, body: JSON.stringify(told ?? {}) };
		},
		"/credentials": () => ({ files: proxy.files }),
		"/config/access/api-keys": () => [CLIENT_KEY],
		"/routing/model-definitions/claude": () => ({ models: [model("opus", 1_000_000), model("haiku", 200_000)] }),
		"/routing/model-definitions/codex": () => ({ models: [model("sol", 500_000), { id: "image" }] }),
		"/oauth/auth-url": () => ({ status: "ok", url: "https://provider.example.test/authorize", state: "state-1" }),
		"/oauth/callback": () => ({ status: "ok" }),
		"/oauth/status": () => proxy.statuses.shift(),
		"/oauth/session": () => ({ status: "ok" }),
	};
	const server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const text = Buffer.concat(chunks).toString();
		const path = (request.url ?? "").replace("/v8/management", "");
		const body = text === "" ? undefined : JSON.parse(text);
		proxy.calls.push({ method: request.method ?? "", path, body });
		const answer = answers[path.split("?")[0] ?? ""];
		const status = request.headers.authorization !== `Bearer ${proxy.key}` ? 401 : answer === undefined ? 404 : 200;
		response.writeHead(status, { "content-type": "application/json" });
		response.end(JSON.stringify(status === 200 ? answer?.(body) : { error: "no" }));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	proxy.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return proxy;
}
export type StandInProxy = Awaited<ReturnType<typeof standInProxy>>;
