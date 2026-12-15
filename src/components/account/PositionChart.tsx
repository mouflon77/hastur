import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getDeskPositionChartFn } from "#/server/swap";
import { cn } from "#/lib/cn";

type Candle = { t: number; open: number; high: number; low: number; close: number };
type Traction = { t: number; mentions: number };
export type TradeMarker = {
	t: number;
	side: "buy" | "sell";
	label?: string;
	detail?: string;
};

function fmtAxisTime(ms: number): string {
	const d = new Date(ms);
	return d.toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function fmtPrice(p: number): string {
	if (p >= 1) return p.toFixed(2);
	if (p >= 0.01) return p.toFixed(4);
	return p.toPrecision(3);
}

function timeTicks(t0: number, t1: number): number[] {
	const span = t1 - t0;
	if (span <= 0) return [t0];
	return [t0, t0 + span / 2, t1];
}

export function PositionChart({
	mint,
	symbol,
	markers,
	className,
}: {
	mint: string;
	symbol: string;
	markers: TradeMarker[];
	className?: string;
}) {
	const load = useServerFn(getDeskPositionChartFn);
	const [candles, setCandles] = useState<Candle[]>([]);
	const [traction, setTraction] = useState<Traction[]>([]);
	const [meta, setMeta] = useState<{
		r0Now: number | null;
		band: string | null;
		firstSeenAt: string | null;
		postCount: number;
	} | null>(null);
	const [loading, setLoading] = useState(true);
	const [hover, setHover] = useState<TradeMarker | null>(null);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		load({ data: { mint, symbol } })
			.then((res) => {
				if (cancelled) return;
				setCandles(res.candles ?? []);
				setTraction(res.traction ?? []);
				setMeta(res.meta ?? null);
			})
			.catch(() => {
				if (!cancelled) {
					setCandles([]);
					setTraction([]);
					setMeta(null);
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [load, mint, symbol]);

	const range = useMemo(() => {
		const times = [
			...candles.map((c) => c.t),
			...traction.map((p) => p.t),
			...markers.map((m) => m.t).filter(Number.isFinite),
		];
		if (times.length < 2 && candles.length < 2) return null;
		const t0 = Math.min(...times);
		const t1 = Math.max(...times);
		return { t0, t1, spanT: t1 - t0 || 1 };
	}, [candles, traction, markers]);

	const priceChart = useMemo(() => {
		if (!range || candles.length < 2) return null;
		const w = 360;
		const h = 128;
		const padL = 44;
		const padR = 10;
		const padT = 10;
		const padB = 22;
		const { t0, spanT } = range;
		const prices = candles.map((c) => c.close);
		const minP = Math.min(...prices);
		const maxP = Math.max(...prices);
		const spanP = maxP - minP || 1;

		const xOf = (t: number) => padL + ((t - t0) / spanT) * (w - padL - padR);
		const yOf = (p: number) =>
			padT + (1 - (p - minP) / spanP) * (h - padT - padB);

		const pricePath = candles
			.map(
				(c, i) =>
					`${i === 0 ? "M" : "L"}${xOf(c.t).toFixed(1)},${yOf(c.close).toFixed(1)}`,
			)
			.join(" ");

		const marks = markers
			.filter((m) => Number.isFinite(m.t))
			.map((m) => {
				const nearest = candles.reduce((best, c) =>
					Math.abs(c.t - m.t) < Math.abs(best.t - m.t) ? c : best,
				);
				return {
					...m,
					x: xOf(m.t),
					y: yOf(nearest.close),
					price: nearest.close,
				};
			});

		return {
			w,
			h,
			padL,
			padT,
			padB,
			pricePath,
			marks,
			minP,
			maxP,
			xOf,
			ticks: timeTicks(range.t0, range.t1),
		};
	}, [candles, markers, range]);

	const tractionChart = useMemo(() => {
		if (!range) return null;
		const w = 360;
		const h = 72;
		const padL = 44;
		const padR = 10;
		const padT = 8;
		const padB = 22;
		const { t0, spanT } = range;
		const maxM = Math.max(1, ...traction.map((p) => p.mentions));
		const xOf = (t: number) => padL + ((t - t0) / spanT) * (w - padL - padR);
		const barW = Math.max(
			2,
			((w - padL - padR) / Math.max(traction.length, 24)) * 0.7,
		);
		const bars = traction.map((p) => {
			const bh = (p.mentions / maxM) * (h - padT - padB);
			const x = xOf(p.t) - barW / 2;
			const y = h - padB - bh;
			return { ...p, x, y, bh, barW };
		});
		return {
			w,
			h,
			padL,
			maxM,
			bars,
			ticks: timeTicks(range.t0, range.t1),
			xOf,
		};
	}, [traction, range]);

	if (loading) {
		return (
			<div
				className={cn(
					"flex h-40 items-center justify-center text-[10px] text-muted-foreground",
					className,
				)}
			>
				Loading chart…
			</div>
		);
	}

	return (
		<div className={cn("space-y-4", className)}>
			{/* Price */}
			<div>
				<div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
					<p className="text-[10px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
						Price
					</p>
					<div className="flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
						<span className="inline-flex items-center gap-1">
							<span className="h-0.5 w-3 bg-brand" /> CoinGecko
						</span>
						<span className="inline-flex items-center gap-1">
							<span className="h-2 w-2 rounded-full bg-emerald-400" /> Buy
						</span>
						<span className="inline-flex items-center gap-1">
							<span className="h-2 w-2 rounded-full bg-rose-400" /> Sell
						</span>
					</div>
				</div>
				{priceChart ? (
					<svg
						viewBox={`0 0 ${priceChart.w} ${priceChart.h}`}
						className="h-32 w-full overflow-visible"
						role="img"
						aria-label={`$${symbol} price`}
					>
						{/* Y labels */}
						<text
							x={2}
							y={priceChart.padT + 4}
							className="fill-muted-foreground text-[8px] num"
						>
							{fmtPrice(priceChart.maxP)}
						</text>
						<text
							x={2}
							y={priceChart.h - priceChart.padB}
							className="fill-muted-foreground text-[8px] num"
						>
							{fmtPrice(priceChart.minP)}
						</text>
						{/* Grid */}
						<line
							x1={priceChart.padL}
							x2={priceChart.w - 10}
							y1={priceChart.padT}
							y2={priceChart.padT}
							className="stroke-white/5"
							strokeWidth={1}
						/>
						<line
							x1={priceChart.padL}
							x2={priceChart.w - 10}
							y1={priceChart.h - priceChart.padB}
							y2={priceChart.h - priceChart.padB}
							className="stroke-white/10"
							strokeWidth={1}
						/>
						{/* Vertical buy/sell guides */}
						{priceChart.marks.map((m, i) => (
							<g key={`guide-${m.side}-${m.t}-${i}`}>
								<line
									x1={m.x}
									x2={m.x}
									y1={priceChart.padT}
									y2={priceChart.h - priceChart.padB}
									className={
										m.side === "buy"
											? "stroke-emerald-400/35"
											: "stroke-rose-400/35"
									}
									strokeWidth={1}
									strokeDasharray="3 3"
								/>
							</g>
						))}
						<path
							d={priceChart.pricePath}
							fill="none"
							stroke="currentColor"
							strokeWidth="1.75"
							className="text-brand"
						/>
						{priceChart.marks.map((m, i) => (
							<g
								key={`mark-${m.side}-${m.t}-${i}`}
								onMouseEnter={() => setHover(m)}
								onMouseLeave={() => setHover(null)}
								className="cursor-pointer"
							>
								<circle
									cx={m.x}
									cy={m.y}
									r={5}
									className={
										m.side === "buy" ? "fill-emerald-400" : "fill-rose-400"
									}
								/>
								<circle
									cx={m.x}
									cy={m.y}
									r={9}
									className="fill-transparent"
								/>
								{/* Always-visible short label above marker */}
								<text
									x={m.x}
									y={Math.max(10, m.y - 10)}
									textAnchor="middle"
									className={
										m.side === "buy"
											? "fill-emerald-300 text-[8px] font-semibold"
											: "fill-rose-300 text-[8px] font-semibold"
									}
								>
									{m.side === "buy" ? "BUY" : "SELL"}
								</text>
							</g>
						))}
						{/* X ticks */}
						{priceChart.ticks.map((t, i) => (
							<text
								key={`pt-${t}`}
								x={priceChart.xOf(t)}
								y={priceChart.h - 4}
								textAnchor={
									i === 0 ? "start" : i === priceChart.ticks.length - 1 ? "end" : "middle"
								}
								className="fill-muted-foreground text-[7px] num"
							>
								{fmtAxisTime(t)}
							</text>
						))}
					</svg>
				) : (
					<p className="py-6 text-center text-[10px] text-muted-foreground">
						No price history yet
					</p>
				)}
				{hover ? (
					<p className="mt-1 text-[10px] text-foreground">
						<span
							className={
								hover.side === "buy" ? "text-emerald-400" : "text-rose-400"
							}
						>
							{hover.side === "buy" ? "Bought" : "Sold"}
						</span>
						{" · "}
						{fmtAxisTime(hover.t)}
						{hover.detail ? ` · ${hover.detail}` : null}
					</p>
				) : markers.length > 0 ? (
					<p className="mt-1 text-[10px] text-muted-foreground">
						Hover a marker for time · {markers.length} Desk trade
						{markers.length === 1 ? "" : "s"} on this chart
					</p>
				) : (
					<p className="mt-1 text-[10px] text-muted-foreground">
						No Desk ledger trades yet for this mint
					</p>
				)}
			</div>

			{/* Traction bars — separate chart */}
			<div>
				<div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
					<p className="text-[10px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
						Traction · Pulse mentions
					</p>
					{meta ? (
						<p className="text-[10px] text-muted-foreground">
							{meta.postCount} posts / 24h
							{meta.r0Now != null ? ` · R₀ ${meta.r0Now.toFixed(2)}` : ""}
							{meta.band ? ` · ${meta.band}` : ""}
						</p>
					) : null}
				</div>
				<p className="mb-1 text-[9px] leading-relaxed text-muted-foreground">
					Hourly mention weight from Pulse signals matched to this ticker
					(engagement-scaled). Same time window as price above — not the
					narrative card itself.
				</p>
				{tractionChart && tractionChart.bars.length > 0 ? (
					<svg
						viewBox={`0 0 ${tractionChart.w} ${tractionChart.h}`}
						className="h-20 w-full overflow-visible"
						role="img"
						aria-label={`$${symbol} traction mentions`}
					>
						<text
							x={2}
							y={12}
							className="fill-muted-foreground text-[8px] num"
						>
							{tractionChart.maxM}
						</text>
						<text
							x={2}
							y={tractionChart.h - 22}
							className="fill-muted-foreground text-[8px] num"
						>
							0
						</text>
						{tractionChart.bars.map((b) => (
							<rect
								key={b.t}
								x={b.x}
								y={b.y}
								width={b.barW}
								height={Math.max(1, b.bh)}
								rx={1}
								className="fill-amber-200/55"
							>
								<title>
									{fmtAxisTime(b.t)} · {b.mentions} mention wt
								</title>
							</rect>
						))}
						{/* Buy/sell time guides on traction too */}
						{priceChart?.marks.map((m, i) => (
							<line
								key={`tg-${m.t}-${i}`}
								x1={m.x}
								x2={m.x}
								y1={8}
								y2={tractionChart.h - 22}
								className={
									m.side === "buy"
										? "stroke-emerald-400/40"
										: "stroke-rose-400/40"
								}
								strokeWidth={1}
								strokeDasharray="2 2"
							/>
						))}
						{tractionChart.ticks.map((t, i) => (
							<text
								key={`tt-${t}`}
								x={tractionChart.xOf(t)}
								y={tractionChart.h - 4}
								textAnchor={
									i === 0
										? "start"
										: i === tractionChart.ticks.length - 1
											? "end"
											: "middle"
								}
								className="fill-muted-foreground text-[7px] num"
							>
								{fmtAxisTime(t)}
							</text>
						))}
					</svg>
				) : (
					<p className="py-4 text-center text-[10px] text-muted-foreground">
						No Desk traction series for this mint right now
					</p>
				)}
			</div>

			{/* Trade log */}
			{markers.length > 0 ? (
				<ul className="space-y-1 border-t border-white/5 pt-2">
					{markers
						.slice()
						.sort((a, b) => b.t - a.t)
						.map((m, i) => (
							<li
								key={`${m.side}-${m.t}-${i}`}
								className="flex flex-wrap items-baseline justify-between gap-2 text-[10px]"
							>
								<span
									className={
										m.side === "buy"
											? "font-semibold text-emerald-400"
											: "font-semibold text-rose-400"
									}
								>
									{m.side === "buy" ? "Buy" : "Sell"}
								</span>
								<span className="num text-muted-foreground">
									{fmtAxisTime(m.t)}
								</span>
								{m.detail ? (
									<span className="num text-foreground">{m.detail}</span>
								) : null}
							</li>
						))}
				</ul>
			) : null}
		</div>
	);
}
