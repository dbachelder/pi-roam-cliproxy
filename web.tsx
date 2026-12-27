// The page's part: the usage board, the proxy's set up in Settings, Home's tile, the limits
// below a session's composer, and the texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, MonitoringIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { ComposerFooterView } from "@earendil-works/pi-roam/v1/web/transcript";
import { BoardScreen } from "./board.tsx";
import { PoolKind, PoolView } from "./contract.ts";
import { LimitsFooter } from "./footer.tsx";
import { messages } from "./messages.ts";
import { cliproxyPlugin } from "./plugin.ts";
import { PoolSettings, PoolStatus } from "./settings.tsx";
import { PoolTile } from "./tile.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, PoolKind, {
		title: messages.message("kindTitle"),
		icon: MonitoringIcon,
		configuration: true,
		views: [
			{
				id: PoolView,
				title: messages.message("view"),
				area: "main",
				component: BoardScreen,
				read: ["url", "board"],
			},
		],
		settings: { component: PoolSettings, read: ["url"] },
		status: { component: PoolStatus, read: ["url"] },
	});
	homePart(self, { slot: "tile", part: cliproxyPlugin.id("tile"), component: PoolTile });
	self.contribute(Components, [componentOf(ComposerFooterView, LimitsFooter, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
