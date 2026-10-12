import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { sendBroadcastFn } from "#/server/notices";

export function BroadcastPanel() {
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
	const [alsoEmail, setAlsoEmail] = useState(false);
	const [status, setStatus] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const send = useServerFn(sendBroadcastFn);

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
						setAlsoEmail(false);
						const people = `${result.sent} ${result.sent === 1 ? "person" : "people"}`;
						const mailed =
							result.emailed > 0
								? ` Emailed ${result.emailed}.`
								: alsoEmail
									? " No emails sent — nobody has opted in."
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
				Title
				<input
					value={title}
					maxLength={80}
					required
					onChange={(event) => setTitle(event.target.value)}
					className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-normal outline-none focus:border-brand"
				/>
			</label>
			<label className="block text-xs font-semibold">
				Message
				<textarea
					value={body}
					maxLength={280}
					required
					rows={3}
					onChange={(event) => setBody(event.target.value)}
					className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-normal outline-none focus:border-brand"
				/>
			</label>
			<label className="flex items-start gap-2 text-[12px] text-foreground">
				<input
					type="checkbox"
					className="mt-0.5 accent-brand"
					checked={alsoEmail}
					onChange={(event) => setAlsoEmail(event.target.checked)}
				/>
				<span>
					Also send as an email
					<span className="mt-0.5 block text-[11px] text-muted-foreground">
						Uses the hastur message template. Email goes only to people who opted
						in under their profile.
					</span>
				</span>
			</label>
			<button
				type="submit"
				className="btn-amber text-xs tracking-wide"
				disabled={pending}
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
