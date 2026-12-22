// The card's form, in the conversation and the Inbox alike. A typed value lives in this component's state and goes to
// the server's `SecretAnswers.save` alone, never through the request's own `answer` (Pi stores those).

import { Button, Field, Form, IconButton, Input, Link, Stack, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type RequestFormProps,
	useAction,
	useHeld,
	useMessages,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { answered, pageUrl } from "./ask.ts";
import { SecretAnswers, type SecretField, type SecretRequest, VALUE_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./secret-form.module.css";

type Props = RequestFormProps<Static<typeof SecretRequest.input>, Static<typeof SecretRequest.answer>>;

const NOTHING = [] as const;

export function SecretForm(form: Props) {
	// A reread of the request keeps what is typed; a settled one shows no field.
	if (!form.canAnswer && !form.refreshing) return null;
	return <Fields {...form} />;
}

function Fields({ request, input, compact, canAnswer, pending, failed, decline }: Props) {
	const { t } = useMessages(messages);
	const hold = useHeld(SecretAnswers, { request }, NOTHING);
	const answers = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(answers);
	const [values, setValues] = useState<Readonly<Record<string, string>>>({});
	const busy = pending || action.pending;
	const ready = canAnswer && !busy && answers !== undefined && answered(input, values) !== undefined;
	const url = pageUrl(input.url);
	const save = async () => {
		if (!ready || answers === undefined) return;
		const typed = values;
		// Emptied before the card closes: a browser offers to keep a password field that leaves the page filled.
		setValues({});
		const result = await action.run((ctx) => answers.save({ values: typed }, ctx));
		if (result.kind !== "done") setValues(typed);
	};
	return (
		<Form autoComplete="off" onFormSubmit={() => void save()}>
			<Stack align="stretch" gap={compact ? "small" : "medium"}>
				{url === undefined ? null : (
					<Text className={styles.quiet}>
						<Link href={url.href} rel="noopener noreferrer" target="_blank" title={url.href}>
							{t("open", url.host)}
						</Link>
					</Text>
				)}
				{input.fields.map((field) => (
					<SecretInput
						disabled={busy}
						field={field}
						key={field.name}
						onChange={(value) => setValues((now) => ({ ...now, [field.name]: value }))}
						value={Object.hasOwn(values, field.name) ? values[field.name]! : ""}
					/>
				))}
				<Text className={styles.quiet}>{t("privacy")}</Text>
				{hold.kind === "failed" || hold.kind === "unavailable" ? <ErrorLine text={t("unavailable")} /> : null}
				<ErrorLine text={action.error ?? (failed ? t("saveFailed") : undefined)} />
				<Stack align="end">
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						<Button
							disabled={busy || !canAnswer}
							hierarchy="tertiary"
							onClick={() => {
								setValues({});
								void decline();
							}}
							type="button"
						>
							{t("decline")}
						</Button>
						<Button disabled={!ready} pending={busy} type="submit">
							{t("save")}
						</Button>
					</Stack>
				</Stack>
			</Stack>
		</Form>
	);
}

function SecretInput({
	field,
	value,
	disabled,
	onChange,
}: {
	readonly field: SecretField;
	readonly value: string;
	readonly disabled: boolean;
	readonly onChange: (value: string) => void;
}) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(false);
	const secret = field.secret !== false;
	const name = field.label ?? field.name;
	return (
		<Field.Root disabled={disabled}>
			<Field.Label>{field.optional === true ? t("optional", name) : name}</Field.Label>
			<div className={styles.field}>
				<Input
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					data-1p-ignore=""
					data-bwignore=""
					data-lpignore="true"
					maxLength={VALUE_MAX}
					onChange={(event) => onChange(event.currentTarget.value)}
					placeholder={field.placeholder ?? (secret ? t("placeholder") : undefined)}
					spellCheck={false}
					type={secret && !shown ? "password" : "text"}
					value={value}
				/>
				{secret ? (
					<IconButton
						aria-label={t(shown ? "hide" : "show", name)}
						aria-pressed={shown}
						disabled={disabled}
						onClick={() => setShown(!shown)}
						type="button"
					>
						{shown ? <VisibilityOffIcon /> : <VisibilityIcon />}
					</IconButton>
				) : null}
			</div>
		</Field.Root>
	);
}
