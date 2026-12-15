import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { cn } from "#/lib/cn";
import {
	ANALYTICS_PERIODS,
	type AnalyticsPeriod,
	type OutbreakSource,
	type StoryLane,
	type TokenAnalytics,
} from "#/lib/tokenAnalytics";
import { tokenAnalyticsFn } from "#/server/analytics";

const PERIOD_LABEL: Record<AnalyticsPeriod, string> = {
	"24h": "24h",
	"7d": "7 days",
	"30d": "30 days",
	"90d": "90 days",
	all: "All time",
};

const SOURCE_LABEL: Record<OutbreakSource, string> = {
	x: "X",
	youtube: "YouTube",
	reddit: "Reddit",
	news: "News",
};

const SOURCE_COLOR: Record<OutbreakSource, string> = {
	x: "#fbca37",
	youtube: "#ff7a59",
	reddit: "#c084fc",
	news: "#4e95ff",
};

const LANE_LABEL: Record<StoryLane, string> = {
	early: "Early",
	forming: "Forming",
	outbreak: "Outbreak",
};

const DUST_COLOR = "#fbca37";
const LIVE_COLOR = "#2ecc71";

type Slice = { id: string; count: number; color: string };

function formatDuration(hours: number | null): string {
	if (hours == null) return "—";
	const totalMinutes = Math.max(0, Math.round(hours * 60));
	const wholeHours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	if (wholeHours < 48) {
		if (wholeHours === 0) return `${minutes}m`;
		return minutes === 0 ? `${wholeHours}h` : `${wholeHours}h ${minutes}m`;
	}
	const days = Math.floor(wholeHours / 24);
	const remHours = wholeHours % 24;
	return remHours === 0 ? `${days}d` : `${days}d ${remHours}h`;
}

function formatMark(iso: string): string {
	const normalized = iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`;
	const date = new Date(normalized);
	if (Number.isNaN(date.getTime())) return iso;
	return new Intl.DateTimeFormat("en-GB", {
		day: "numeric",
		month: "long",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "UTC",
		timeZoneName: "short",
	}).format(date);
}

function formatUsd(usd: number | null): string {
	if (usd == null || !Number.isFinite(usd) || usd <= 0) return "—";
	if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`;
	if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
	if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`;
	return `$${Math.round(usd)}`;
}

function Donut({ slices, center }: { slices: Slice[]; center: string }) {
	const drawn = slices.filter((slice) => slice.count > 0);
	const total = drawn.reduce((sum, slice) => sum + slice.count, 0);
	const label = drawn.map((slice) => `${slice.id} ${slice.count}`).join(", ");
	if (total === 0) {
		return (
			<svg
				viewBox="0 0 120 120"
				className="h-36 w-36"
				role="img"
				aria-label="No tokens in this window"
			>
				<circle
					cx="60"
					cy="60"
					r="46"
					fill="none"
					stroke="rgba(255,255,255,0.12)"
					strokeWidth="16"
				/>
				<text
					x="60"
					y="64"
					textAnchor="middle"
					fill="#e3e1e9"
					fontSize="16"
					fontWeight="700"
				>
					{center}
				</text>
			</svg>
		);
	}
	if (drawn.length === 1) {
		const only = drawn[0]!;
		return (
			<svg
				viewBox="0 0 120 120"
				className="h-36 w-36"
				role="img"
				aria-label={label}
			>
				<circle cx="60" cy="60" r="46" fill={only.color} />
				<circle cx="60" cy="60" r="28" fill="#12131a" />
				<text
					x="60"
					y="64"
					textAnchor="middle"
					fill="#e3e1e9"
					fontSize="16"
					fontWeight="700"
				>
					{center}
				</text>
			</svg>
		);
	}
	let angle = -Math.PI / 2;
	const arcs = drawn.map((slice) => {
		const sweep = (slice.count / total) * Math.PI * 2;
		const start = angle;
		const end = angle + sweep;
		angle = end;
		const large = sweep > Math.PI ? 1 : 0;
		const x1 = 60 + 46 * Math.cos(start);
		const y1 = 60 + 46 * Math.sin(start);
		const x2 = 60 + 46 * Math.cos(end);
		const y2 = 60 + 46 * Math.sin(end);
		return (
			<path
				key={slice.id}
				d={`M 60 60 L ${x1} ${y1} A 46 46 0 ${large} 1 ${x2} ${y2} Z`}
				fill={slice.color}
			/>
		);
	});
	return (
		<svg
			viewBox="0 0 120 120"
			className="h-36 w-36"
			role="img"
			aria-label={label}
		>
			{arcs}
			<circle cx="60" cy="60" r="28" fill="#12131a" />
			<text
				x="60"
				y="64"
				textAnchor="middle"
				fill="#e3e1e9"
				fontSize="16"
				fontWeight="700"
			>
				{center}
			</text>
		</svg>
	);
}

function Mini({
	label,
	value,
	color,
}: {
	label: string;
	value: string;
	color?: string;
}) {
	return (
		<article className="rounded-xl border border-white/8 bg-black/25 px-3 py-2">
			<p className="flex items-center gap-1.5 text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
				{color ? (
					<span
						className="h-2 w-2 shrink-0 rounded-full"
						style={{ background: color }}
					/>
				) : null}
				{label}
			</p>
			<p className="mt-0.5 text-lg font-bold tracking-tight tabular-nums">
				{value}
			</p>
		</article>
	);
}

export function AnalyticsPanel() {
	const load = useServerFn(tokenAnalyticsFn);
	const [period, setPeriod] = useState<AnalyticsPeriod>("7d");
	const [stats, setStats] = useState<TokenAnalytics | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		setError(null);
		load({ data: { period } })
			.then((next) => {
				if (!cancelled) setStats(next);
			})
			.catch(() => {
				if (!cancelled) {
					setStats(null);
					setError("Could not load analytics.");
				}
			});
		return () => {
			cancelled = true;
		};
	}, [load, period]);

	const dash = "…";
	const tracked = stats ? String(stats.tracked) : dash;
	const dustSlices: Slice[] = [
		{ id: "Turned to dust", count: stats?.dust ?? 0, color: DUST_COLOR },
		{ id: "Did not dust", count: stats?.live ?? 0, color: LIVE_COLOR },
	];
	const sourceSlices: Slice[] = (
		Object.keys(SOURCE_LABEL) as OutbreakSource[]
	).map((source) => ({
		id: SOURCE_LABEL[source],
		count: stats?.outbreakBySource[source] ?? 0,
		color: SOURCE_COLOR[source],
	}));
	const sourceTotal = sourceSlices.reduce((sum, slice) => sum + slice.count, 0);

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<p className="max-w-xl text-sm text-muted-foreground">
					Tokens launched in this window that are tied to a story. Outbreak
					means that story scored outbreak.
				</p>
				<div className="flex gap-2 overflow-x-auto pb-1">
					{ANALYTICS_PERIODS.map((item) => (
						<button
							key={item}
							type="button"
							onClick={() => setPeriod(item)}
							className={cn(
								"shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold tracking-wide",
								period === item
									? "border-brand/40 bg-brand/15 text-brand"
									: "border-white/10 bg-black/25 text-muted-foreground hover:text-foreground",
							)}
						>
							{PERIOD_LABEL[item]}
						</button>
					))}
				</div>
			</div>

			{error ? <p className="text-sm text-red-300">{error}</p> : null}

			<section className="space-y-3">
				<h2 className="text-sm font-semibold">Stories and coins</h2>
				<p className="text-xs text-muted-foreground">
					Stories updated in this window, in the column they are in now. With a
					coin means a token is connected. Stories without a coin stay on this
					chart only.
				</p>
				<div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
					{(Object.keys(LANE_LABEL) as StoryLane[]).map((lane) => {
						const split = stats?.storiesByLane[lane];
						return (
							<article
								key={lane}
								className="rounded-xl border border-white/8 bg-black/25 px-3 py-3"
							>
								<p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
									{LANE_LABEL[lane]}
								</p>
								<p className="mt-2 text-lg font-bold tracking-tight tabular-nums">
									{split ? String(split.coin) : dash}
									<span className="ml-2 text-[11px] font-semibold text-muted-foreground">
										with a coin
									</span>
								</p>
								<p className="mt-1 text-lg font-bold tracking-tight tabular-nums">
									{split ? String(split.none) : dash}
									<span className="ml-2 text-[11px] font-semibold text-muted-foreground">
										no coin
									</span>
								</p>
							</article>
						);
					})}
				</div>
			</section>

			<section className="panel p-4">
				<div className="flex justify-center">
					<Donut slices={dustSlices} center={tracked} />
				</div>
				<p className="mt-2 text-center text-[11px] text-muted-foreground">
					The chart splits tracked tokens into dust and still live. Outbreak can
					sit in either.
				</p>
				<div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
					<Mini label="Tokens tracked" value={tracked} />
					<Mini
						label="Turned to dust"
						value={stats ? String(stats.dust) : dash}
						color={DUST_COLOR}
					/>
					<Mini
						label="Did not dust"
						value={stats ? String(stats.live) : dash}
						color={LIVE_COLOR}
					/>
					<Mini
						label="Reached outbreak"
						value={stats ? String(stats.outbreak) : dash}
					/>
				</div>
			</section>

			<section className="panel space-y-3 p-4">
				<h2 className="text-sm font-semibold">Outbreak by source</h2>
				<div className="flex justify-center">
					<Donut
						slices={sourceSlices}
						center={stats ? String(sourceTotal) : dash}
					/>
				</div>
				<p className="text-center text-[11px] text-muted-foreground">
					A token can count in more than one source. Reddit is news whose link
					or id points at Reddit. The centre is those source counts added up.
				</p>
				<div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
					{(Object.keys(SOURCE_LABEL) as OutbreakSource[]).map((source) => (
						<Mini
							key={source}
							label={SOURCE_LABEL[source]}
							value={stats ? String(stats.outbreakBySource[source]) : dash}
							color={SOURCE_COLOR[source]}
						/>
					))}
				</div>
			</section>

			<section className="space-y-3">
				<h2 className="text-sm font-semibold">Time to ATH FDV</h2>
				<p className="text-xs text-muted-foreground">
					Peaks recorded in this window (forward-only from when ATH FDV
					tracking started). Mean hours is launch → first/latest ATH FDV stamp.
					Mean ATH is the average peak fully diluted value.
					{period === "all"
						? ""
						: ` This view only counts peaks in the last ${PERIOD_LABEL[period]}.`}
				</p>
				<div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
					<Mini
						label="Peaks sampled"
						value={stats ? String(stats.athSample) : dash}
					/>
					<Mini
						label="Mean time to ATH"
						value={stats ? formatDuration(stats.athMeanHours) : dash}
					/>
					<Mini
						label="Mean ATH FDV"
						value={stats ? formatUsd(stats.athMeanFdvUsd) : dash}
					/>
				</div>
			</section>

			<section className="space-y-3">
				<h2 className="text-sm font-semibold">Median time to dust</h2>
				<p className="text-xs text-muted-foreground">
					{stats?.dustTrackedSince
						? `Recording started ${formatMark(stats.dustTrackedSince)}. `
						: "Lane recording is not in this database yet. "}
					Duration is from launch until the price fell from its high into dust.
					A coin is counted as soon as that fall happens. The lane is the story
					column at that moment. Early is a connected story that is still early.
					A story with no coin is left out, and so are tokens closed because
					they never got a price, and tokens that dusted before recording
					started.
					{period === "all"
						? ""
						: ` This view only counts falls in the last ${PERIOD_LABEL[period]}.`}
				</p>
				<div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
					{(Object.keys(LANE_LABEL) as StoryLane[]).map((lane) => (
						<Mini
							key={lane}
							label={LANE_LABEL[lane]}
							value={stats ? formatDuration(stats.dustMedianHours[lane]) : dash}
						/>
					))}
				</div>
				{stats ? (
					<p className="text-[11px] text-muted-foreground">
						{stats.dustByLane.early} early · {stats.dustByLane.forming} forming
						· {stats.dustByLane.outbreak} outbreak
					</p>
				) : null}
			</section>
		</div>
	);
}
