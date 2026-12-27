// The one reader of the proxy, shared by every open page. It lives while someone holds it, so with none open nothing is
// asked. The proxy is asked often; the providers, who limit such questions, seldom, or when a person presses Refresh.
import {
	BACKGROUND_CONTEXT,
	type Context,
	type FacetHost,
	method,
	nul,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { accountsOf, type Credential, type Read } from "./accounts.ts";
import { Board, PoolId } from "./contract.ts";
import { cliproxyPlugin } from "./plugin.ts";
import { ask, ProviderError, type ProxyAt } from "./proxy.ts";
import { connectionOf } from "./store.ts";
import { type AskUsage, USAGE } from "./usage.ts";

const PROXY_EVERY_MS = 60_000;
const USAGE_EVERY_MS = 10 * 60_000;
/** What a provider told, and when it was asked: one that fails isn't asked more often. */
type Asked = Read & { readonly askedAt: number };
const NOTHING: Board = { accounts: [] };

export const PoolReader = cliproxyPlugin.local("reader", {
	version: 1,
	params: { pool: PoolId },
	members: {
		board: Board,
		/** Reads everything now, or joins the reading of everything under way. */
		refresh: method(undefined, nul()),
	},
});

/** Serves the reader on `host`; `usage`: how each provider is asked (a test's stand-ins). */
export function serveReader(host: FacetHost<PiRoamPrincipal>, usage: Readonly<Record<string, AskUsage>> = USAGE): void {
	/** What was read last, for the next opening; another proxy's is dropped. */
	let kept: { readonly url: string; readonly board: Board; readonly reads: Map<string, Asked> } = {
		url: "",
		board: NOTHING,
		reads: new Map(),
	};
	host.serve(PoolReader, ({ pool }, self) => {
		const connection = connectionOf(self, pool);
		const board = self.writable<Board>(kept.board);
		let timer: ReturnType<typeof setTimeout> | undefined;
		let under: { readonly all: boolean; readonly done: Promise<void> } | undefined;
		let stopped = false;

		const read = async (all: boolean, ctx: Context): Promise<void> => {
			if (stopped) return;
			const { url, token } = connection.value.value;
			if (url !== kept.url) kept = { url, board: NOTHING, reads: new Map() };
			const mine = kept;
			const show = (next: Board) => {
				// Nobody holds this any more, or the proxy was changed under this reading: what it read is another's.
				if (stopped || kept.reads !== mine.reads || connection.value.value.url !== url) return;
				kept = { ...mine, board: next };
				board.set(next);
			};
			if (token === "") return show(NOTHING);
			try {
				await connection.use(async (proxy) => {
					const { files } = await ask<{ readonly files: readonly Credential[] }>(proxy, "/credentials");
					const at = Date.now();
					const tell = () => show({ at, accounts: accountsOf(files, mine.reads, Date.now()) });
					tell();
					const due = files.filter(({ auth_index: index, disabled, requires_sign_in: gone }) => {
						const last = mine.reads.get(index)?.askedAt ?? 0;
						return disabled !== true && gone !== true && (all || last + USAGE_EVERY_MS <= at);
					});
					await Promise.all(
						due.map(async (credential) => {
							const asked = usage[credential.provider];
							if (asked === undefined) return;
							const before = mine.reads.get(credential.auth_index) ?? {};
							mine.reads.set(credential.auth_index, {
								askedAt: at,
								...(await usageOf(asked, proxy, credential, before)),
							});
						}),
					);
					if (due.length > 0) tell();
				}, ctx);
			} catch (error) {
				show({ ...kept.board, error: error instanceof Error ? error.message : String(error) });
			}
		};
		const run = async (all: boolean, ctx: Context): Promise<void> => {
			// A full reading isn't answered by a partial one under way: it comes after.
			while (under !== undefined) {
				const { all: whole, done } = under;
				await done;
				if (whole || !all) return;
			}
			clearTimeout(timer);
			const done = read(all, ctx).finally(() => {
				under = undefined;
				if (!stopped) timer = setTimeout(() => void run(false, BACKGROUND_CONTEXT), PROXY_EVERY_MS);
			});
			under = { all, done };
			await done;
		};
		self.open(
			async () => void run(false, BACKGROUND_CONTEXT),
			() => {
				stopped = true;
				clearTimeout(timer);
			},
		);
		return {
			board: self.derive([board], ([now]) => now),
			refresh: async (ctx) => {
				await run(true, ctx);
				return null;
			},
		};
	});
}

/** A subscription's usage now; where the provider doesn't tell, why, beside what it told before. */
async function usageOf(asked: AskUsage, proxy: ProxyAt, credential: Credential, before: Read): Promise<Read> {
	try {
		const subscription = {
			index: credential.auth_index,
			chatgptAccount: credential.id_token?.chatgpt_account_id ?? undefined,
		};
		return { at: Date.now(), usage: await asked(proxy, subscription) };
	} catch (error) {
		return {
			...(before.at === undefined ? {} : { at: before.at }),
			...(before.usage === undefined ? {} : { usage: before.usage }),
			error: error instanceof Error ? error.message : String(error),
			refused: error instanceof ProviderError && error.status === 401,
		};
	}
}
