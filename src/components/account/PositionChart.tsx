import { useEffect, useMemo, useRef, useState } from "react";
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
	/** Ledger fill USD (tooltip only — marker sits on the chart line at trade time). */
	priceUsd?: number | null;
};

type LinePoint = { time: number; value: number };
type Mark = TradeMarker & { time: number; chartPrice: number };

const LINE_COLOR = "#facc15";
const BUY_COLOR = "#34d399";
const SELL_COLOR = "#fb7185";
const BAR_COLOR = "rgba(253, 230, 138, 0.55)";
const TEXT_COLOR = "rgba(161, 161, 170, 0.9)";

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

/** Price on the polyline at time t (linear between closes). */
function priceOnPath(candles: Candle[], tMs: number): number {
	const first = candles[0]!;
	const last = candles[candles.length - 1]!;
	if (tMs <= first.t) return first.close;
	if (tMs >= last.t) return last.close;
	for (let i = 0; i < candles.length - 1; i++) {
		const a = candles[i]!;
		const b = candles[i + 1]!;
		if (tMs >= a.t && tMs <= b.t) {
			const u = (tMs - a.t) / (b.t - a.t || 1);
			return a.close + (b.close - a.close) * u;
		}
	}
	return last.close;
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
	/** Live Desk spot — appended as the line tip so header “now” matches the chart. */
	spotPriceUsd?: number | null;
	/** Chart price at buy time (for header PnL). */
	onBuyChartPrice?: (priceUsd: number | null) => void;
	/** Tip of the line (live spot when available, else last close). */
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
	const [scrub, setScrub] = useState<{ t: number; price: number } | null>(
		null,
	);
	const [hover, setHover] = useState<Mark | null>(null);
	const hostRef = useRef<HTMLDivElement | null>(null);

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
		spotPriceUsd != null && Number.isFinite(spotPriceUsd) && spotPriceUsd > 0
			? spotPriceUsd
			: null;

	/**
	 * One data model for the whole chart: candle closes + a point exactly at
	 * every trade time (interpolated) + the live tip. Markers and the buy line
	 * come from this same series, so nothing can float off the line.
	 */
	const model = useMemo(() => {
		if (candles.length < 2) return null;
		const sorted = [...candles].sort((a, b) => a.t - b.t);
		const byTime = new Map<number, number>();
		for (const c of sorted) byTime.set(Math.floor(c.t / 1000), c.close);

		const marks: Mark[] = markers
			.filter((m) => Number.isFinite(m.t))
			.map((m) => {
				const chartPrice = priceOnPath(sorted, m.t);
				const time = Math.floor(m.t / 1000);
				return { ...m, time, chartPrice };
			});
		for (const m of marks) {
			if (!byTime.has(m.time)) byTime.set(m.time, m.chartPrice);
		}

		const nowSec = Math.floor(Date.now() / 1000);
		const lastCandleSec = Math.floor(sorted[sorted.length - 1]!.t / 1000);
		let tip: number | null = null;
		if (liveSpot != null) {
			const tipSec = Math.max(nowSec, lastCandleSec + 1);
			byTime.set(tipSec, liveSpot);
			tip = liveSpot;
		}

		const line: LinePoint[] = [...byTime.entries()]
			.sort((a, b) => a[0] - b[0])
			.map(([time, value]) => ({ time, value }));

		const buyPrices = marks
			.filter((m) => m.side === "buy" && m.chartPrice > 0)
			.map((m) => m.chartPrice);
		const avgBuy =
			buyPrices.length > 0
				? buyPrices.reduce((a, b) => a + b, 0) / buyPrices.length
				: null;
		const lastValue = line[line.length - 1]?.value ?? null;
		const minV = Math.min(...line.map((p) => p.value));

		const bars = traction
			.filter((p) => Number.isFinite(p.t) && p.mentions >= 0)
			.map((p) => ({ time: Math.floor(p.t / 1000), value: p.mentions }))
			.sort((a, b) => a.time - b.time)
			.filter((p, i, arr) => i === 0 || p.time !== arr[i - 1]!.time);

		return { line, marks, avgBuy, lastValue: tip ?? lastValue, minV, bars };
	}, [candles, markers, liveSpot, traction]);

	useEffect(() => {
		onBuyChartPrice?.(model?.avgBuy ?? null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [model?.avgBuy]);

	useEffect(() => {
		onChartSpot?.(model?.lastValue ?? null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [model?.lastValue]);

	// Render with TradingView's lightweight-charts (client only).
	useEffect(() => {
		if (loading || !model || !hostRef.current) return;
		const host = hostRef.current;
		let disposed = false;
		let cleanup: (() => void) | null = null;

		(async () => {
			const lib = await import("lightweight-charts");
			if (disposed) return;
			const {
				createChart,
				LineSeries,
				HistogramSeries,
				createSeriesMarkers,
				LineStyle,
				CrosshairMode,
			} = lib;

			const chart = createChart(host, {
				autoSize: true,
				layout: {
					background: { color: "transparent" },
					textColor: TEXT_COLOR,
					fontSize: 10,
					panes: { separatorColor: "rgba(255,255,255,0.08)" },
					attributionLogo: false,
				},
				grid: {
					vertLines: { visible: false },
					horzLines: { color: "rgba(255,255,255,0.04)" },
				},
				crosshair: {
					mode: CrosshairMode.Magnet,
					vertLine: { color: "rgba(255,255,255,0.35)", style: LineStyle.Dashed },
					horzLine: { color: "rgba(255,255,255,0.2)", style: LineStyle.Dashed },
				},
				rightPriceScale: { borderColor: "rgba(255,255,255,0.1)" },
				timeScale: {
					borderColor: "rgba(255,255,255,0.1)",
					timeVisible: true,
					secondsVisible: false,
					tickMarkFormatter: (time: number, type: number) => {
						const d = new Date(time * 1000);
						// 0 year, 1 month, 2 day-of-month, 3 time
						return type <= 2
							? d.toLocaleDateString(undefined, {
									month: "short",
									day: "numeric",
								})
							: d.toLocaleTimeString(undefined, {
									hour: "2-digit",
									minute: "2-digit",
								});
					},
				},
				localization: {
					timeFormatter: (time: number) => fmtAxisTime(time * 1000),
					priceFormatter: (p: number) => fmtPrice(p),
				},
			});

			// Enough decimals for sub-cent memecoin prices. (A "custom" format here
			// blanked the whole chart, so use the built-in price type.)
			const precision = Math.min(
				14,
				Math.max(2, Math.ceil(-Math.log10(model.minV)) + 4),
			);
			const priceSeries = chart.addSeries(LineSeries, {
				color: LINE_COLOR,
				lineWidth: 2,
				priceFormat: {
					type: "price",
					precision,
					minMove: Math.pow(10, -precision),
				},
				lastValueVisible: true,
				priceLineVisible: false,
				crosshairMarkerRadius: 4,
			});
			priceSeries.setData(
				model.line as unknown as Parameters<typeof priceSeries.setData>[0],
			);

			if (model.avgBuy != null) {
				priceSeries.createPriceLine({
					price: model.avgBuy,
					color: "rgba(52, 211, 153, 0.6)",
					lineWidth: 1,
					lineStyle: LineStyle.Dashed,
					axisLabelVisible: true,
					title: "buy",
				});
			}

			if (model.marks.length > 0) {
				const sortedMarks = [...model.marks].sort((a, b) => a.time - b.time);
				createSeriesMarkers(
					priceSeries as unknown as Parameters<
						typeof createSeriesMarkers
					>[0],
					sortedMarks.map((m) => ({
						time: m.time,
						position: "inBar" as const,
						shape: "circle" as const,
						color: m.side === "buy" ? BUY_COLOR : SELL_COLOR,
						text: m.side === "buy" ? "BUY" : "SELL",
						size: 1.4,
					})) as unknown as Parameters<typeof createSeriesMarkers>[1],
				);
			}

			let tractionSeries: ReturnType<typeof chart.addSeries> | null = null;
			if (model.bars.length > 0) {
				tractionSeries = chart.addSeries(
					HistogramSeries,
					{
						color: BAR_COLOR,
						priceFormat: { type: "volume" },
						lastValueVisible: false,
						priceLineVisible: false,
					},
					1,
				);
				tractionSeries.setData(
					model.bars as unknown as Parameters<
						typeof tractionSeries.setData
					>[0],
				);
				try {
					// Fixed px height — setStretchFactor blanked the chart in testing.
					chart.panes()[1]?.setHeight(80);
				} catch {
					/* ignore */
				}
			}

			chart.timeScale().fitContent();

			chart.subscribeCrosshairMove((param) => {
				if (!param.time || !param.seriesData) {
					setScrub(null);
					setHover(null);
					return;
				}
				const d = param.seriesData.get(priceSeries) as
					| { value?: number }
					| undefined;
				if (!d || d.value == null) {
					setScrub(null);
					setHover(null);
					return;
				}
				const timeSec = Number(param.time);
				setScrub({ t: timeSec * 1000, price: d.value });
				setHover(model.marks.find((m) => m.time === timeSec) ?? null);
			});

			cleanup = () => {
				chart.remove();
			};
		})();

		return () => {
			disposed = true;
			cleanup?.();
			setScrub(null);
			setHover(null);
		};
	}, [loading, model]);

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
		<div className={cn("space-y-3", className)}>
			<div>
				<div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
					<p className="text-[10px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
						Price · Traction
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

				{model ? (
					<div
						ref={hostRef}
						className="h-64 w-full"
						role="img"
						aria-label={`$${symbol} price and traction`}
					/>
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
									hover.side === "buy" ? "text-emerald-400" : "text-rose-400"
								}
							>
								{" "}
								· {hover.side === "buy" ? "BUY" : "SELL"}
								{hover.detail ? ` ${hover.detail}` : ""}
							</span>
						) : null}
						{model?.avgBuy != null ? (
							<span
								className={cn(
									"ml-1 num",
									scrub.price >= model.avgBuy
										? "text-emerald-400"
										: "text-rose-400",
								)}
							>
								{scrub.price >= model.avgBuy ? "+" : ""}
								{(
									((scrub.price - model.avgBuy) / model.avgBuy) *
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

			<div>
				{meta ? (
					<p className="text-[10px] text-muted-foreground">
						Traction (lower pane): {meta.postCount} posts / 24h
						{meta.r0Now != null ? ` · R₀ ${meta.r0Now.toFixed(2)}` : ""}
						{meta.band ? ` · ${meta.band}` : ""}
					</p>
				) : null}
				<p className="mt-0.5 text-[9px] leading-relaxed text-muted-foreground">
					Lower bars: hourly mention weight from Pulse signals matched to this
					ticker (engagement-scaled), on the same time axis as price — not the
					narrative card itself.
					{model && model.bars.length === 0
						? " No Desk traction series for this mint right now."
						: ""}
				</p>
			</div>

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
