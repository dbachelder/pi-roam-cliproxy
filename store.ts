// What the pool keeps: its proxy's address, and its management key in `Secrets` (only the key's token is here). The key
// goes from there to the proxy and nowhere else.
import {
	type Context,
	type Ctx,
	invalid,
	obj,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	str,
} from "@earendil-works/pi-roam/v1";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { type PoolId, PoolKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { cliproxyPlugin } from "./plugin.ts";
import type { ProxyAt } from "./proxy.ts";

/** The connected proxy; both "": none. */
export const Connection = cliproxyPlugin.thingValue(PoolKind, "connection", {
	version: 1,
	schema: obj({ url: str(), token: str() }),
	empty: { url: "", token: "" },
});

/** The pool's connection as one object of the server uses it; bound in a factory. */
export function connectionOf(self: Self<PiRoamPrincipal>, thing: PoolId) {
	const kept = Connection.at(self, thing);
	const secrets: Reference<typeof Secrets> = self.get(Secrets, {});
	return {
		value: kept.value,
		/** Runs `use` with the connected proxy; refused while there is none. */
		async use<T>(use: (proxy: ProxyAt) => Promise<T>, ctx: Context): Promise<T> {
			const { url, token } = kept.value.value;
			if (token === "")
				throw invalid("args", "cliproxy: no proxy is connected", { message: messages.message("notConnected") });
			return withSecret(secrets, { thing, token }, (key) => use({ url, key: new TextDecoder().decode(key) }), ctx);
		},
		/** Keeps `proxy` in place of the one before. */
		async set({ url, key }: ProxyAt, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
			const before = kept.value.value.token;
			const value = new TextEncoder().encode(key);
			const token = await secrets.put({ thing, value }, ctx);
			value.fill(0);
			await kept.update(() => ({ url, token }), ctx);
			if (before !== "") await secrets.remove({ thing, token: before }, ctx);
		},
		async clear(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
			const { token } = kept.value.value;
			await kept.update(() => ({ url: "", token: "" }), ctx);
			if (token !== "") await secrets.remove({ thing, token }, ctx);
		},
	};
}
