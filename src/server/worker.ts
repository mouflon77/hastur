/**
 * Cloudflare Worker entry — HTTP (TanStack Start) + Cron.
 *
 * Free tier allows 3 cron expressions. Each one is a separate invocation
 * with its own CPU budget:
 *   * /5  posts (news every time, one RSS feed; YouTube every other run; X once an hour; Grok off)
 *   * /2  coins
 *   every 10m scores, and the coin run scores again on the 10-minute marks
 */
import handler from "@tanstack/react-start/server-entry";
import { setDbOverride } from "#/data/db";
import { runAgent } from "#/modules/agents";
import { type AgentId, GROK_ENABLED } from "#/modules/agents/types";
import { deliverScoreNotices } from "#/server/notices.server";

type WorkerEnv = Env & {
	DB?: D1Database;
};

type ScheduledController = { cron: string; scheduledTime?: number };

const ENV_KEYS = [
	"APP_NAME",
	"ALCHEMY_API_KEY",
	"GEMINI_API_KEY",
	"GEMINI_MODEL",
	"X_BEARER_TOKEN",
	"YOUTUBE_API_KEY",
	"XAI_API_KEY",
	"XAI_MODEL",
	"RAPIDAPI_KEY",
	"RAPIDAPI_TIKTOK_HOSTS",
	"RAPIDAPI_TIKTOK_HOST",
	"RAPIDAPI_TIKTOK_SKIP",
	"SUPER_ADMIN_EMAIL",
	"ADMIN_PASSWORD",
	"ADMIN_SESSION_SECRET",
	"RESEND_API_KEY",
	"RESEND_FROM",
	"VAPID_PUBLIC_KEY",
	"VAPID_PRIVATE_KEY",
	"VAPID_SUBJECT",
] as const;

const POSTS_CRON = "*/5 * * * *";
const COINS_CRON = "*/2 * * * *";
const SCORES_CRON = "*/10 * * * *";

/**
 * Posts trigger, every 5 minutes.
 * News always runs and reads one RSS feed, so the feed queue advances each time.
 * YouTube joins every other run. X joins once an hour. Neither replaces news.
 */
export function agentsForPosts(nowMs = Date.now()): AgentId[] {
	const epoch5 = Math.floor(nowMs / (5 * 60_000));
	const agents: AgentId[] = ["news"];
	if (GROK_ENABLED && epoch5 % 36 === 0) agents.push("grok");
	if (epoch5 % 12 === 0) agents.push("x");
	else if (epoch5 % 2 === 1) agents.push("youtube");
	return agents;
}

export function agentsForCron(cron: string, nowMs = Date.now()): AgentId[] {
	if (cron === COINS_CRON) {
		// The dedicated score trigger stopped firing. Score on the coin run
		// every 10 minutes so Early → Forming → Outbreak still gets recorded.
		const minute = new Date(nowMs).getUTCMinutes();
		if (minute % 10 === 0) return ["chain", "score"];
		return ["chain"];
	}
	if (cron === POSTS_CRON) return agentsForPosts(nowMs);
	if (
		cron === SCORES_CRON ||
		cron.startsWith("*/10") ||
		cron.startsWith("1-59/10") ||
		cron.startsWith("1,11,21")
	) {
		return ["score"];
	}
	return agentsForPosts(nowMs);
}

function applyWorkerEnv(env: WorkerEnv) {
	if (env.DB) setDbOverride(env.DB);

	try {
		for (const key of ENV_KEYS) {
			const v = (env as unknown as Record<string, unknown>)[key];
			if (typeof v === "string" && v.length > 0) {
				process.env[key] = v;
			}
		}
	} catch {
		/* process may be unavailable */
	}
}

export default {
	fetch(
		request: Request,
		env: WorkerEnv,
		_ctx: ExecutionContext,
	): Response | Promise<Response> {
		applyWorkerEnv(env);
		return handler.fetch(request);
	},

	async scheduled(
		controller: ScheduledController,
		env: WorkerEnv,
		ctx: { waitUntil: (p: Promise<unknown>) => void },
	) {
		applyWorkerEnv(env);

		const when =
			typeof controller.scheduledTime === "number"
				? controller.scheduledTime
				: Date.now();
		const agents = agentsForCron(controller.cron, when);

		const job = (async () => {
			for (const agent of agents) {
				try {
					const r = await runAgent(agent, "cron");
					console.log(
						`[cron:${agent}]`,
						`ok=${r.ok} fetched=${r.fetched} saved=${r.saved} narratives=${r.narratives}`,
						r.error ?? "",
					);
				} catch (e) {
					console.error("[cron] failed", agent, e);
					throw e;
				}
			}
			if (agents.includes("score")) {
				try {
					const sent = await deliverScoreNotices();
					if (sent) console.log("[cron:notices] stories", sent);
				} catch (e) {
					console.error("[cron:notices] stories failed", e);
				}
			}
		})();

		ctx.waitUntil(job);
		await job;
	},
};
