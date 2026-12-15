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
		/** Pool / AMM vault vs ordinary wallet. */
		kind?: "wallet" | "lp";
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
	kind: "wallet" | "lp" | "others";
};

const LP_LABEL_RE =
	/\b(lp|pool|vault|amm|raydium|meteora|orca|pumpswap|pump\.fun|lifinity|phoenix|openbook|serum|fluxbeam|invariant)\b/i;

function holderKind(
	h: OutbreakDeskCoin["holders"][number],
): "wallet" | "lp" {
	if (h.kind === "lp" || h.kind === "wallet") return h.kind;
	if (h.label && LP_LABEL_RE.test(h.label)) return "lp";
	return "wallet";
}

/** Clamp + coerce a holder weight to a 0–1 fraction of supply. */
function asFraction(pct: number): number {
	if (!Number.isFinite(pct) || pct <= 0) return 0;
	// CG top_holders uses 0–100 strings ("31.0041"); tolerate 0–1 too.
	const frac = pct > 1 ? pct / 100 : pct;
	return Math.min(1, Math.max(0, frac));
}

function splitHolders(holders: OutbreakDeskCoin["holders"]) {
	const lp = holders.filter((h) => holderKind(h) === "lp");
	const wallets = holders.filter((h) => holderKind(h) === "wallet");
	const lpWeight = lp.reduce((sum, h) => sum + asFraction(h.percentage), 0);
	const walletWeight = wallets.reduce(
		(sum, h) => sum + asFraction(h.percentage),
		0,
	);
	return { lp, wallets, lpWeight, walletWeight };
}

/** Force pie slices to sum to exactly 1 (100%). */
function normalizeSlices(slices: HolderPieSlice[]): HolderPieSlice[] {
	const total = slices.reduce((sum, s) => sum + s.share, 0);
	if (total <= 0) return [];
	return slices.map((s) => ({ ...s, share: s.share / total }));
}

/** Two-slice overview: LP / pools vs all other holders (sums to 100%). */
export function buildLpVsHoldersPie(
	holders: OutbreakDeskCoin["holders"],
): HolderPieSlice[] {
	if (!holders.length) return [];
	const { lp, lpWeight, walletWeight } = splitHolders(holders);
	const slices: HolderPieSlice[] = [];
	if (lpWeight > 0) {
		const lpLabel =
			lp.length === 1 && lp[0]?.label
				? `LP · ${lp[0].label}`
				: `LP / pools${lp.length > 1 ? ` (${lp.length})` : ""}`;
		slices.push({
			key: "lp",
			label: lpLabel,
			share: lpWeight,
			kind: "lp",
		});
	}
	// Prefer known wallet weight; if LP dominates the list, still show remainder
	// of supply as holders when wallet rows are thin.
	const holdersWeight =
		walletWeight > 0
			? walletWeight
			: Math.max(0, 1 - Math.min(1, lpWeight));
	if (holdersWeight > 0) {
		slices.push({
			key: "holders",
			label: "Holders",
			share: holdersWeight,
			kind: "wallet",
		});
	}
	return normalizeSlices(slices);
}

/**
 * Wallet concentration only (LP excluded).
 * Slice weights come from wallet % of supply, then normalized to 100%.
 */
export function buildHolderPie(
	holders: OutbreakDeskCoin["holders"],
	minShare = 0.01,
): HolderPieSlice[] {
	if (!holders.length) return [];
	const { wallets } = splitHolders(holders);
	if (!wallets.length) return [];

	const weighted = wallets.map((h, i) => ({
		h,
		i,
		frac: asFraction(h.percentage),
	}));
	const major = weighted.filter((w) => w.frac >= minShare);
	const minorSum = weighted
		.filter((w) => w.frac < minShare)
		.reduce((sum, w) => sum + w.frac, 0);

	const slices: HolderPieSlice[] = [];
	for (const { h, i, frac } of major) {
		if (frac <= 0) continue;
		slices.push({
			key: h.address || `h-${i}`,
			label: h.label ?? `${h.address.slice(0, 4)}…${h.address.slice(-4)}`,
			share: frac,
			kind: "wallet",
		});
	}
	if (minorSum > 0) {
		slices.push({
			key: "others",
			label: "Others",
			share: minorSum,
			kind: "others",
		});
	}
	return normalizeSlices(slices);
}
