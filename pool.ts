// This Pi's pool from anywhere on the page: its board while the reader may see it, and the address of its view.
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useLinks, useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type PoolId, PoolKind } from "./contract.ts";

const INFO = ["info"] as const;
const READ = ["url", "board"] as const;

/** The pool; not held, and so not read from the proxy, unless `wanted`. */
export function usePool(wanted: boolean) {
	const links = useLinks();
	const listed = useThings(PI_WORKSPACE, { kind: PoolKind });
	const pool = listed.kind === "ready" ? (listed.rows[0]?.thing as PoolId | undefined) : undefined;
	const held = useThing(PoolKind, PI_WORKSPACE, wanted ? pool : undefined, READ);
	// A link names Pi's workspace by its own id, which `PI_WORKSPACE` isn't, and by default the app drawing the page.
	const place = useWorkspace(PI_WORKSPACE, INFO);
	const pi = place.kind === "ready" ? place.held.data.info.workspace : undefined;
	const path =
		pool === undefined || pi === undefined
			? undefined
			: links.href({ kind: "thing", workspace: pi, thing: pool }, { kind: "default" });
	return { held, path };
}
