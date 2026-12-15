import { ContractLink } from "#/components/pulse/ContractLink";
import { LifecycleChip } from "#/components/pulse/LifecycleChip";
import { VenueLogo } from "#/components/pulse/VenueLogo";
import type { CoinRow } from "#/data/types";
import { cn } from "#/lib/cn";
import { launchDisplayName } from "#/modules/chain/enrich";
import { ageLabel } from "#/modules/ingest/trends";

function formatFdv(usd: number | null): string | null {
	if (usd == null || !Number.isFinite(usd) || usd <= 0) return null;
	if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`;
	if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
	if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`;
	return `$${usd.toFixed(0)}`;
}

/** Coin row for Pulse search & match board (real mints + all historical & active matched lore). */
export function CoinCard({
	coin,
	onJumpToNarrative,
	highlighted,
}: {
	coin: CoinRow;
	onJumpToNarrative?: (narrativeId: string) => void;
	highlighted?: boolean;
}) {
	const display = launchDisplayName(coin);
	const currentVal = formatFdv(coin.final_fdv_usd ?? coin.final_mcap_usd);
	const athVal = formatFdv(coin.ath_fdv_usd);

	return (
		<div
			id={`coin-${coin.id}`}
			className={cn(
				"panel w-full scroll-mt-4 p-4 text-left md:p-5",
				highlighted &&
					"ring-2 ring-brand/70 ring-offset-2 ring-offset-background",
			)}
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<div className="flex flex-wrap items-center gap-2">
						<VenueLogo venue={coin.venue} size={18} />
						<h3 className="text-lg font-semibold tracking-tight">
							{display.title}
						</h3>
						{display.unpaired ? (
							<span className="font-mono text-sm text-muted-foreground">
								{display.ticker}
							</span>
						) : (
							<span
								className={cn(
									"font-mono text-sm font-bold",
									coin.lifecycle_stage === "dust"
										? "text-red-400"
										: "text-brand",
								)}
							>
								${display.ticker}
							</span>
						)}
						{display.unpaired ? (
							<span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
								Not paired yet
							</span>
						) : null}
						{currentVal ? (
							<span className="rounded-full border border-white/10 bg-black/30 px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground/85">
								FDV {currentVal}
							</span>
						) : null}
						{athVal ? (
							<span className="rounded-full border border-signal/25 bg-signal/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-signal">
								ATH {athVal}
							</span>
						) : null}
					</div>
					<p className="mt-1 text-xs text-muted-foreground">
						{coin.venue} · {coin.chain} · launched {ageLabel(coin.launched_at)}
						{coin.dust_at ? ` · dusted ${ageLabel(coin.dust_at)}` : ""}
						{display.unpaired ? " · ticker fills when Dex lists a pair" : ""}
					</p>
					{coin.description ? (
						<p className="mt-1 max-w-2xl text-xs leading-relaxed text-foreground/80">
							{coin.description}
						</p>
					) : null}
					<div className="mt-1.5">
						<ContractLink launch={coin} />
					</div>
				</div>
				<LifecycleChip
					stage={coin.lifecycle_stage}
					symbol={display.unpaired ? "NEW" : coin.symbol}
					venue={coin.venue}
					address={coin.address}
				/>
			</div>

			{coin.narratives.length > 0 ? (
				<div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-3">
					<span className="self-center text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
						Attached narratives ({coin.narratives.length})
					</span>
					{coin.narratives.map((n) => {
						const isArchived = Boolean(n.archived);
						const isOutbreak = n.sentiment_band === "outbreak";
						const isForming = n.sentiment_band === "endemic";
						return (
							<button
								key={n.id}
								type="button"
								onClick={() => onJumpToNarrative?.(n.id)}
								title={
									isArchived
										? `${n.title} · Archived narrative (click to inspect)`
										: `${n.title} · Active narrative (click to inspect)`
								}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
									isArchived
										? "border-white/15 bg-white/5 text-muted-foreground hover:border-white/30 hover:text-foreground"
										: isOutbreak
											? "border-red-500/35 bg-red-500/10 text-red-300 hover:border-red-500/60"
											: isForming
												? "border-cool/35 bg-cool/10 text-cool hover:border-cool/60"
												: "border-brand/25 bg-brand/10 text-brand hover:border-brand/50",
								)}
							>
								<span className="max-w-[22rem] truncate">{n.title}</span>
								{n.score > 0 ? (
									<span className="font-mono text-[10px] opacity-80">
										R₀ {n.score.toFixed(2)}
									</span>
								) : null}
								<span
									className={cn(
										"rounded-full px-1.5 py-0.2 text-[9px] font-bold tracking-wider uppercase",
										isArchived
											? "bg-white/10 text-muted-foreground"
											: isOutbreak
												? "bg-red-500/20 text-red-300"
												: isForming
													? "bg-cool/20 text-cool"
													: "bg-signal/20 text-signal",
									)}
								>
									{isArchived
										? "archived"
										: isOutbreak
											? "outbreak"
											: isForming
												? "forming"
												: "early"}
								</span>
							</button>
						);
					})}
				</div>
			) : (
				<p className="mt-3 text-xs text-muted-foreground">
					No narrative attached in DB for this launch.
				</p>
			)}
		</div>
	);
}
