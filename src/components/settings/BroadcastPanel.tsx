import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { sendBroadcastFn } from "#/server/notices";

export function BroadcastPanel() {
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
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
				send({ data: { title, body } })
					.then((result) => {
						setTitle("");
						setBody("");
						setStatus(
							`Sent to ${result.sent} ${result.sent === 1 ? "person" : "people"}.`,
						);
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
