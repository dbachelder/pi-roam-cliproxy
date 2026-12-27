import { cp, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The plugin in a folder of its own: here, Pi's built-in plugins in `node_modules` would lie inside it. */
export async function pluginCopy(): Promise<string> {
	const copy = await mkdtemp(join(tmpdir(), "cliproxy-plugin-"));
	for (const name of await readdir(ROOT))
		if (/\.(tsx?|css|json)$/.test(name) && name !== "package-lock.json") await cp(join(ROOT, name), join(copy, name));
	return copy;
}
