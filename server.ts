// The server's part: the reader of the proxy, and the pool kind over it (an Admin's; `contract.ts`).
import {
	type Caller,
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { PoolKind } from "./contract.ts";
import { install } from "./install.ts";
import { messages } from "./messages.ts";
import { modelsOf, setModels } from "./models.ts";
import { addressOf, ask, ProxyError } from "./proxy.ts";
import { PoolReader, serveReader } from "./reader.ts";
import { finishSignIn, startSignIn } from "./sign-in.ts";
import { Connection, connectionOf } from "./store.ts";

export default defineFacet((host) => {
	serveReader(host);
	thingServer(host, PoolKind, {
		values: [Connection],
		implement: ({ thing, caller, self }) => {
			const connection = connectionOf(self, thing);
			const reader = self.get(PoolReader, { pool: thing });
			const runtime = self.registry(ServerRuntime);
			/** The Pi's own models.json, where its config reader looks for it. */
			const modelsFile = async (ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const reports = await runtime.value.config.reports(ctx);
				const file = reports.find(({ name }) => name === "models.json")?.layers.find(({ layer }) => layer === "pi")
					?.looked[0];
				if (file === undefined) throw new Error("cliproxy: this Pi reads no models.json");
				return file;
			};
			return {
				url: () => self.derive([connection.value], ([{ url }]) => url),
				board: () => reader.board,
				refresh: (ctx) => reader.refresh(ctx),
				connect: async ({ url: typed, key }, ctx) => {
					const url = addressOf(typed);
					const now = connection.value.value;
					// The kept key was given for one address: whoever names another has to know its key.
					if (key === undefined && url !== now.url)
						throw invalid("args", "cliproxy: another address needs its key too", {
							message: messages.message("keyNeeded"),
						});
					await told(async () => {
						if (key === undefined) await connection.use((proxy) => ask(proxy, "/credentials"), ctx);
						else {
							const proxy = { url, key: key.trim() };
							await ask(proxy, "/credentials", { signal: ctx.abortSignal });
							await connection.set(proxy, ctx);
						}
					});
					return reader.refresh(ctx);
				},
				disconnect: async (ctx) => {
					await connection.clear(ctx);
					return reader.refresh(ctx);
				},
				install: async (where, ctx) => {
					await ownerOnly(caller, ctx);
					await connection.set(await install(where), ctx);
					return reader.refresh(ctx);
				},
				startSignIn: (asked, ctx) => told(() => connection.use((proxy) => startSignIn(proxy, asked), ctx)),
				finishSignIn: async (answer, ctx) => {
					await told(() => connection.use((proxy) => finishSignIn(proxy, answer), ctx));
					return reader.refresh(ctx);
				},
				cancelSignIn: async ({ state }, ctx) => {
					const path = `/oauth/session?state=${encodeURIComponent(state)}`;
					await told(() => connection.use((proxy) => ask(proxy, path, { method: "DELETE" }), ctx));
					return null;
				},
				models: (ctx) =>
					told(async () => {
						const file = await modelsFile(ctx);
						return { file, models: await connection.use((proxy) => modelsOf(proxy, file), ctx) };
					}),
				setModels: async ({ ids }, ctx) => {
					// models.json may name programs to run for a key.
					await ownerOnly(caller, ctx);
					const file = await modelsFile(ctx);
					await told(() => connection.use((proxy) => setModels(proxy, file, ids), ctx));
					return null;
				},
			};
		},
	});
});

/** Runs `act`, with the proxy's refusal in words a person is shown. */
async function told<T>(act: () => Promise<T>): Promise<T> {
	try {
		return await act();
	} catch (error) {
		if (error instanceof ProxyError)
			throw invalid("args", `cliproxy: ${error.message}`, { message: messages.message("proxySaid", error.message) });
		throw error;
	}
}

/** Refuses a caller who isn't an owner: what runs on this device and what its models.json holds is theirs. */
async function ownerOnly(caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (caller.kind === "person") {
		const key = callerKey({ kind: "person", person: caller.person, name: "" });
		if ((await ctx.get(OwnerAccess, { callerKey: key })).owner.value) return;
	}
	throw forbidden("cliproxy: only an owner may do this", { message: messages.message("ownersOnly") });
}
