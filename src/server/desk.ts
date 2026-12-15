import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** CoinGecko top-30 Desk targets for the admin traction picker. */
export const listDeskTop30Fn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { requireAdminSession } = await import("#/server/auth.server");
		await requireAdminSession();
		const { listDeskMemeSearchTargets } = await import(
			"#/modules/index/deskMemeSearch"
		);
		const { getOutbreakDesk } = await import("#/data/queries/outbreakDesk");

		// Prefer live Desk snapshot ranks when present.
		try {
			const desk = await getOutbreakDesk();
			if (desk.memes?.length) {
				return desk.memes.map((m) => ({
					symbol: m.symbol.replace(/^\$/, "").toUpperCase(),
					name: m.name,
					rank: m.rank,
				}));
			}
		} catch {
			/* fall through */
		}

		const targets = await listDeskMemeSearchTargets();
		return targets.map((t, i) => ({
			symbol: t.symbol,
			name: t.name,
			rank: i + 1,
		}));
	},
);

/** Admin: cashtag-only traction fill for one top-30 token. */
export const runDeskTickerTractionFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z
			.object({
				symbol: z.string().min(1).max(32),
				includeX: z.boolean().optional(),
			})
			.parse(data),
	)
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		const session = await requireAdminSession();
		const { runDeskTickerTraction } = await import(
			"#/modules/index/deskMemeSearch"
		);
		const { withAgentRun } = await import("#/modules/agents/run");

		const result = await runDeskTickerTraction(data.symbol, {
			includeX: data.includeX !== false,
			forceX: true,
		});

		// Log as an X/manual-ish activity when X was included so cooldown tracking sees it.
		if (data.includeX !== false && result.x > 0) {
			await withAgentRun(
				"x",
				"manual",
				async () => ({
					ok: true,
					fetched: result.x,
					saved: result.saved,
					narratives: result.narratives,
					detail: {
						desk_ticker: result.symbol,
						desk_traction: true,
						news: result.news,
						reddit: result.reddit,
						youtube: result.youtube,
						x: result.x,
					},
				}),
				{ triggeredBy: session.email },
			).catch(() => null);
		}

		return result;
	});
