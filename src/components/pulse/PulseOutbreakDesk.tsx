import { ExternalLink, Flame, RefreshCw, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { DeskBuyPanel } from "#/components/pulse/DeskBuyPanel";
import { VenueLogo } from "#/components/pulse/VenueLogo";
import type { NarrativeCard } from "#/data/types";
import { cn } from "#/lib/cn";
import {
	buildHolderPie,
	buildLpVsHoldersPie,
	moneyUsd,
	pctLabel,
	priceUsdFine,
	type HolderPieSlice,
	type OutbreakDeskCoin,
	type OutbreakDeskMeme,
	type OutbreakDeskResponse,
	type OutbreakDeskRow,
} from "#/lib/outbreakDesk";
import { formatSentiment, R0_TIP } from "#/lib/sentiment";
import { ageLabel } from "#/modules/ingest/trends";

/** Distinct segment colors for the single market-share stack. */
const SHARE_COLORS = [
	"#f87171",
	"#fb923c",
	"#fbbf24",
	"#a3e635",
	"#34d399",
	"#22d3ee",
	"#60a5fa",
	"#c084fc",
] as const;

const HOLDER_COLORS = [
	"#f87171",
	"#fb923c",
	"#a3e635",
	"#34d399",
	"#22d3ee",
	"#60a5fa",
	"#a78bfa",
	"#f472b6",
	"#fb923c",
] as const;
const HOLDER_OTHERS_COLOR = "#6b7280";
const HOLDER_LP_COLOR = "#fbbf24";
const HOLDER_CUMUL_COLOR = "#60a5fa";

function sliceColor(
	slice: { key: string; kind?: string },
	walletIndex: number,
	mode: "lp" | "wallets",
): string {
	if (slice.kind === "lp" || slice.key === "lp") return HOLDER_LP_COLOR;
	if (slice.key === "holders") return HOLDER_CUMUL_COLOR;
	if (slice.kind === "others" || slice.key === "others")
		return HOLDER_OTHERS_COLOR;
	if (mode === "lp") return HOLDER_CUMUL_COLOR;
	return HOLDER_COLORS[walletIndex % HOLDER_COLORS.length]!;
}

function piePaths(slices: HolderPieSlice[], mode: "lp" | "wallets") {
	const size = 112;
	const cx = size / 2;
	const cy = size / 2;
	const r = 44;
	let angle = -Math.PI / 2;
	let walletColorIdx = 0;
	const paths: Array<{ d: string; color: string; key: string }> = [];
	for (const slice of slices) {
		const colorIdx =
			slice.kind === "wallet" && slice.key !== "holders"
				? walletColorIdx++
				: walletColorIdx;
		const sweep = Math.min(slice.share, 1) * Math.PI * 2;
		const end = angle + sweep;
		const large = sweep > Math.PI ? 1 : 0;
		const x1 = cx + r * Math.cos(angle);
		const y1 = cy + r * Math.sin(angle);
		const x2 = cx + r * Math.cos(end);
		const y2 = cy + r * Math.sin(end);
		const color = sliceColor(slice, colorIdx, mode);
		if (slice.share >= 0.999) {
			paths.push({
				key: slice.key,
				color,
				d: `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`,
			});
		} else {
			paths.push({
				key: slice.key,
				color,
				d: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`,
			});
		}
		angle = end;
	}
	return { size, paths };
}

function MiniPieChart({
	title,
	slices,
	mode,
	ariaLabel,
	footer,
}: {
	title: string;
	slices: HolderPieSlice[];
	mode: "lp" | "wallets";
	ariaLabel: string;
	footer?: string;
}) {
	if (!slices.length) return null;
	const { size, paths } = piePaths(slices, mode);
	return (
		<div className="min-w-0 flex-1 basis-[12rem]">
			<p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
				{title}
			</p>
			<div className="flex flex-wrap items-start gap-3">
				<svg
					viewBox={`0 0 ${size} ${size}`}
					className="h-[6.5rem] w-[6.5rem] shrink-0"
					aria-label={ariaLabel}
				>
					{paths.map((p) => (
						<path
							key={p.key}
							d={p.d}
							fill={p.color}
							stroke="#0a0a0a"
							strokeWidth="1"
						/>
					))}
				</svg>
				<ul className="min-w-0 flex-1 space-y-1">
					{slices.map((slice, i) => {
						const colorIdx = slices
							.slice(0, i)
							.filter((s) => s.kind === "wallet" && s.key !== "holders")
							.length;
						return (
							<li
								key={slice.key}
								className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground"
							>
								<span className="flex min-w-0 items-center gap-1.5">
									<span
										className="h-2 w-2 shrink-0 rounded-sm"
										style={{
											backgroundColor: sliceColor(slice, colorIdx, mode),
										}}
									/>
									<span
										className={
											slice.kind === "lp"
												? "truncate font-semibold text-amber-200/90"
												: "truncate font-mono"
										}
									>
										{slice.kind === "others"
											? "Others (<1% + rest)"
											: slice.label}
									</span>
								</span>
								<span className="num shrink-0 text-foreground">
									{pctLabel(slice.share)}
								</span>
							</li>
						);
					})}
					{footer ? (
						<li className="pt-1 text-[10px] text-muted-foreground">{footer}</li>
					) : null}
				</ul>
			</div>
		</div>
	);
}

function HolderPie({ coin }: { coin: OutbreakDeskCoin }) {
	const lpSlices = buildLpVsHoldersPie(coin.holders);
	const walletSlices = buildHolderPie(coin.holders, 0.01);
	if (!lpSlices.length && !walletSlices.length) {
		return (
			<p className="mt-2 text-[11px] text-muted-foreground">
				No holder breakdown yet.
			</p>
		);
	}

	const lpSlice = lpSlices.find((s) => s.kind === "lp");
	const overviewFooter = [
		coin.holdersCount != null
			? `${coin.holdersCount.toLocaleString()} holders`
			: null,
		lpSlice ? `LP ${pctLabel(lpSlice.share)}` : null,
	]
		.filter(Boolean)
		.join(" · ");
	const walletsFooter =
		coin.top10Share != null
			? `Top wallets ${pctLabel(coin.top10Share)} of supply`
			: "Share of non-LP supply";

	return (
		<div className="mt-3 flex flex-wrap gap-6">
			<MiniPieChart
				title="LP vs holders"
				slices={lpSlices}
				mode="lp"
				ariaLabel={`LP vs holders for $${coin.symbol}`}
				footer={overviewFooter || undefined}
			/>
			<MiniPieChart
				title="Holders"
				slices={walletSlices}
				mode="wallets"
				ariaLabel={`Holder concentration for $${coin.symbol}`}
				footer={walletsFooter}
			/>
		</div>
	);
}

function Sparkline({
	candles,
}: {
	candles: OutbreakDeskCoin["candles"];
}) {
	if (candles.length < 2) {
		return (
			<span className="text-[10px] text-muted-foreground">No OHLCV yet</span>
		);
	}
	const closes = candles.map((c) => c.close);
	const min = Math.min(...closes);
	const max = Math.max(...closes);
	const span = max - min || 1;
	const w = 120;
	const h = 36;
	const points = closes
		.map((close, i) => {
			const x = (i / (closes.length - 1)) * w;
			const y = h - ((close - min) / span) * (h - 4) - 2;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
	const up = closes[closes.length - 1]! >= closes[0]!;
	return (
		<svg
			viewBox={`0 0 ${w} ${h}`}
			className="h-9 w-[7.5rem]"
			aria-hidden
		>
			<polyline
				fill="none"
				stroke={up ? "#4ade80" : "#f87171"}
				strokeWidth="1.75"
				points={points}
			/>
		</svg>
	);
}

function RiskChips({ coin }: { coin: OutbreakDeskCoin }) {
	const chips: Array<{ label: string; tone: string }> = [];
	if (coin.mintAuthorityLive === true) {
		chips.push({
			label: "Mint live",
			tone: "border-risk/40 bg-risk/10 text-risk",
		});
	} else if (coin.mintAuthorityLive === false) {
		chips.push({
			label: "Mint renounced",
			tone: "border-signal/35 bg-signal/10 text-signal",
		});
	}
	if (coin.top10Share != null && coin.top10Share >= 0.35) {
		chips.push({
			label: `Top10 ${pctLabel(coin.top10Share)}`,
			tone: "border-risk/40 bg-risk/10 text-risk",
		});
	} else if (coin.top10Share != null) {
		chips.push({
			label: `Top10 ${pctLabel(coin.top10Share)}`,
			tone: "border-white/15 bg-black/30 text-muted-foreground",
		});
	}
	if (coin.gtScore != null) {
		chips.push({
			label: `GT ${coin.gtScore.toFixed(0)}`,
			tone:
				coin.gtScore >= 75
					? "border-signal/35 bg-signal/10 text-signal"
					: "border-white/15 bg-black/30 text-muted-foreground",
		});
	}
	if (!chips.length) return null;
	return (
		<div className="mt-2 flex flex-wrap gap-1.5">
			{chips.map((chip) => (
				<span
					key={chip.label}
					className={cn(
						"inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
						chip.tone,
					)}
				>
					{chip.label}
				</span>
			))}
		</div>
	);
}

function DeskRow({
	row,
	rank,
	expanded,
	onToggle,
	onOpen,
}: {
	row: OutbreakDeskRow;
	rank: number;
	expanded: boolean;
	onToggle: () => void;
	onOpen: (n: NarrativeCard) => void;
}) {
	const lead = row.coins[0]!;
	const change = lead.priceChange24h;
	return (
		<article className="rounded-2xl border border-red-500/25 border-l-4 border-l-red-500 bg-black/30 p-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<button
					type="button"
					onClick={() => onOpen(row.narrative)}
					className="min-w-0 flex-1 text-left"
				>
					<div className="flex flex-wrap items-center gap-2">
						<span className="num text-xs text-muted-foreground">#{rank}</span>
						<span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-red-400">
							<Flame className="h-3 w-3" />
							Outbreak
						</span>
						<span
							className="num text-xs text-brand"
							title={R0_TIP}
						>
							R₀ {formatSentiment("r0", row.r0)}
						</span>
						<span className="text-[10px] text-muted-foreground">
							{ageLabel(row.narrative.updated_at)}
						</span>
					</div>
					<h3 className="mt-1.5 truncate text-sm font-semibold text-foreground">
						{row.narrative.title}
					</h3>
					<div className="mt-1.5 flex flex-wrap items-center gap-2">
						<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
							<VenueLogo venue={lead.venue} className="h-3.5 w-3.5" />$
							{lead.symbol}
						</span>
						{row.coins.length > 1 ? (
							<span className="text-[10px] text-muted-foreground">
								+{row.coins.length - 1} more
							</span>
						) : null}
					</div>
				</button>

				<div className="flex flex-wrap items-end gap-4 text-right">
					<div>
						<p className="text-[10px] tracking-wide text-muted-foreground uppercase">
							Market share
						</p>
						<p className="num text-sm font-semibold text-foreground">
							{pctLabel(row.marketShare)}
						</p>
					</div>
					<div>
						<p className="text-[10px] tracking-wide text-muted-foreground uppercase">
							FDV
						</p>
						<p className="num text-sm font-semibold text-foreground">
							{moneyUsd(row.marketFdvUsd)}
						</p>
					</div>
					<div>
						<p className="text-[10px] tracking-wide text-muted-foreground uppercase">
							Liquidity
						</p>
						<p className="num text-sm font-semibold text-foreground">
							{moneyUsd(lead.reserveUsd)}
						</p>
					</div>
					<div>
						<p className="text-[10px] tracking-wide text-muted-foreground uppercase">
							24h
						</p>
						<p
							className={cn(
								"num text-sm font-semibold",
								change == null
									? "text-muted-foreground"
									: change >= 0
										? "text-signal"
										: "text-risk",
							)}
						>
							{change == null
								? "—"
								: `${change >= 0 ? "+" : ""}${change.toFixed(1)}%`}
						</p>
					</div>
					<Sparkline candles={lead.candles} />
				</div>
			</div>

			<RiskChips coin={lead} />

			<div className="mt-3 flex flex-wrap items-center gap-2">
				<button
					type="button"
					onClick={onToggle}
					className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
				>
					{expanded ? "Hide holders" : "Holders + coins"}
				</button>
				<a
					href={`https://www.geckoterminal.com/solana/tokens/${lead.address}`}
					target="_blank"
					rel="noreferrer"
					className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/25 px-3 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
				>
					GeckoTerminal
					<ExternalLink className="h-3 w-3" />
				</a>
			</div>

			{expanded ? (
				<div className="mt-3 space-y-3 border-t border-white/8 pt-3">
					{row.coins.map((coin) => (
						<div
							key={coin.launchId}
							className="rounded-xl border border-white/8 bg-black/20 p-3"
						>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div className="flex items-center gap-2">
									{coin.imageUrl ? (
										<img
											src={coin.imageUrl}
											alt=""
											className="h-6 w-6 rounded-full"
										/>
									) : null}
									<span className="text-sm font-semibold">${coin.symbol}</span>
									<span className="text-[10px] text-muted-foreground">
										{coin.name}
									</span>
								</div>
								<span className="num text-xs text-muted-foreground">
									{moneyUsd(coin.priceUsd)} · FDV {moneyUsd(coin.fdvUsd)}
								</span>
							</div>
							<HolderPie coin={coin} />
						</div>
					))}
				</div>
			) : null}
		</article>
	);
}

type MemeSortKey =
	| "rank"
	| "meme"
	| "price"
	| "mcap"
	| "change24h"
	| "traction";

type MemeSort = { key: MemeSortKey; dir: "asc" | "desc" };

function MemeSortHeader({
	label,
	sortKey,
	active,
	onSort,
	align = "left",
}: {
	label: string;
	sortKey: MemeSortKey;
	active: MemeSort;
	onSort: (key: MemeSortKey) => void;
	align?: "left" | "right";
}) {
	const isActive = active.key === sortKey;
	const mark = !isActive ? "" : active.dir === "asc" ? " ↑" : " ↓";
	return (
		<button
			type="button"
			onClick={() => onSort(sortKey)}
			className={cn(
				"inline-flex items-center gap-0.5 transition-colors hover:text-foreground",
				align === "right" && "w-full justify-end text-right",
				isActive ? "text-foreground" : "text-muted-foreground",
			)}
			aria-sort={
				isActive
					? active.dir === "asc"
						? "ascending"
						: "descending"
					: "none"
			}
		>
			{label}
			{mark}
		</button>
	);
}

function memeSortValue(meme: OutbreakDeskMeme, key: MemeSortKey): number | string {
	switch (key) {
		case "rank":
			return meme.rank;
		case "meme":
			return meme.symbol.toLowerCase();
		case "price":
			return meme.priceUsd ?? Number.NEGATIVE_INFINITY;
		case "mcap":
			return meme.marketCapUsd ?? Number.NEGATIVE_INFINITY;
		case "change24h":
			return meme.priceChange24h ?? Number.NEGATIVE_INFINITY;
		case "traction":
			// Lore/traction: posts first, then linked R₀ so cards float up.
			return (
				(meme.traction?.postCount ?? 0) * 1_000_000 +
				(meme.narrativeR0 ?? 0) * 1_000 +
				(meme.narrative ? 1 : 0)
			);
	}
}

export function PulseOutbreakDesk({
	data,
	loading,
	onRefresh,
	onOpen,
}: {
	data: OutbreakDeskResponse | null;
	loading: boolean;
	onRefresh: () => void;
	onOpen: (n: NarrativeCard) => void;
}) {
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const [memeSort, setMemeSort] = useState<MemeSort>({
		key: "rank",
		dir: "asc",
	});
	const rows = data?.rows ?? [];
	const memes = data?.memes ?? [];
	const shareBars = useMemo(
		() =>
			rows.slice(0, 8).map((row, i) => ({
				id: row.narrative.id,
				title: row.narrative.title,
				share: row.marketShare,
				symbol: row.coins[0]?.symbol ?? "?",
				color: SHARE_COLORS[i % SHARE_COLORS.length]!,
			})),
		[rows],
	);
	const sortedMemes = useMemo(() => {
		const { key, dir } = memeSort;
		const mul = dir === "asc" ? 1 : -1;
		return [...memes].sort((a, b) => {
			const av = memeSortValue(a, key);
			const bv = memeSortValue(b, key);
			if (typeof av === "string" && typeof bv === "string") {
				return av.localeCompare(bv) * mul;
			}
			const an = Number(av);
			const bn = Number(bv);
			if (an === bn) return (a.rank - b.rank) * mul;
			return (an < bn ? -1 : 1) * mul;
		});
	}, [memes, memeSort]);

	function toggleMemeSort(key: MemeSortKey) {
		setMemeSort((prev) => {
			if (prev.key === key) {
				return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
			}
			// Traction / mcap / price / 24h default high→low; rank & name low→high.
			const descFirst =
				key === "traction" ||
				key === "mcap" ||
				key === "price" ||
				key === "change24h";
			return { key, dir: descFirst ? "desc" : "asc" };
		});
	}

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
				<div className="min-w-0">
					<p className="text-[10px] font-bold tracking-[0.18em] text-red-400 uppercase">
						Outbreak Market Desk
					</p>
					<p className="mt-1 max-w-2xl text-sm text-muted-foreground">
						Attention Outbreaks ranked by CoinGecko Solana market structure,
						plus CoinGecko&apos;s top listed Solana memes matched to Pulse
						narrative flows.
					</p>
					<p className="mt-2 text-[11px] text-muted-foreground">
						Data provided by{" "}
						<a
							href="https://www.coingecko.com?utm_source=hastur&utm_medium=referral"
							target="_blank"
							rel="noreferrer"
							className="font-semibold text-foreground underline-offset-2 hover:underline"
						>
							CoinGecko
						</a>
						{" · "}
						On-chain data provided by{" "}
						<a
							href="https://www.geckoterminal.com?utm_source=hastur&utm_medium=referral"
							target="_blank"
							rel="noreferrer"
							className="font-semibold text-foreground underline-offset-2 hover:underline"
						>
							GeckoTerminal
						</a>
						{data?.updatedAt
							? ` · Updated ${ageLabel(data.updatedAt)}`
							: null}
					</p>
				</div>
				<button
					type="button"
					onClick={onRefresh}
					disabled={loading}
					className="inline-flex items-center gap-1.5 rounded-full border border-brand/35 bg-brand/10 px-3 py-1.5 text-xs font-bold text-brand transition-colors hover:bg-brand/15 disabled:opacity-50"
				>
					<RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
					Refresh
				</button>
			</div>

			{shareBars.length > 0 ? (
				<div className="rounded-2xl border border-white/10 bg-black/25 p-4">
					<p className="text-[10px] font-bold tracking-[0.16em] text-muted-foreground uppercase">
						Outbreak market share
					</p>
					<p className="mt-1 text-xs text-muted-foreground">
						Total Desk FDV {moneyUsd(data?.totalMarketFdvUsd ?? 0)} across{" "}
						{rows.length} Outbreaks
					</p>
					{/* One stacked share bar — segment width = FDV market share */}
					<div
						className="mt-4 flex h-10 w-full overflow-hidden rounded-xl border border-white/10 bg-black/40"
						role="img"
						aria-label="Outbreak market share chart"
					>
						{shareBars.map((bar) => (
							<button
								type="button"
								key={bar.id}
								title={`$${bar.symbol} · ${pctLabel(bar.share)} · ${bar.title}`}
								onClick={() => {
									const row = rows.find((r) => r.narrative.id === bar.id);
									if (row) onOpen(row.narrative);
								}}
								className="relative h-full min-w-[4px] transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
								style={{
									flexGrow: Math.max(bar.share, 0.008),
									flexBasis: 0,
									backgroundColor: bar.color,
								}}
							>
								{bar.share >= 0.08 ? (
									<span className="absolute inset-0 flex items-center justify-center px-1 text-[10px] font-bold text-black/80">
										${bar.symbol}
									</span>
								) : null}
							</button>
						))}
					</div>
					<ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
						{shareBars.map((bar) => (
							<li key={bar.id}>
								<button
									type="button"
									onClick={() => {
										const row = rows.find((r) => r.narrative.id === bar.id);
										if (row) onOpen(row.narrative);
									}}
									className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-white/5"
								>
									<span
										className="h-2.5 w-2.5 shrink-0 rounded-sm"
										style={{ backgroundColor: bar.color }}
										aria-hidden
									/>
									<span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
										<span className="font-semibold text-foreground">
											${bar.symbol}
										</span>{" "}
										· {bar.title}
									</span>
									<span className="num shrink-0 text-[11px] text-foreground">
										{pctLabel(bar.share)}
									</span>
								</button>
							</li>
						))}
					</ul>
				</div>
			) : null}

			{loading && !data ? (
				<div className="rounded-2xl border border-white/10 bg-black/25 px-4 py-12 text-center text-sm text-muted-foreground">
					Loading CoinGecko market structure for Outbreaks…
				</div>
			) : null}

			{!loading && rows.length === 0 ? (
				<div className="rounded-2xl border border-white/10 bg-black/25 px-4 py-8 text-center">
					<ShieldAlert className="mx-auto h-6 w-6 text-muted-foreground" />
					<p className="mt-3 text-sm text-muted-foreground">
						No Pulse Outbreaks with Solana coins right now. Top CoinGecko Solana
						memes still load below — when an Outbreak links a mint, it ranks
						here by FDV share.
					</p>
				</div>
			) : null}

			{rows.length > 0 ? (
				<div className="space-y-3">
					<p className="text-[10px] font-bold tracking-[0.16em] text-muted-foreground uppercase">
						Pulse Outbreaks
					</p>
					{rows.map((row, i) => (
						<DeskRow
							key={row.narrative.id}
							row={row}
							rank={i + 1}
							expanded={expandedId === row.narrative.id}
							onToggle={() =>
								setExpandedId((id) =>
									id === row.narrative.id ? null : row.narrative.id,
								)
							}
							onOpen={onOpen}
						/>
					))}
				</div>
			) : null}

			{memes.length > 0 ? (
				<div className="space-y-3">
					<div>
						<p className="text-[10px] font-bold tracking-[0.16em] text-muted-foreground uppercase">
							CoinGecko top Solana memes
						</p>
						<p className="mt-1 text-xs text-muted-foreground">
							Top {memes.length} listed on CoinGecko (
							<code className="text-[10px]">solana-meme-coins</code>
							). Traction counts Pulse-ingested posts in the last 24h for that
							ticker; New = first seen or R₀ up in the last 6h.
						</p>
					</div>
					<div className="overflow-hidden rounded-2xl border border-white/10 bg-black/25">
						<div className="grid grid-cols-[2.5rem_minmax(0,1.2fr)_repeat(3,minmax(0,0.65fr))_minmax(0,1.35fr)] gap-2 border-b border-white/8 px-3 py-2 text-[10px] tracking-wide text-muted-foreground uppercase">
							<MemeSortHeader
								label="#"
								sortKey="rank"
								active={memeSort}
								onSort={toggleMemeSort}
							/>
							<MemeSortHeader
								label="Meme"
								sortKey="meme"
								active={memeSort}
								onSort={toggleMemeSort}
							/>
							<MemeSortHeader
								label="Price"
								sortKey="price"
								active={memeSort}
								onSort={toggleMemeSort}
								align="right"
							/>
							<MemeSortHeader
								label="Mcap"
								sortKey="mcap"
								active={memeSort}
								onSort={toggleMemeSort}
								align="right"
							/>
							<MemeSortHeader
								label="24h"
								sortKey="change24h"
								active={memeSort}
								onSort={toggleMemeSort}
								align="right"
							/>
							<MemeSortHeader
								label="Lore / Traction"
								sortKey="traction"
								active={memeSort}
								onSort={toggleMemeSort}
								align="right"
							/>
						</div>
						{sortedMemes.map((meme) => (
							<MemeRow key={meme.coingeckoId} meme={meme} onOpen={onOpen} />
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}

function TractionSpark({
	points,
}: {
	points: OutbreakDeskMeme["traction"]["mentionSeries"];
}) {
	if (points.length < 2) {
		return (
			<span className="text-[10px] text-muted-foreground">No 24h series</span>
		);
	}
	const values = points.map((p) => p.mentions);
	const min = Math.min(...values);
	const max = Math.max(...values);
	const span = max - min || 1;
	const w = 140;
	const h = 36;
	const line = values
		.map((v, i) => {
			const x = (i / (values.length - 1)) * w;
			const y = h - ((v - min) / span) * (h - 4) - 2;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
	return (
		<svg viewBox={`0 0 ${w} ${h}`} className="h-9 w-[8.75rem]" aria-hidden>
			<polyline
				fill="none"
				stroke="#eab308"
				strokeWidth="1.75"
				points={line}
			/>
		</svg>
	);
}

function MemeRow({
	meme,
	onOpen,
}: {
	meme: OutbreakDeskMeme;
	onOpen: (n: NarrativeCard) => void;
}) {
	const [openTraction, setOpenTraction] = useState(false);
	const change = meme.priceChange24h;
	const traction = meme.traction;
	return (
		<div className="border-b border-white/5 last:border-b-0">
			<div className="grid w-full grid-cols-[2.5rem_minmax(0,1.2fr)_repeat(3,minmax(0,0.65fr))_minmax(0,1.35fr)] gap-2 px-3 py-2.5 text-left text-xs">
				<span className="num self-center text-muted-foreground">{meme.rank}</span>
				<span className="flex min-w-0 items-center gap-2 self-center">
					{meme.imageUrl ? (
						<img src={meme.imageUrl} alt="" className="h-6 w-6 rounded-full" />
					) : (
						<span className="h-6 w-6 rounded-full bg-white/10" />
					)}
					<span className="min-w-0">
						<span className="flex items-center gap-1.5">
							<span className="truncate font-semibold text-foreground">
								${meme.symbol}
							</span>
							{traction.isNew ? (
								<span className="shrink-0 rounded-full border border-brand/40 bg-brand/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-brand uppercase">
									New
								</span>
							) : null}
						</span>
						<span className="block truncate text-[10px] text-muted-foreground">
							{meme.name}
						</span>
					</span>
				</span>
				<span className="num self-center text-right text-foreground">
					{priceUsdFine(meme.priceUsd)}
				</span>
				<span className="num self-center text-right text-muted-foreground">
					{moneyUsd(meme.marketCapUsd ?? meme.fdvUsd)}
				</span>
				<span
					className={cn(
						"num self-center text-right",
						change == null
							? "text-muted-foreground"
							: change >= 0
								? "text-signal"
								: "text-risk",
					)}
				>
					{change == null
						? "—"
						: `${change >= 0 ? "+" : ""}${change.toFixed(1)}%`}
				</span>
				<span className="flex flex-wrap items-center justify-end gap-1.5 self-center">
					{meme.narrative ? (
						<button
							type="button"
							onClick={() => onOpen(meme.narrative!)}
							className={cn(
								"inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors hover:brightness-110",
								meme.narrativeIsOutbreak
									? "border-red-500/40 bg-red-500/15 text-red-400"
									: "border-brand/35 bg-brand/10 text-brand",
							)}
						>
							{meme.narrativeIsOutbreak ? "Outbreak" : "Linked"} · R₀{" "}
							{formatSentiment("r0", meme.narrativeR0)}
						</button>
					) : null}
					<button
						type="button"
						onClick={() => setOpenTraction((v) => !v)}
						className={cn(
							"inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors",
							traction.isNew
								? "border-brand/40 bg-brand/15 text-brand"
								: "border-white/15 bg-black/30 text-muted-foreground hover:border-white/25 hover:text-foreground",
						)}
					>
						Traction · {traction.postCount}
					</button>
					<DeskBuyPanel
						symbol={meme.symbol}
						mint={meme.solanaAddress}
						compact
					/>
				</span>
			</div>
			{openTraction ? (
				<div className="mx-3 mb-3 rounded-xl border border-white/10 bg-black/35 px-3 py-2.5">
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div className="min-w-0">
							<p className="text-[10px] font-bold tracking-[0.14em] text-muted-foreground uppercase">
								24h Pulse traction
							</p>
							<p className="mt-1 text-[11px] text-muted-foreground">
								{traction.postCount} ingested post
								{traction.postCount === 1 ? "" : "s"} mentioning ${meme.symbol}
								{traction.firstSeenAt
									? ` · first ${ageLabel(traction.firstSeenAt)}`
									: ""}
								{traction.r0Now != null
									? ` · R₀ ${formatSentiment("r0", traction.r0Now)}`
									: ""}
								{traction.band ? ` · ${traction.band}` : ""}
							</p>
						</div>
						<TractionSpark points={traction.mentionSeries} />
					</div>
					{meme.narrative ? (
						<button
							type="button"
							onClick={() => onOpen(meme.narrative!)}
							className="mt-2 text-[11px] font-semibold text-brand underline-offset-2 hover:underline"
						>
							Open narrative
						</button>
					) : (
						<p className="mt-2 text-[11px] text-muted-foreground">
							No Pulse card yet — traction still counts. The score cron
							(~every 10m) creates one when posts exist; or run Desk
							traction fill in Admin to do it now. Then use{" "}
							<span className="text-foreground/80">Linked</span> /{" "}
							<span className="text-foreground/80">Open narrative</span>.
						</p>
					)}
				</div>
			) : null}
		</div>
	);
}
