// A subscription's sign-in through the proxy, which keeps it. The provider sends the browser to a page of the proxy's
// machine, which a person elsewhere can't open: they paste its address here instead.
import type { SignInProvider } from "./contract.ts";
import { ask, type ProxyAt, ProxyError } from "./proxy.ts";

const DONE_TRIES = 45;

export async function startSignIn(
	proxy: ProxyAt,
	{ provider, account }: { readonly provider: SignInProvider; readonly account?: string | undefined },
): Promise<{ readonly url: string; readonly state: string }> {
	// Naming the account makes the proxy refuse a sign-in as another one.
	const asked = new URLSearchParams({ provider, ...(account === undefined ? {} : { name: account }) });
	const { url, state } = await ask<{ readonly url: string; readonly state: string }>(
		proxy,
		`/oauth/auth-url?${asked}`,
	);
	if (URL.parse(url)?.protocol !== "https:") throw new ProxyError("The proxy gave no address to sign in at");
	return { url, state };
}

/** Hands the proxy the address the browser ended at, and waits until it has the sign-in. */
export async function finishSignIn(
	proxy: ProxyAt,
	{ state, answer }: { readonly state: string; readonly answer: string },
): Promise<void> {
	const address = URL.parse(answer.trim());
	if (address === null) throw new ProxyError("That isn't an address. Copy all of the browser's address bar");
	if (address.searchParams.get("state") !== state)
		throw new ProxyError("That address is from another sign-in. Copy the one this sign-in ended at");
	await ask(proxy, "/oauth/callback", { method: "POST", body: { state, redirect_url: address.href } });
	for (let tries = 0; tries < DONE_TRIES; tries++) {
		const { status, error } = await ask<{ readonly status: string; readonly error?: string }>(
			proxy,
			`/oauth/status?state=${encodeURIComponent(state)}`,
		);
		if (status === "ok") return;
		if (status === "error") throw new ProxyError(error ?? "The sign-in failed");
		await new Promise((resolve) => setTimeout(resolve, 1_000));
	}
	throw new ProxyError("The proxy is still waiting for the provider. Look again in a minute");
}
