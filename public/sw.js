self.addEventListener("install", () => {
	self.skipWaiting();
});

self.addEventListener("activate", (event) => {
	event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
	let payload = { title: "hastur", body: "", href: "/pulse" };
	try {
		if (event.data) payload = { ...payload, ...event.data.json() };
	} catch {
		/* keep the fallback copy */
	}
	const title = payload.title || "hastur";
	const body = payload.body || "";
	const href = payload.href || "/pulse";
	event.waitUntil(
		(async () => {
			const windows = await self.clients.matchAll({
				type: "window",
				includeUncontrolled: true,
			});
			await self.registration.showNotification(title, {
				body,
				tag: href,
				data: { url: href },
			});
			for (const windowClient of windows) {
				windowClient.postMessage({
					type: "hastur-notice",
					title,
					body,
					href,
					shown: true,
				});
			}
		})(),
	);
});

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const url = new URL(
		event.notification.data?.url || "/pulse",
		self.location.origin,
	).href;
	event.waitUntil(
		self.clients
			.matchAll({ type: "window", includeUncontrolled: true })
			.then((windows) => {
				for (const windowClient of windows) {
					if ("focus" in windowClient) {
						if (windowClient.url === url) return windowClient.focus();
					}
				}
				if (windows[0] && "navigate" in windows[0]) {
					return windows[0].focus().then(() => windows[0].navigate(url));
				}
				return self.clients.openWindow(url);
			}),
	);
});
