export type Category = "social" | "news" | "sports";
export type NarrativeStage = "early" | "forming" | "accelerating";
export type SentimentBand = "controlled" | "endemic" | "outbreak";
export type LifecycleStage = "launched" | "graduated" | "ath" | "dust";
export type Venue = "pumpfun" | "pons";
export type SignalSource = "x" | "youtube" | "news" | "sports" | "tiktok";
/** Capsule shown on a story. Reddit is stored as news and split out here. */
export type BadgeSource = SignalSource | "reddit";
/** Picture lane for a story. Reddit is stored as news, told apart by source id. */
export type PostKind = "youtube" | "x" | "news" | "reddit";

export type NarrativeCover = {
	kind: PostKind;
	/** A real picture, when we have one. Otherwise the board uses the source default. */
	src: string | null;
};

/** Latest check versus the one before it. */
export type NarrativeTrend = "up" | "down" | "flat";

export type LaunchSocial = {
	type: string;
	url: string;
	/** Post text or profile bio. */
	text: string | null;
	/** status is one X post. profile is the account bio. */
	kind?: "status" | "profile" | null;
	status_id?: string | null;
	occurred_at?: string | null;
	engagement?: number | null;
};

export type Launch = {
	id: string;
	venue: Venue;
	chain: string;
	address: string;
	name: string;
	symbol: string;
	uri: string | null;
	/** What the token says it is. Null until we have read the launch socials. */
	description: string | null;
	socials: LaunchSocial[] | null;
	lifecycle_stage: LifecycleStage;
	launched_at: string;
	graduated_at: string | null;
	ath_usd: number | null;
	ath_at: string | null;
	dust_at: string | null;
	first_price_usd: number | null;
	final_price_usd: number | null;
	final_mcap_usd: number | null;
	/** Mint supply in whole tokens. Null until Alchemy reads it. */
	total_supply: number | null;
	/** Latest price times total supply. */
	final_fdv_usd: number | null;
	/** Peak fully diluted value seen so far. */
	ath_fdv_usd: number | null;
	/** When ath_fdv_usd was last raised. */
	ath_fdv_at: string | null;
	/** Provider behind the last cron price: coingecko, dexscreener, geckoterminal, alchemy. */
	price_source?: string | null;
};

export type Signal = {
	id: string;
	source: SignalSource;
	source_id: string;
	body: string;
	url: string | null;
	entities: string[];
	engagement: number;
	occurred_at: string;
};

export type Narrative = {
	id: string;
	slug: string;
	/** Public address, letters and digits only. Empty until the row is stamped. */
	share_code: string;
	title: string;
	thesis: string;
	category: Category;
	stage: NarrativeStage;
	attention: number;
	gap: number;
	velocity: number;
	/** Semantic convergence. Null until two hourly windows have enough posts. */
	s_conv: number | null;
	/** Fringe leak ratio. Above 1 means the frame left its niche. */
	s_fringe: number | null;
	/** Abnormal audience velocity. 1 is this post's usual pace. */
	v_abn: number | null;
	/** SIR reproduction number. */
	r0: number | null;
	/** Peak SIR reproduction number seen so far. */
	r0_peak?: number | null;
	/** When r0_peak was last raised. */
	r0_peak_at?: string | null;
	sentiment_band: SentimentBand | null;
	/** 1 when the story bridges two sources in the last hour. */
	bridge: boolean;
	lore_score?: number;
	lore_type?: string | null;
	coin_hook?: string | null;
	/** First time this narrative was indexed. */
	created_at: string;
	/** Last rematch / score sync. */
	updated_at: string;
};

export type NarrativeCard = Narrative & {
	launches: Array<Launch & { pinned?: boolean }>;
	sources: SignalSource[];
	/** Per-source live vs sample (demo-*) provenance for Feed badges/filters. */
	source_meta: Array<{ source: BadgeSource; live: boolean }>;
	cover: NarrativeCover;
	/** Latest impression bucket versus the one before it on the narrative chart. */
	trend: NarrativeTrend;
	/** Current R₀ versus the last notice snapshot. */
	r0_trend?: NarrativeTrend;
};

export type CoinRow = Launch & {
	narratives: Array<{
		id: string;
		title: string;
		score: number;
		stage?: NarrativeStage;
		sentiment_band?: SentimentBand | null;
		archived?: boolean;
		updated_at?: string;
		pinned?: boolean;
	}>;
};

export type FeedItem = Signal & {
	launches: Launch[];
	narrative_title: string | null;
};

export type LifecycleSettings = {
	id: number;
	ath_multiple: number;
	dust_drawdown_pct: number;
	dust_idle_hours: number;
	dust_max_mcap_usd: number;
	tick_interval_minutes: number;
	updated_at: string;
};

export type MatchExampleLabel = "good" | "bad";

export type MatchExample = {
	id: string;
	label: MatchExampleLabel;
	lore_text: string;
	coin_symbol: string;
	coin_name: string;
	coin_address: string | null;
	/** Operator-approved one-liner of how the matcher should understand the link. */
	understanding: string | null;
	note: string | null;
	created_at: string;
};

/** Additional Learning row. Core rules stay in code / Gemini systemInstruction. */
export type MatchRuleKind = "positive" | "negative" | "boost";

export type MatchRule = {
	id: string;
	kind: MatchRuleKind;
	phrase: string;
	coin_symbol: string;
	coin_name: string;
	coin_address: string | null;
	rationale: string;
	active: boolean;
	phrase_hash: string | null;
	created_at: string;
	updated_at: string;
	created_by: string | null;
};

export type MatchBrain = {
	prompt: string;
	min_score: number;
	use_gemini: boolean;
	examples: MatchExample[];
	rules: MatchRule[];
	updated_at: string;
};

export type RawSignal = {
	source: SignalSource;
	source_id: string;
	body: string;
	url?: string | null;
	entities?: string[];
	engagement?: number;
	/** X public_metrics.impression_count when the API returns it. */
	impression_count?: number | null;
	occurred_at: string;
};

export type RawLaunch = {
	venue: Venue;
	chain: string;
	address: string;
	name: string;
	symbol: string;
	uri?: string | null;
	launched_at: string;
	lifecycle_stage?: LifecycleStage;
	/** Spot price from the pair we indexed, when the feed includes one. */
	price_usd?: number | null;
	mcap_usd?: number | null;
};
