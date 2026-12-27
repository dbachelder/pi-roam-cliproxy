// A new proxy's folder, with a stand-in for Docker: what is written, for whom, and that nothing is overwritten.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { install } from "../install.ts";
import { standInProxy } from "./stand-in-proxy.ts";

it("writes a proxy open to this device only, with keys only its owner reads", async (t) => {
	const parent = await mkdtemp(join(tmpdir(), "cliproxy-install-"));
	t.after(() => rm(parent, { recursive: true }));
	const folder = join(parent, "proxy");
	const ran: string[] = [];
	const proxy = await standInProxy();
	t.after(proxy.close);
	const { port } = new URL(proxy.url);
	const start = async (program: string, args: readonly string[]) => {
		ran.push([program, ...args].join(" "));
		proxy.key = (await readFile(join(folder, "management-key.txt"), "utf8")).trim();
	};
	const made = await install({ folder, port: Number(port) }, start);
	assert.deepEqual(ran, [`docker compose --project-directory ${folder} up --detach`]);
	const key = (await readFile(join(folder, "management-key.txt"), "utf8")).trim();
	assert.match(key, /^[0-9a-f]{64}$/);
	assert.deepEqual(made, { url: proxy.url, key });
	const config = await readFile(join(folder, "config.yaml"), "utf8");
	assert.ok(config.includes(`secret-key: ${key}`));
	assert.match(await readFile(join(folder, "compose.yaml"), "utf8"), new RegExp(`- 127\\.0\\.0\\.1:${port}:8317`));
	for (const name of ["config.yaml", "management-key.txt"])
		assert.equal((await stat(join(folder, name))).mode & 0o777, 0o600);
});

it("refuses a folder with something in it", async (t) => {
	const folder = await mkdtemp(join(tmpdir(), "cliproxy-install-"));
	t.after(() => rm(folder, { recursive: true }));
	await writeFile(join(folder, "config.yaml"), "mine");
	await assert.rejects(
		install({ folder, port: 9_317 }, async () => assert.fail("started")),
		/isn't empty/,
	);
	assert.equal(await readFile(join(folder, "config.yaml"), "utf8"), "mine");
});

it("leaves nothing behind when Docker fails, so the folder can be tried again", async (t) => {
	const parent = await mkdtemp(join(tmpdir(), "cliproxy-install-"));
	t.after(() => rm(parent, { recursive: true }));
	const folder = join(parent, "proxy");
	const stop = new Error("the port is taken");
	await assert.rejects(
		install({ folder, port: 9_317 }, async () => {
			throw stop;
		}),
		stop,
	);
	await assert.rejects(stat(folder), { code: "ENOENT" });
});
