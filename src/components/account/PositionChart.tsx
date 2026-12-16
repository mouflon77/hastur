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
	/** Ledger fill USD (tooltip only — marker sits on chart close at trade time). */
	priceUsd?: number | null;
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

/** Screen → viewBox coords (handles letterboxing from preserveAspectRatio). */
function pointerInSvg(
	svg: SVGSVGElement,
	clientX: number,
	clientY: number,
): { x: number; y: number } | null {
	const ctm = svg.getScreenCTM();
	if (!ctm) return null;
	const pt = svg.createSVGPoint();
	pt.x = clientX;
	pt.y = clientY;
	const local = pt.matrixTransform(ctm.inverse());
	return { x: local.x, y: local.y };
}

/** Price on the polyline at time t (linear between closes) — sits on the drawn path. */
function priceOnPath(
	candles: Candle[],
	t: number,
): { t: number; price: number } | null {
	if (candles.length < 1) return null;
	if (candles.length === 1) {
		return { t: candles[0]!.t, price: candles[0]!.close };
	}
	if (t <= candles[0]!.t) {
		return { t: candles[0]!.t, price: candles[0]!.close };
	}
	const last = candles[candles.length - 1]!;
	if (t >= last.t) return { t: last.t, price: last.close };
	for (let i = 0; i < candles.length - 1; i++) {
		const a = candles[i]!;
		const b = candles[i + 1]!;
		if (t >= a.t && t <= b.t) {
			const span = b.t - a.t || 1;
			const u = (t - a.t) / span;
			return { t, price: a.close + (b.close - a.close) * u };
		}
	}
	return { t: last.t, price: last.close };
}

export function PositionChart({
	mint,
	symbol,
	markers,
	spotPriceUsd,
	onBuyChartPrice,
	onChartSpot,
	className,
}: {
	mint: string;
	symbol: string;
	markers: TradeMarker[];
	/** Live Desk spot — appended as path tip so header “now” matches the chart. */
	spotPriceUsd?: number | null;
	/** Chart close at buy time (for header PnL). */
	onBuyChartPrice?: (priceUsd: number | null) => void;
	/** Tip of yellow line (last close, or live spot when provided). */
	onChartSpot?: (priceUsd: number | null) => void;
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
	const [scrub, setScrub] = useState<{
		t: number;
		price: number;
		x: number;
		y: number;
	} | null>(null);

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

	const liveSpot =
		spotPriceUsd != null &&
		Number.isFinite(spotPriceUsd) &&
		spotPriceUsd > 0
			? spotPriceUsd
			: null;

	const range = useMemo(() => {
		const times = [
			...candles.map((c) => c.t),
			...traction.map((p) => p.t),
			...markers.map((m) => m.t).filter(Number.isFinite),
			// Stretch to now so live tip / scrub align with “current”.
			Date.now(),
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
		// Scale from candle closes + live tip — markers sit on the polyline.
		const prices = candles.map((c) => c.close);
		if (liveSpot != null) prices.push(liveSpot);
		const rawMin = Math.min(...prices);
		const rawMax = Math.max(...prices);
		const rawSpan = rawMax - rawMin || rawMax * 0.02 || 1;
		const minP = rawMin - rawSpan * 0.04;
		const maxP = rawMax + rawSpan * 0.04;
		const spanP = maxP - minP || 1;

		const xOf = (t: number) => padL + ((t - t0) / spanT) * (w - padL - padR);
		const yOf = (p: number) =>
			padT + (1 - (p - minP) / spanP) * (h - padT - padB);

		const points = candles.map((c) => ({
			t: c.t,
			price: c.close,
			x: xOf(c.t),
			y: yOf(c.close),
		}));

		// Tip = Desk spot so header “now” and chart endpoint are the same number.
		if (liveSpot != null) {
			const tipT = Math.max(points[points.length - 1]!.t, Date.now());
			points.push({
				t: tipT,
				price: liveSpot,
				x: xOf(tipT),
				y: yOf(liveSpot),
			});
		}

		const pricePath = points
			.map(
				(p, i) =>
					`${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`,
			)
			.join(" ");

		const marks = markers
			.filter((m) => Number.isFinite(m.t))
			.map((m) => {
				const onPath = priceOnPath(candles, m.t);
				const onChart = onPath?.price ?? candles[0]!.close;
				const markT = onPath?.t ?? m.t;
				const fill =
					m.priceUsd != null &&
					Number.isFinite(m.priceUsd) &&
					m.priceUsd > 0
						? m.priceUsd
						: onChart;
				// Same (x,y) as the polyline at trade time — not nearest-bar Y alone.
				return {
					...m,
					x: xOf(markT),
					y: yOf(onChart),
					price: onChart,
					chartPrice: onChart,
					fillPrice: fill,
				};
			});

		const buyChartPrices = marks
			.filter((m) => m.side === "buy" && m.chartPrice > 0)
			.map((m) => m.chartPrice);
		const avgBuy =
			buyChartPrices.length > 0
				? buyChartPrices.reduce((a, b) => a + b, 0) / buyChartPrices.length
				: null;
		const lastClose = points[points.length - 1]?.price ?? null;

		return {
			w,
			h,
			padL,
			padR,
			padT,
			padB,
			pricePath,
			points,
			marks,
			minP,
			maxP,
			avgBuy,
			lastClose,
			yOf,
			xOf,
			ticks: timeTicks(range.t0, range.t1),
		};
	}, [candles, markers, range, liveSpot]);

	useEffect(() => {
		onBuyChartPrice?.(priceChart?.avgBuy ?? null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [priceChart?.avgBuy]);

	useEffect(() => {
		onChartSpot?.(priceChart?.lastClose ?? null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [priceChart?.lastClose]);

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
							<span className="h-0.5 w-3 bg-brand" /> CoinGecko + live tip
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
						preserveAspectRatio="none"
						className="h-32 w-full touch-none"
						role="img"
						aria-label={`$${symbol} price`}
						onMouseLeave={() => {
							setScrub(null);
							setHover(null);
						}}
						onMouseMove={(e) => {
							const svg = e.currentTarget;
							const local = pointerInSvg(svg, e.clientX, e.clientY);
							if (!local) return;
							const pts = priceChart.points;
							if (!pts.length) return;
							let best = pts[0]!;
							let bestDist = Math.abs(best.x - local.x);
							for (let i = 1; i < pts.length; i++) {
								const p = pts[i]!;
								const d = Math.abs(p.x - local.x);
								if (d < bestDist) {
									best = p;
									bestDist = d;
								}
							}
							setScrub(best);
							const nearMark = priceChart.marks.find(
								(m) => Math.abs(m.x - best.x) < 10,
							);
							setHover(nearMark ?? null);
						}}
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
							x2={priceChart.w - priceChart.padR}
							y1={priceChart.padT}
							y2={priceChart.padT}
							className="stroke-white/5"
							strokeWidth={1}
						/>
						<line
							x1={priceChart.padL}
							x2={priceChart.w - priceChart.padR}
							y1={priceChart.h - priceChart.padB}
							y2={priceChart.h - priceChart.padB}
							className="stroke-white/10"
							strokeWidth={1}
						/>
						<path
							d={priceChart.pricePath}
							fill="none"
							stroke="currentColor"
							strokeWidth="1.75"
							className="text-brand"
						/>
						{priceChart.avgBuy != null ? (
							<g>
								<line
									x1={priceChart.padL}
									x2={priceChart.w - priceChart.padR}
									y1={priceChart.yOf(priceChart.avgBuy)}
									y2={priceChart.yOf(priceChart.avgBuy)}
									className="stroke-emerald-400/50"
									strokeWidth="1"
									strokeDasharray="4 3"
								/>
								<text
									x={priceChart.w - priceChart.padR}
									y={priceChart.yOf(priceChart.avgBuy) - 3}
									textAnchor="end"
									className="fill-emerald-300/90 text-[7px] num"
								>
									buy {fmtPrice(priceChart.avgBuy)}
								</text>
							</g>
						) : null}
						{/* Vertical time guide through on-chart marker */}
						{priceChart.marks.map((m, i) => (
							<g key={`guide-${m.side}-${m.t}-${i}`}>
								<line
									x1={m.x}
									x2={m.x}
									y1={priceChart.padT}
									y2={priceChart.h - priceChart.padB}
									className={
										m.side === "buy"
											? "stroke-emerald-400/30"
											: "stroke-rose-400/30"
									}
									strokeWidth={1}
									strokeDasharray="3 3"
								/>
							</g>
						))}
						{/* Scrub crosshair */}
						{scrub ? (
							<g pointerEvents="none">
								<line
									x1={scrub.x}
									x2={scrub.x}
									y1={priceChart.padT}
									y2={priceChart.h - priceChart.padB}
									className="stroke-white/35"
									strokeWidth={1}
									strokeDasharray="2 2"
								/>
								<line
									x1={priceChart.padL}
									x2={priceChart.w - priceChart.padR}
									y1={scrub.y}
									y2={scrub.y}
									className="stroke-white/20"
									strokeWidth={1}
									strokeDasharray="2 2"
								/>
								<circle
									cx={scrub.x}
									cy={scrub.y}
									r={3.5}
									className="fill-brand stroke-black"
									strokeWidth={1}
								/>
								{/* Price pill */}
								<rect
									x={Math.min(
										scrub.x + 8,
										priceChart.w - priceChart.padR - 72,
									)}
									y={Math.max(2, scrub.y - 18)}
									width={70}
									height={14}
									rx={3}
									className="fill-black/80 stroke-white/15"
									strokeWidth={1}
								/>
								<text
									x={
										Math.min(
											scrub.x + 8,
											priceChart.w - priceChart.padR - 72,
										) + 35
									}
									y={Math.max(2, scrub.y - 18) + 10}
									textAnchor="middle"
									className="fill-foreground text-[8px] font-semibold num"
								>
									${fmtPrice(scrub.price)}
								</text>
							</g>
						) : null}
						{priceChart.marks.map((m, i) => (
							<g key={`mark-${m.side}-${m.t}-${i}`}>
								<circle
									cx={m.x}
									cy={m.y}
									r={5}
									className={
										m.side === "buy" ? "fill-emerald-400" : "fill-rose-400"
									}
								/>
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
									i === 0
										? "start"
										: i === priceChart.ticks.length - 1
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
					<p className="py-6 text-center text-[10px] text-muted-foreground">
						No price history yet
					</p>
				)}
				{scrub ? (
					<p className="mt-1 text-[10px] text-foreground">
						<span className="num font-semibold">${fmtPrice(scrub.price)}</span>
						<span className="text-muted-foreground">
							{" "}
							· {fmtAxisTime(scrub.t)}
						</span>
						{hover ? (
							<span
								className={
									hover.side === "buy"
										? "text-emerald-400"
										: "text-rose-400"
								}
							>
								{" "}
								· {hover.side === "buy" ? "BUY" : "SELL"}
								{hover.detail ? ` ${hover.detail}` : ""}
							</span>
						) : null}
						{priceChart?.avgBuy != null ? (
							<span
								className={cn(
									"ml-1 num",
									scrub.price >= priceChart.avgBuy
										? "text-emerald-400"
										: "text-rose-400",
								)}
							>
								{scrub.price >= priceChart.avgBuy ? "+" : ""}
								{(
									((scrub.price - priceChart.avgBuy) / priceChart.avgBuy) *
									100
								).toFixed(1)}
								% vs buy
							</span>
						) : null}
					</p>
				) : (
					<p className="mt-1 text-[10px] text-muted-foreground">
						Hover the chart for price · time
						{markers.length > 0
							? ` · ${markers.length} Desk trade${markers.length === 1 ? "" : "s"}`
							: ""}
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
