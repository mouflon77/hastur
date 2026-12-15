import type { NarrativeCard } from "#/data/types";

/** One Solana launch enriched for the Outbreak Market Desk. */
export type OutbreakDeskCoin = {
	launchId: string;
	address: string;
	symbol: string;
	name: string;
	venue: string;
	chain: string;
	lifecycleStage: string;
	priceUsd: number | null;
	fdvUsd: number | null;
	reserveUsd: number | null;
	priceChange24h: number | null;
	holdersCount: number | null;
	top10Share: number | null;
	mintAuthorityLive: boolean | null;
	freezeAuthorityLive: boolean | null;
	gtScore: number | null;
	imageUrl: string | null;
	holders: Array<{
		address: string;
		percentage: number;
		label: string | null;
	}>;
	candles: Array<{
		t: number;
		open: number;
		high: number;
		low: number;
		close: number;
		volume: number | null;
	}>;
};

export type OutbreakDeskRow = {
	narrative: NarrativeCard;
	r0: number;
	coins: OutbreakDeskCoin[];
	/** Sum of CoinGecko FDV (fallback reserve) across linked Solana coins. */
	marketFdvUsd: number;
	/** Share of this Outbreak's FDV among all Desk rows (0–1). */
	marketShare: number;
};

export type OutbreakDeskTractionPoint = {
	t: number;
	mentions: number;
};

/** 24h Pulse-ingested traction for a CoinGecko top-30 meme. */
export type OutbreakDeskTraction = {
	windowHours: 24;
	postCount: number;
	mentionSeries: OutbreakDeskTractionPoint[];
	r0Now: number | null;
	r0Peak: number | null;
	band: string | null;
	/** First seen or R₀ up within the last 6h. */
	isNew: boolean;
	firstSeenAt: string | null;
};

/** CoinGecko-listed Solana meme with optional Hastur narrative match. */
export type OutbreakDeskMeme = {
	rank: number;
	coingeckoId: string;
	symbol: string;
	name: string;
	imageUrl: string | null;
	priceUsd: number | null;
	marketCapUsd: number | null;
	fdvUsd: number | null;
	volume24hUsd: number | null;
	priceChange24h: number | null;
	solanaAddress: string | null;
	/** Matched Hastur launch id when we have the mint locally. */
	launchId: string | null;
	/** Best linked narrative for this meme (Outbreak preferred). */
	narrative: NarrativeCard | null;
	narrativeR0: number | null;
	narrativeIsOutbreak: boolean;
	traction: OutbreakDeskTraction;
};

export type OutbreakDeskResponse = {
	updatedAt: string;
	rows: OutbreakDeskRow[];
	memes: OutbreakDeskMeme[];
	totalMarketFdvUsd: number;
	source: "coingecko";
};

export const DESK_TRACTION_WINDOW_MS = 24 * 3600_000;
export const DESK_NEW_WINDOW_MS = 6 * 3600_000;

export function moneyUsd(usd: number | null | undefined): string {
	if (usd == null || !Number.isFinite(usd) || usd <= 0) return "—";
	if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`;
	if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
	if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`;
	return `$${usd.toFixed(2)}`;
}

/** Token spot price — 6 decimals for Desk top-30 / memecoin prices. */
export function priceUsdFine(usd: number | null | undefined): string {
	if (usd == null || !Number.isFinite(usd) || usd < 0) return "—";
	if (usd === 0) return "$0.000000";
	if (usd >= 1_000) return moneyUsd(usd);
	if (usd >= 1) return `$${usd.toFixed(2)}`;
	return `$${usd.toFixed(6)}`;
}

export function pctLabel(share: number | null | undefined): string {
	if (share == null || !Number.isFinite(share)) return "—";
	return `${(share * 100).toFixed(1)}%`;
}

export function emptyTraction(): OutbreakDeskTraction {
	return {
		windowHours: 24,
		postCount: 0,
		mentionSeries: [],
		r0Now: null,
		r0Peak: null,
		band: null,
		isNew: false,
		firstSeenAt: null,
	};
}

export type HolderPieSlice = {
	key: string;
	label: string;
	share: number;
};

/**
 * Pie slices from CoinGecko top holders: keep wallets ≥ minShare labeled;
 * fold smaller wallets + residual supply into grey "Others".
 */
export function buildHolderPie(
	holders: OutbreakDeskCoin["holders"],
	minShare = 0.01,
): HolderPieSlice[] {
	if (!holders.length) return [];
	const major = holders.filter((h) => h.percentage >= minShare);
	const minorSum = holders
		.filter((h) => h.percentage < minShare)
		.reduce((sum, h) => sum + h.percentage, 0);
	const majorSum = major.reduce((sum, h) => sum + h.percentage, 0);
	const residual = Math.max(0, 1 - majorSum - minorSum);
	const others = minorSum + residual;
	const slices: HolderPieSlice[] = major.map((h, i) => ({
		key: h.address || `h-${i}`,
		label: h.label ?? `${h.address.slice(0, 4)}…${h.address.slice(-4)}`,
		share: h.percentage,
	}));
	if (others >= 0.005) {
		slices.push({ key: "others", label: "Others", share: others });
	}
	return slices;
}
