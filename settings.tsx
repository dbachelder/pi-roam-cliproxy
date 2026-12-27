// The pool's Settings: the proxy it reads (one that runs already, or a new one made here), and the models of it this Pi
// offers. The key is typed in and never read back.
import { Button, Form, Stack, Text } from "@earendil-works/elanor-react";
import {
	type Access,
	CheckRow,
	ConfirmSheet,
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Model, PoolKind } from "./contract.ts";
import { messages } from "./messages.ts";

type Manage = Access<typeof PoolKind.contract, "manage">;
type Props = ThingSettingsProps<typeof PoolKind, ["url"]>;

const FIRST_URL = "http://127.0.0.1:8317";
const FIRST_FOLDER = "/home/you/cli-proxy-api";

export function PoolStatus({ held }: Props) {
	const { t } = useMessages(messages);
	return <Text>{t(held.data.url === "" ? "notConnectedStatus" : "connected")}</Text>;
}

export function PoolSettings({ held, readOnly }: Props) {
	const { url } = held.data;
	const manage = readOnly ? undefined : held.can.manage;
	if (manage === undefined) return null;
	return (
		<Stack align="stretch" gap="large">
			<Connect key={url} manage={manage} url={url} />
			{url === "" ? <Make manage={manage} /> : <Models manage={manage} />}
		</Stack>
	);
}

function Connect({ manage, url }: { readonly manage: Manage; readonly url: string }) {
	const { t } = useMessages(messages);
	const connecting = useAction(manage);
	const [address, setAddress] = useState(url === "" ? FIRST_URL : url);
	const [key, setKey] = useState("");
	const [leaving, setLeaving] = useState(false);
	const connect = () =>
		connecting.run(async (ctx) => {
			await manage.connect({ url: address, ...(key.trim() === "" ? {} : { key }) }, ctx);
			setKey("");
		});
	return (
		<Form aria-label={t("proxy")} onFormSubmit={() => void connect()}>
			<Stack align="stretch" gap="small">
				<RowHeading>{t("proxy")}</RowHeading>
				<RowList>
					<InputRow label={t("proxyAddress")} onChange={setAddress} value={address} />
					<InputRow
						label={t("proxyKey")}
						onChange={setKey}
						placeholder={t(url === "" ? "keyMissing" : "keyKept")}
						secret
						value={key}
					/>
				</RowList>
				<RowNote>{t("connectNote")}</RowNote>
				<ErrorLine text={connecting.error} />
				<Stack direction="row" gap="small">
					{url !== "" && (
						<Button hierarchy="secondary" onClick={() => setLeaving(true)}>
							{t("disconnect")}
						</Button>
					)}
					<Button
						disabled={key.trim() === "" && (url === "" || address === url)}
						pending={connecting.pending}
						type="submit"
					>
						{t("connect")}
					</Button>
				</Stack>
			</Stack>
			{leaving && (
				<ConfirmSheet
					act={t("disconnect")}
					onClose={() => setLeaving(false)}
					onConfirm={(ctx) => manage.disconnect(ctx)}
					text={t("disconnectText")}
					title={t("disconnectTitle")}
				/>
			)}
		</Form>
	);
}

function Make({ manage }: { readonly manage: Manage }) {
	const { t } = useMessages(messages);
	const making = useAction(manage);
	const [folder, setFolder] = useState("");
	const [port, setPort] = useState("8317");
	return (
		<Form
			aria-label={t("newProxy")}
			onFormSubmit={() =>
				void making.run((ctx) => manage.install({ folder: folder.trim(), port: Number(port) }, ctx))
			}
		>
			<Stack align="stretch" gap="small">
				<RowHeading>{t("newProxy")}</RowHeading>
				<RowNote>{t("newProxyNote")}</RowNote>
				<RowList>
					<InputRow label={t("folder")} onChange={setFolder} placeholder={FIRST_FOLDER} value={folder} />
					<InputRow label={t("port")} onChange={setPort} value={port} />
				</RowList>
				<ErrorLine text={making.error} />
				<Stack direction="row" gap="small">
					<Button disabled={folder.trim() === ""} hierarchy="secondary" pending={making.pending} type="submit">
						{t("make")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}

function Models({ manage }: { readonly manage: Manage }) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const [offered, setOffered] = useState<{ readonly file: string; readonly models: readonly Model[] }>();
	const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
	const [saved, setSaved] = useState(false);
	const load = () =>
		action.run(async (ctx) => {
			const { file, models } = await manage.models(ctx);
			// The chosen ones first: the list is long.
			setOffered({ file, models: [...models.filter(({ on }) => on), ...models.filter(({ on }) => !on)] });
			setPicked(new Set(models.filter(({ on }) => on).map(({ id }) => id)));
		});
	const save = () =>
		action.run(async (ctx) => {
			await manage.setModels({ ids: [...picked] }, ctx);
			setSaved(true);
		});
	const pick = (id: string, on: boolean) => {
		setSaved(false);
		setPicked((now) => new Set(on ? [...now, id] : [...now].filter((each) => each !== id)));
	};
	return (
		<Stack align="stretch" gap="small">
			<RowHeading>{t("models")}</RowHeading>
			{offered !== undefined && (
				<>
					<RowNote>{t("modelsNote", offered.file)}</RowNote>
					<RowList>
						{offered.models.map(({ id, name, provider }) => (
							<CheckRow
								key={id}
								checked={picked.has(id)}
								description={t(provider)}
								label={name}
								onChange={(on) => pick(id, on)}
							/>
						))}
					</RowList>
				</>
			)}
			<ErrorLine text={action.error} />
			{saved && <Text>{t("modelsSaved")}</Text>}
			<Stack direction="row" gap="small">
				{offered === undefined ? (
					<Button hierarchy="secondary" onClick={() => void load()} pending={action.pending}>
						{t("chooseModels")}
					</Button>
				) : (
					<Button disabled={saved} onClick={() => void save()} pending={action.pending}>
						{t("saveModels")}
					</Button>
				)}
			</Stack>
		</Stack>
	);
}
