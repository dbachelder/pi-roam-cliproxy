// A sign-in, in two steps: the provider's page in a new tab, then the address it ended at, pasted here.
import { Button, ButtonLink, Form, Modal, Text } from "@earendil-works/elanor-react";
import {
	type Access,
	ErrorLine,
	InputRow,
	OpenInNewIcon,
	RowList,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Account, PoolKind, SignInProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sign-in-modal.module.css";

/** Whose sign-in: a new subscription's, or `account`'s again. */
export type SignInAsked = { readonly provider: SignInProvider; readonly account?: Account };

type Manage = Access<typeof PoolKind.contract, "manage">;

export function SignInModal({
	asked: { provider, account },
	manage,
	onClose,
}: {
	readonly asked: SignInAsked;
	readonly manage: Manage;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const starting = useAction(manage);
	const finishing = useAction(manage);
	const [started, setStarted] = useState<{ readonly url: string; readonly state: string }>();
	const [answer, setAnswer] = useState("");
	const start = () =>
		starting.run(async (ctx) => {
			setStarted(
				await manage.startSignIn({ provider, ...(account === undefined ? {} : { account: account.name }) }, ctx),
			);
			setAnswer("");
		});
	const finish = () =>
		started !== undefined &&
		finishing.run(async (ctx) => {
			await manage.finishSignIn({ state: started.state, answer }, ctx);
			onClose();
		});
	const close = () => {
		// The proxy forgets one left open by itself after half an hour.
		if (started !== undefined) void starting.run((ctx) => manage.cancelSignIn({ state: started.state }, ctx));
		onClose();
	};
	return (
		<Modal.Root open onOpenChange={(open) => !open && close()}>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup data-cliproxy-sign-in={provider}>
						<Modal.Title>{t("signInTo", t(provider))}</Modal.Title>
						<Form onFormSubmit={() => void finish()}>
							<Modal.Body className={styles.steps}>
								<Modal.Description>
									{account === undefined ? t("signInNew") : t("signInAs", account.label)}
								</Modal.Description>
								<Text>{t("stepOpen")}</Text>
								{started === undefined ? (
									<Button className={styles.open} pending={starting.pending} onClick={() => void start()}>
										{t("getLink")}
									</Button>
								) : (
									<ButtonLink
										className={styles.open}
										href={started.url}
										iconEnd={<OpenInNewIcon />}
										rel="noreferrer"
										target="_blank"
									>
										{t("openPage")}
									</ButtonLink>
								)}
								{started !== undefined && (
									<>
										<Text>{t("stepPaste")}</Text>
										<RowList>
											<InputRow
												label={t("address")}
												onChange={setAnswer}
												placeholder="http://localhost…"
												value={answer}
											/>
										</RowList>
									</>
								)}
								<ErrorLine text={finishing.error ?? starting.error} />
							</Modal.Body>
							<Modal.Actions>
								<Button hierarchy="secondary" onClick={close}>
									{t("cancel")}
								</Button>
								{finishing.error !== undefined && (
									<Button hierarchy="secondary" pending={starting.pending} onClick={() => void start()}>
										{t("again")}
									</Button>
								)}
								<Button
									disabled={started === undefined || answer.trim() === ""}
									pending={finishing.pending}
									type="submit"
								>
									{t("finish")}
								</Button>
							</Modal.Actions>
						</Form>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}
