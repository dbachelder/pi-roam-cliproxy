// Home's tile: opens the board, and says when subscriptions need a person. None for whoever may not see them.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { NEEDS_YOU } from "./contract.ts";
import { messages } from "./messages.ts";
import { usePool } from "./pool.ts";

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
	const { held, path } = usePool(true);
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
