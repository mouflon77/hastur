import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, useTransition } from "react";
import { cn } from "#/lib/cn";
import {
	listDeskTop30Fn,
	runDeskTickerTractionFn,
} from "#/server/desk";

type DeskTarget = { symbol: string; name: string; rank?: number };

export function DeskTractionPanel() {
	const listTop30 = useServerFn(listDeskTop30Fn);
	const runTraction = useServerFn(runDeskTickerTractionFn);
	const [targets, setTargets] = useState<DeskTarget[]>([]);
	const [symbol, setSymbol] = useState("");
	const [includeX, setIncludeX] = useState(true);
	const [pending, start] = useTransition();
	const [loadingList, setLoadingList] = useState(true);
	const [msg, setMsg] = useState<string | null>(null);
	const [err, setErr] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		setLoadingList(true);
		void listTop30()
			.then((rows) => {
				if (cancelled) return;
				const list = (rows as DeskTarget[]) ?? [];
				setTargets(list);
				if (list[0] && !symbol) setSymbol(list[0].symbol);
			})
			.catch((e) => {
				if (!cancelled) {
					setErr(e instanceof Error ? e.message : String(e));
				}
			})
			.finally(() => {
				if (!cancelled) setLoadingList(false);
			});
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
	}, []);

	function onRun() {
		if (!symbol) return;
		setMsg(null);
		setErr(null);
		start(async () => {
			try {
				const r = await runTraction({
					data: { symbol, includeX },
				});
				if (!r.ok) {
					setErr(r.error ?? "Traction fill failed");
					return;
				}
				setMsg(
					`$${r.symbol}: fetched ${r.fetched} · saved ${r.saved} · narratives ${r.narratives} (news ${r.news} · reddit ${r.reddit} · yt ${r.youtube} · x ${r.x}${r.xSkipped ? " skipped" : ""})`,
				);
				if (r.xError) setErr(`X: ${r.xError}`);
			} catch (e) {
				setErr(e instanceof Error ? e.message : String(e));
			}
		});
	}

	return (
		<section className="panel space-y-4 p-5">
			<div>
				<h2 className="text-sm font-semibold">Outbreak Desk · top 30</h2>
				<p className="mt-1 text-xs text-muted-foreground">
					Pick a CoinGecko top-30 Solana meme and run a cashtag-only traction
					fill (news, Reddit, YouTube, optional X Latest-style). Results ingest
					into Pulse and refresh the Desk snapshot.
				</p>
			</div>

			<div className="flex flex-wrap items-end gap-3">
				<label className="min-w-[12rem] flex-1 space-y-1">
					<span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
						Token
					</span>
					<select
						className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-foreground"
						value={symbol}
						disabled={loadingList || pending || !targets.length}
						onChange={(e) => setSymbol(e.target.value)}
					>
						{loadingList ? (
							<option value="">Loading top 30…</option>
						) : targets.length === 0 ? (
							<option value="">No Desk memes yet</option>
						) : (
							targets.map((t, i) => (
								<option key={t.symbol} value={t.symbol}>
									#{t.rank ?? i + 1} ${t.symbol}
									{t.name ? ` · ${t.name}` : ""}
								</option>
							))
						)}
					</select>
				</label>

				<label className="flex items-center gap-2 pb-2 text-xs text-muted-foreground">
					<input
						type="checkbox"
						checked={includeX}
						disabled={pending}
						onChange={(e) => setIncludeX(e.target.checked)}
						className="rounded border-white/20"
					/>
					Include X (uses 1 search quota)
				</label>

				<button
					type="button"
					disabled={pending || !symbol}
					onClick={onRun}
					className={cn(
						"rounded-full border px-4 py-2 text-xs font-bold transition-colors",
						pending
							? "border-white/10 text-muted-foreground opacity-60"
							: "border-brand/40 bg-brand/15 text-brand hover:bg-brand/20",
					)}
				>
					{pending ? "Running…" : "Run traction fill"}
				</button>
			</div>

			{msg ? (
				<p className="text-xs text-signal">{msg}</p>
			) : null}
			{err ? (
				<p className="text-xs text-risk">{err}</p>
			) : null}
		</section>
	);
}
