// Home's tile: opens the board, and says when subscriptions need a person. None for whoever may not see them.
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages, useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { NEEDS_YOU, type PoolId, PoolKind } from "./contract.ts";
import { messages } from "./messages.ts";

const INFO = ["info"] as const;

/** Three meters, filled to different lengths. */
const METERS: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "cyan"],
		[0, 1, "cyan"],
		[0, 2, "cyan"],
		[0, 3, "cyan"],
		[2, 0, "yellow"],
		[2, 1, "yellow"],
		[4, 0, "coral"],
		[4, 1, "coral"],
		[4, 2, "coral"],
		[4, 3, "coral"],
		[4, 4, "coral"],
	],
};

export function PoolTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const listed = useThings(PI_WORKSPACE, { kind: PoolKind });
	const pool = listed.kind === "ready" ? (listed.rows[0]?.thing as PoolId | undefined) : undefined;
	const held = useThing(PoolKind, PI_WORKSPACE, pool, ["board"]);
	// A link names Pi's workspace by its own id, which `PI_WORKSPACE` isn't, and by default Home as the app to show it.
	const place = useWorkspace(PI_WORKSPACE, INFO);
	const pi = place.kind === "ready" ? place.held.data.info.workspace : undefined;
	const path =
		pool === undefined || pi === undefined
			? undefined
			: links.href({ kind: "thing", workspace: pi, thing: pool }, { kind: "default" });
	const waiting =
		held.kind === "ready"
			? held.held.data.board.accounts.filter(({ health }) => NEEDS_YOU.includes(health)).length
			: 0;
	const title = waiting > 0 ? t("tileNeedsYou", waiting) : t("kindTitle");
	const shown = held.kind === "ready";
	useLayoutEffect(() => {
		onTile(shown && path !== undefined ? { title, glyph: METERS, path } : null);
	}, [onTile, shown, title, path]);
	return null;
}
