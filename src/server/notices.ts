import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { InboxNotice, NoticePrefs } from "#/lib/notices";

const watchSchema = z.object({
	ids: z.array(z.string()).max(40),
});

const readSchema = z.object({
	id: z.string().min(8).max(80),
});

const prefsSchema = z.object({
	near: z.boolean(),
	forming: z.boolean(),
	outbreak: z.boolean(),
	reach: z.boolean(),
	messages: z.boolean(),
	mail: z.boolean(),
});

const subscriptionSchema = z.object({
	endpoint: z.string().url().max(2000),
	p256dh: z.string().min(8).max(400),
	auth: z.string().min(8).max(200),
});

const broadcastSchema = z.object({
	title: z.string().trim().min(1).max(80),
	body: z.string().trim().min(1).max(280),
	email: z.boolean().optional().default(false),
});

export const listNoticesFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { inboxForEmail } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		return inboxForEmail(session.email);
	},
);

export const markNoticeReadFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => readSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { markNoticeRead } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		await markNoticeRead(session.email, data.id);
		return { ok: true };
	});

export const markAllNoticesReadFn = createServerFn({ method: "POST" }).handler(
	async () => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { markAllNoticesRead } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		await markAllNoticesRead(session.email);
		return { ok: true };
	},
);

export const saveNoticePrefsFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => prefsSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { saveNoticePrefs } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		await saveNoticePrefs(session.email, data);
		return data satisfies NoticePrefs;
	});

export const savePushSubscriptionFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => subscriptionSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { savePushSubscription } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		await savePushSubscription(session.email, data);
		return { ok: true };
	});

export const deletePushSubscriptionFn = createServerFn({ method: "POST" })
	.validator((data: unknown) =>
		z.object({ endpoint: z.string().url().max(2000) }).parse(data),
	)
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { deletePushSubscription } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		await deletePushSubscription(session.email, data.endpoint);
		return { ok: true };
	});

export const syncWatchesFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => watchSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const { syncWatches } = await import("#/server/notices.server");
		const session = await requireSignedInSession();
		await syncWatches(session.email, data.ids);
		return { ok: true };
	});

export const sendBroadcastFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => broadcastSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		const { broadcastNotice } = await import("#/server/notices.server");
		const session = await requireAdminSession();
		const sent = await broadcastNotice(
			session.email,
			data.title,
			data.body,
			data.email,
		);
		return sent;
	});

export type { InboxNotice };
