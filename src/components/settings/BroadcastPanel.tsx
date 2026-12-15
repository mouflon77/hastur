import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { enhanceBroadcastFn, sendBroadcastFn } from "#/server/notices";

const TITLE_MAX = 120;
const BODY_MAX = 2000;
const NOTES_MAX = 2000;

export function BroadcastPanel() {
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
	const [notes, setNotes] = useState("");
	const [alsoEmail, setAlsoEmail] = useState(false);
	const [status, setStatus] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [enhancing, setEnhancing] = useState(false);
	const send = useServerFn(sendBroadcastFn);
	const enhance = useServerFn(enhanceBroadcastFn);

	return (
		<form
			className="space-y-3"
			onSubmit={(event) => {
				event.preventDefault();
				setError(null);
				setStatus(null);
				setPending(true);
				send({ data: { title, body, email: alsoEmail } })
					.then((result) => {
						setTitle("");
						setBody("");
						setNotes("");
						setAlsoEmail(false);
						const people = `${result.sent} ${result.sent === 1 ? "person" : "people"}`;
						const mailed =
							result.emailed > 0
								? ` Emailed ${result.emailed} beta tester${result.emailed === 1 ? "" : "s"}.`
								: alsoEmail
									? " No emails sent."
									: "";
						setStatus(`Sent to ${people}.${mailed}`);
						setError(result.emailError);
					})
					.catch((reason: unknown) => {
						setError(
							reason instanceof Error ? reason.message : "Could not send.",
						);
					})
					.finally(() => setPending(false));
			}}
		>
			<label className="block text-xs font-semibold">
				Notes for AI
				<span className="ml-1 font-normal text-muted-foreground">(optional)</span>
				<textarea
					value={notes}
					maxLength={NOTES_MAX}
					rows={3}
					placeholder="Rough bullets or facts. Enhance fills title + message."
					onChange={(event) => setNotes(event.target.value)}
					className="mt-1 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-normal outline-none focus:border-brand"
				/>
			</label>
			<div className="flex flex-wrap items-center gap-2">
				<button
					type="button"
					className="rounded-full border border-brand/35 bg-brand/10 px-3 py-1.5 text-xs font-bold tracking-wide text-brand disabled:opacity-50"
					disabled={enhancing || pending || notes.trim().length < 3}
					onClick={() => {
						setError(null);
						setStatus(null);
						setEnhancing(true);
						enhance({
							data: {
								notes,
								title: title || null,
								body: body || null,
							},
						})
							.then((draft) => {
								setTitle(draft.title);
								setBody(draft.body);
								setStatus("Draft filled from notes. Edit before sending.");
							})
							.catch((reason: unknown) => {
								setError(
									reason instanceof Error
										? reason.message
										: "Could not enhance.",
								);
							})
							.finally(() => setEnhancing(false));
					}}
				>
					{enhancing ? "Writing…" : "Enhance with AI"}
				</button>
				<span className="text-[11px] text-muted-foreground">
					Uses Gemini. You still review and send.
				</span>
			</div>
			<label className="block text-xs font-semibold">
				Title
				<input
					value={title}
					maxLength={TITLE_MAX}
					required
					onChange={(event) => setTitle(event.target.value)}
					className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-normal outline-none focus:border-brand"
				/>
				<span className="mt-1 block text-[11px] font-normal text-muted-foreground">
					{title.length}/{TITLE_MAX}
				</span>
			</label>
			<label className="block text-xs font-semibold">
				Message
				<textarea
					value={body}
					maxLength={BODY_MAX}
					required
					rows={6}
					onChange={(event) => setBody(event.target.value)}
					className="mt-1 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-normal outline-none focus:border-brand"
				/>
				<span className="mt-1 block text-[11px] font-normal text-muted-foreground">
					{body.length}/{BODY_MAX}
				</span>
			</label>
			<label className="flex items-start gap-2 text-[12px] text-foreground">
				<input
					type="checkbox"
					className="mt-0.5 accent-brand"
					checked={alsoEmail}
					onChange={(event) => setAlsoEmail(event.target.checked)}
				/>
				<span>
					Also send as an email to beta testers
					<span className="mt-0.5 block text-[11px] text-muted-foreground">
						Uses the hastur message template. Emails every approved member and
						admin (beta audience).
					</span>
				</span>
			</label>
			<button
				type="submit"
				className="btn-amber text-xs tracking-wide"
				disabled={pending || enhancing}
			>
				{pending ? "Sending…" : "Send to everyone"}
			</button>
			{status ? (
				<p className="text-xs text-muted-foreground">{status}</p>
			) : null}
			{error ? <p className="text-xs text-rose-200">{error}</p> : null}
		</form>
	);
}
