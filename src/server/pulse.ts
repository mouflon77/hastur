import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
	getLeaderboard,
	invalidateLeaderboardSnapshots,
} from "#/data/queries/leaderboard";
import { getOutbreakDesk } from "#/data/queries/outbreakDesk";
import {
	addLaunchByCa,
	attachNarrativeLaunch,
	attachNarrativeLaunchByQuery,
	deleteLaunch,
	detachNarrativeLaunch,
	searchNarrativeCoins,
} from "#/data/queries/narrativeCoins";
import {
	getCoinsBoard,
	getNarrativeByShareCode,
	getNarrativeCard,
	getNarrativesByIds,
	getPulsePage,
	searchPulse,
} from "#/data/queries/pulse";

export const getPulseFn = createServerFn({ method: "GET" })
	.validator((data: unknown) => {
		if (data == null || data === undefined) {
			return {
				page: 1,
				pageSize: 50,
				source: "all" as const,
				view: "latest" as const,
			};
		}
		return z
			.object({
				page: z.number().int().min(1).optional(),
				pageSize: z.number().int().min(1).max(100).optional(),
				source: z.enum(["all", "news", "reddit", "x", "youtube"]).optional(),
				view: z.enum(["latest", "updated", "highest", "archived"]).optional(),
			})
			.parse(data);
	})
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return getPulsePage({
			page: data.page ?? 1,
			pageSize: data.pageSize ?? 50,
			source: data.source ?? "all",
			view: data.view ?? "latest",
		});
	});

export const getLeaderboardFn = createServerFn({ method: "GET" })
	.validator((data: unknown) => {
		if (data == null || data === undefined) {
			return {
				metric: "ath" as const,
				window: "1d" as const,
			};
		}
		return z
			.object({
				metric: z.enum(["ath", "r0"]).optional(),
				window: z.enum(["6h", "12h", "1d", "1w", "1m"]).optional(),
				forceRefresh: z.boolean().optional(),
			})
			.parse(data);
	})
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return getLeaderboard({
			metric: data.metric ?? "ath",
			window: data.window ?? "1d",
			forceRefresh: data.forceRefresh,
		});
	});

/** Outbreak Market Desk — CoinGecko-backed market structure for Outbreaks. */
export const getOutbreakDeskFn = createServerFn({ method: "GET" })
	.validator((data: unknown) => {
		if (data == null || data === undefined) {
			return { forceRefresh: false as const };
		}
		return z
			.object({
				forceRefresh: z.boolean().optional(),
			})
			.parse(data);
	})
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return getOutbreakDesk({ forceRefresh: data.forceRefresh });
	});

/** Hearted stories, in cookie order. Public — the ids are the visitor's. */
export const getWatchedFn = createServerFn({ method: "GET" })
	.validator((data: unknown) =>
		z
			.object({
				ids: z.array(z.string().min(8).max(40)).max(40),
			})
			.parse(data),
	)
	.handler(async ({ data }) => getNarrativesByIds(data.ids));

/** Coins board — signed-in admins and members. Matching stays admin-only. */
export const getCoinsFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return getCoinsBoard();
	},
);

/** Search narratives and coins across all historical and active D1 rows. */
export const searchPulseFn = createServerFn({ method: "GET" })
	.validator((data: unknown) =>
		z
			.object({
				query: z.string().trim().max(120),
			})
			.parse(data),
	)
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return searchPulse(data.query);
	});

/** Load a single narrative card by ID (including archived stories). */
export const getNarrativeCardFn = createServerFn({ method: "GET" })
	.validator((data: unknown) =>
		z
			.object({
				narrativeId: z.string().trim().min(1).max(60),
			})
			.parse(data),
	)
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return getNarrativeCard(data.narrativeId);
	});

export const searchNarrativeCoinsFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z.object({ narrativeId: z.string().min(1) }).parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		await requireAdminSession();
		return searchNarrativeCoins(data.narrativeId);
	});

export const attachNarrativeLaunchFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z
			.object({
				narrativeId: z.string().min(1),
				launchId: z.string().min(1),
			})
			.parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		const session = await requireAdminSession();
		const narrative = await attachNarrativeLaunch(
			data.narrativeId,
			data.launchId,
		);
		const { recordManualMatchLearn } = await import(
			"#/modules/index/manualMatch"
		);
		await recordManualMatchLearn({
			narrative,
			launchId: data.launchId,
			triggeredBy: session.email,
		});
		await invalidateLeaderboardSnapshots();
		return narrative;
	});

export const detachNarrativeLaunchFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z
			.object({
				narrativeId: z.string().min(1),
				launchId: z.string().min(1),
				trainWrong: z.boolean().optional(),
			})
			.parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		const session = await requireAdminSession();
		const next = await detachNarrativeLaunch(data.narrativeId, data.launchId, {
			trainWrong: data.trainWrong,
			createdBy: session.email,
		});
		await invalidateLeaderboardSnapshots();
		return next;
	});

export const attachNarrativeLaunchByQueryFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z
			.object({
				narrativeId: z.string().min(1),
				query: z.string().min(1).max(120),
				launchId: z.string().min(1).optional(),
			})
			.parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		const session = await requireAdminSession();
		const result = await attachNarrativeLaunchByQuery(
			data.narrativeId,
			data.query,
			data.launchId,
		);
		if (result.status === "pinned") {
			const launchId =
				data.launchId ??
				result.narrative.launches.find((l) => l.pinned)?.id ??
				result.narrative.launches[0]?.id;
			if (launchId) {
				const { recordManualMatchLearn } = await import(
					"#/modules/index/manualMatch"
				);
				await recordManualMatchLearn({
					narrative: result.narrative,
					launchId,
					triggeredBy: session.email,
				});
			}
		}
		return result;
	});

export const getSharedNarrativeFn = createServerFn({ method: "GET" })
	.validator((data: unknown) =>
		z.object({ code: z.string().trim().min(8).max(8) }).parse(data),
	)
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		return getNarrativeByShareCode(data.code);
	});

export const deleteLaunchFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z.object({ launchId: z.string().min(1) }).parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		await requireAdminSession();
		const ok = await deleteLaunch(data.launchId);
		if (!ok) throw new Error("Launch not found");
		return { ok: true };
	});

export const addLaunchByCaFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z.object({ query: z.string().min(8).max(80) }).parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		await requireAdminSession();
		return addLaunchByCa(data.query);
	});
