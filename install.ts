// A new proxy in Docker on this device, set up as Dan's: reached from this device alone, the subscription with the
// highest priority used first, a conversation kept on the one it started with.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { invalid } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { ask, type ProxyAt } from "./proxy.ts";

/** CLIProxyAPI v8.1.34, the version this plugin was written against. */
const IMAGE = "eceasy/cli-proxy-api@sha256:f5b2697cf0e36c1194cd2c9ce0ae95525f14a7ba96018df59b9983f7be97af32";
/** Pulling the image takes most of it. */
const START_MS = 5 * 60_000;
const ANSWER_TRIES = 30;

/** Runs a program with `args`; rejects with what it said. */
export type Run = (program: string, args: readonly string[]) => Promise<void>;

const run: Run = async (program, args) => {
	try {
		await promisify(execFile)(program, [...args], { timeout: START_MS });
	} catch (error) {
		const { stderr, message } = error as Error & { readonly stderr?: string };
		throw refusal((stderr?.trim() || message).slice(-500));
	}
};

/** Makes the proxy in `folder`, a new or empty one, and starts it; answers once it takes its key. */
export async function install(
	{ folder, port }: { readonly folder: string; readonly port: number },
	start: Run = run,
): Promise<ProxyAt> {
	if (!isAbsolute(folder)) throw refusal("the folder has to be a whole path");
	if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw refusal("the port has to be from 1024 to 65535");
	const there = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return [];
		throw refusal(error.message);
	});
	if (there.length > 0)
		throw invalid("args", `cliproxy: ${folder} isn't empty`, { message: messages.message("folderTaken", folder) });
	const key = randomBytes(32).toString("hex");
	for (const name of ["auths", "logs", "plugins"]) await mkdir(join(folder, name), { recursive: true, mode: 0o700 });
	const write = (name: string, text: string) => writeFile(join(folder, name), text, { mode: 0o600, flag: "wx" });
	await write("compose.yaml", composeFile(port));
	await write("config.yaml", configFile(key, randomBytes(32).toString("hex")));
	await write("management-key.txt", `${key}\n`);
	const compose = (...args: string[]) => start("docker", ["compose", "--project-directory", folder, ...args]);
	try {
		await compose("up", "--detach");
	} catch (error) {
		// So the same folder can be tried again, with another port say. All in it was made here.
		await compose("down").catch(() => undefined);
		await rm(folder, { recursive: true, force: true }).catch(() => undefined);
		throw error;
	}
	const proxy = { url: `http://127.0.0.1:${port}`, key };
	for (let tries = 1; ; tries++) {
		try {
			await ask(proxy, "/credentials");
			return proxy;
		} catch (error) {
			if (tries === ANSWER_TRIES) throw refusal(`it started, but: ${(error as Error).message}`);
			await new Promise((resolve) => setTimeout(resolve, 1_000));
		}
	}
}

function composeFile(port: number): string {
	// A name of its own: Compose would take another folder's proxy of the same name for this one, and replace it.
	return `name: roam-cliproxy-${randomBytes(4).toString("hex")}
services:
  cli-proxy-api:
    image: ${IMAGE}
    restart: unless-stopped
    pull_policy: if_not_present
    ports:
      # This device only. For your other devices: tailscale serve --bg --https=${port} http://127.0.0.1:${port}
      - 127.0.0.1:${port}:8317
    volumes:
      - ./config.yaml:/CLIProxyAPI/config.yaml
      - ./auths:/root/.cli-proxy-api
      - ./logs:/CLIProxyAPI/logs
      - ./plugins:/CLIProxyAPI/plugins
`;
}

function configFile(managementKey: string, clientKey: string): string {
	return `host: ''
port: 8317
remote-management:
  # Docker's own network counts as remote; the port is open to this device only.
  allow-remote: true
  # The proxy replaces it with its hash. The key itself is in management-key.txt.
  secret-key: ${managementKey}
  disable-control-panel: false
  disable-auto-update-panel: true
auth-dir: ~/.cli-proxy-api
api-keys:
  - ${clientKey}
logging-to-file: true
logs-max-total-size-mb: 512
usage-statistics-enabled: true
request-retry: 3
max-retry-credentials: 4
max-retry-interval: 30
routing:
  # The subscription with the highest priority until it is used up, then the next; a conversation stays where it is.
  strategy: fill-first
  session-affinity: true
  session-affinity-ttl: "1h"
quota-exceeded:
  switch-project: true
  switch-preview-model: false
`;
}

function refusal(words: string) {
	return invalid("args", `cliproxy: ${words}`, { message: messages.message("installFailed", words) });
}
