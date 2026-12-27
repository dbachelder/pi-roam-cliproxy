// The proxy's management API (v8), as this plugin asks it.
import { invalid } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

const ANSWER_MS = 20_000;

/** A proxy to ask: its address and its management key. */
export type ProxyAt = { readonly url: string; readonly key: string };

/** Why the proxy gave no usable answer; `status` where it gave one. */
export class ProxyError extends Error {
	readonly status: number | undefined;
	constructor(message: string, status?: number) {
		super(message);
		this.status = status;
	}
}

/** Asks the management API; `path` is below `/v8/management`. */
export async function ask<T>(
	{ url, key }: ProxyAt,
	path: string,
	{ method = "GET", body, signal }: { method?: string; body?: unknown; signal?: AbortSignal | undefined } = {},
): Promise<T> {
	const late = AbortSignal.timeout(ANSWER_MS);
	let response: Response;
	try {
		response = await fetch(`${url}/v8/management${path}`, {
			method,
			headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
			signal: signal === undefined ? late : AbortSignal.any([late, signal]),
			// The key is for this address alone.
			redirect: "error",
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		});
	} catch {
		throw new ProxyError("The proxy doesn't answer");
	}
	const text = await response.text();
	const answer = jsonOf(text) as { readonly error?: unknown } | undefined;
	if (response.status === 401 || response.status === 403)
		throw new ProxyError("The proxy refused the management key", response.status);
	if (!response.ok) {
		const said = typeof answer?.error === "string" ? answer.error : `status ${response.status}`;
		throw new ProxyError(`The proxy answered: ${said}`, response.status);
	}
	if (answer === undefined)
		throw new ProxyError("This address isn't a CLIProxyAPI v8 management API", response.status);
	return answer as T;
}

/** Asks a provider as a subscription: the proxy puts its token in, which never comes here. */
export async function askAs<T>(
	proxy: ProxyAt,
	account: string,
	url: string,
	headers: Readonly<Record<string, string>>,
): Promise<T> {
	const { status_code: status, body } = await ask<{ readonly status_code: number; readonly body: string }>(
		proxy,
		"/requests/api-call",
		{
			method: "POST",
			body: { auth_index: account, method: "GET", url, header: { Authorization: "Bearer $TOKEN$", ...headers } },
		},
	);
	const answer = status === 200 ? jsonOf(body) : undefined;
	if (answer === undefined) throw new ProviderError(status);
	return answer as T;
}

/** A provider's refusal of a call as a subscription. */
export class ProviderError extends Error {
	readonly status: number;
	constructor(status: number) {
		super(`The provider answered with status ${status}`);
		this.status = status;
	}
}

/** The proxy's address as typed, down to its origin. Its key goes there, so only this device may do without https. */
export function addressOf(typed: string): string {
	const url = URL.parse(typed.trim());
	const local = url !== null && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
	if (url === null || url.username !== "" || !(url.protocol === "https:" || (url.protocol === "http:" && local)))
		throw invalid("args", "cliproxy: an address is https://…, or http:// on this device", {
			message: messages.message("badUrl"),
		});
	return url.origin;
}

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}
