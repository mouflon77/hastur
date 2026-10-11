import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, useTransition } from "react";
import { BetaTesterBadge } from "#/components/brand/Hastur";
import type { MemberUser } from "#/data/queries/members";
import { formatLoginTime } from "#/lib/terms";
import {
	addMemberFn,
	deleteMemberFn,
	listMembersFn,
	revokeMemberHandleFn,
	setMemberHandleFn,
} from "#/server/auth";

export function MembersPanel() {
	const list = useServerFn(listMembersFn);
	const add = useServerFn(addMemberFn);
	const remove = useServerFn(deleteMemberFn);
	const saveHandle = useServerFn(setMemberHandleFn);
	const revokeHandle = useServerFn(revokeMemberHandleFn);
	const [members, setMembers] = useState<MemberUser[] | null>(null);
	const [email, setEmail] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, start] = useTransition();

	useEffect(() => {
		let cancelled = false;
		list()
			.then((rows) => {
				if (!cancelled) setMembers(rows);
			})
			.catch((err: unknown) => {
				if (!cancelled) {
					setError(
						err instanceof Error ? err.message : "Could not load members",
					);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [list]);

	return (
		<section className="space-y-4">
			{error ? <p className="text-xs text-red-400">{error}</p> : null}
			<ul className="space-y-2">
				{(members ?? []).map((member) => (
					<MemberRow
						key={member.id}
						member={member}
						pending={pending}
						onError={setError}
						onRemove={() =>
							start(async () => {
								setError(null);
								try {
									await remove({ data: { email: member.email } });
									setMembers(await list());
								} catch (err) {
									setError(
										err instanceof Error ? err.message : "Remove failed",
									);
								}
							})
						}
						onSave={(name) =>
							start(async () => {
								setError(null);
								try {
									setMembers(
										await saveHandle({ data: { email: member.email, name } }),
									);
								} catch (err) {
									setError(
										err instanceof Error
											? err.message
											: "Could not save that handle",
									);
								}
							})
						}
						onRevoke={() =>
							start(async () => {
								setError(null);
								try {
									setMembers(
										await revokeHandle({ data: { email: member.email } }),
									);
								} catch (err) {
									setError(
										err instanceof Error
											? err.message
											: "Could not revoke that handle",
									);
								}
							})
						}
					/>
				))}
				{members && members.length === 0 ? (
					<li className="text-xs text-muted-foreground">No members yet.</li>
				) : null}
			</ul>
			<form
				className="flex flex-wrap items-end gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					setError(null);
					start(async () => {
						try {
							await add({ data: { email } });
							setEmail("");
							setMembers(await list());
						} catch (err) {
							setError(
								err instanceof Error ? err.message : "Could not add member",
							);
						}
					});
				}}
			>
				<label className="min-w-[16rem] flex-1 text-xs">
					<span className="mb-1 block font-semibold text-muted-foreground">
						Member email
					</span>
					<input
						type="email"
						required
						value={email}
						onChange={(e) => setEmail(e.target.value)}
						placeholder="name@example.com"
						className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
					/>
				</label>
				<button type="submit" className="btn-amber" disabled={pending}>
					{pending ? "Saving…" : "Add member"}
				</button>
			</form>
		</section>
	);
}

function MemberRow({
	member,
	pending,
	onError,
	onRemove,
	onSave,
	onRevoke,
}: {
	member: MemberUser;
	pending: boolean;
	onError: (message: string | null) => void;
	onRemove: () => void;
	onSave: (name: string) => void;
	onRevoke: () => void;
}) {
	const [handle, setHandle] = useState(member.name ?? "");
	const [confirmRevoke, setConfirmRevoke] = useState(false);
	useEffect(() => {
		setHandle(member.name ?? "");
		setConfirmRevoke(false);
	}, [member.name]);

	return (
		<li className="space-y-3 rounded-xl border border-white/8 bg-black/25 px-3 py-2.5">
			<p className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-foreground">
				<span className="truncate text-muted-foreground">{member.email}</span>
				<BetaTesterBadge />
				{member.handleRevoked ? (
					<span className="text-[11px] font-semibold text-red-400">
						Handle revoked
					</span>
				) : null}
			</p>
			<p className="text-[11px] text-muted-foreground">
				{member.loginsThisWeek.length === 0
					? "No logins since Monday 00:01 UTC"
					: `${member.loginsThisWeek.length} ${member.loginsThisWeek.length === 1 ? "login" : "logins"} since Monday 00:01 UTC · ${member.loginsThisWeek
							.slice(0, 12)
							.map(formatLoginTime)
							.join(
								" · ",
							)}${member.loginsThisWeek.length > 12 ? ` · +${member.loginsThisWeek.length - 12}` : ""}`}
			</p>
			<div className="flex flex-wrap items-center gap-2">
				<label className="min-w-[10rem] flex-1 text-xs">
					<span className="mb-1 block font-semibold text-muted-foreground">
						Handle
					</span>
					<input
						value={handle}
						maxLength={19}
						onChange={(event) =>
							setHandle(event.target.value.replace(/\s/g, ""))
						}
						placeholder="No handle yet"
						className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-brand/50"
					/>
				</label>
				<button
					type="button"
					className="btn-amber text-xs"
					disabled={pending || handle.trim() === (member.name ?? "")}
					onClick={() => {
						onError(null);
						onSave(handle);
					}}
				>
					Save
				</button>
				<button
					type="button"
					className="btn-glass text-xs"
					disabled={pending || !member.name}
					onClick={() => {
						onError(null);
						if (!confirmRevoke) {
							setConfirmRevoke(true);
							return;
						}
						onRevoke();
					}}
				>
					{confirmRevoke ? "Confirm revoke" : "Revoke"}
				</button>
				<button
					type="button"
					className="btn-glass text-xs"
					disabled={pending}
					onClick={onRemove}
				>
					Remove
				</button>
			</div>
		</li>
	);
}
