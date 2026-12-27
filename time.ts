// Times as a person says them.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { messages } from "./messages.ts";

const HOUR = 60;
const DAY = 24 * HOUR;

/** A length of time in its two largest units: `2d 4h`, `3h 10m`, `5m`. */
export function lengthOf(ms: number): string {
	const minutes = Math.max(1, Math.round(ms / 60_000));
	const [days, hours, rest] = [Math.floor(minutes / DAY), Math.floor((minutes % DAY) / HOUR), minutes % HOUR];
	const parts = days > 0 ? [`${days}d`, hours > 0 && `${hours}h`] : [hours > 0 && `${hours}h`, rest > 0 && `${rest}m`];
	return parts.filter(Boolean).join(" ");
}

/** A time near now by its weekday, a farther one by its date. */
export function timeAt(at: number, now: number): string {
	const near = Math.abs(at - now) < 6 * DAY * 60_000;
	return new Date(at).toLocaleString(undefined, {
		...(near ? { weekday: "short" } : { day: "numeric", month: "short" }),
		hour: "numeric",
		minute: "2-digit",
	});
}

export function dayAt(at: number): string {
	return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function useAgo(now: number): (at: number) => string {
	const { t } = useMessages(messages);
	return (at) => (now - at < 60_000 ? t("now") : t("ago", lengthOf(now - at)));
}

export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}
