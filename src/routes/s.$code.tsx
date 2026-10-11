import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { NarrativeDetail } from "#/components/pulse/NarrativeDetail";
import { AppShell } from "#/components/shell/AppShell";
import { needsProfileHandle } from "#/lib/profileName";
import { redirectUnlessTerms } from "#/lib/terms";
import { getAdminSessionFn } from "#/server/auth";
import { getSharedNarrativeFn } from "#/server/pulse";

export const Route = createFileRoute("/s/$code")({
	ssr: false,
	loader: async ({ params }) => {
		const session = await getAdminSessionFn();
		const next = `/s/${params.code}`;
		if (!session || needsProfileHandle(session)) {
			throw redirect({ to: "/login", search: { next } });
		}
		redirectUnlessTerms(session, next);
		if (!session.onboarded) throw redirect({ to: "/onboarding" });
		const narrative = await getSharedNarrativeFn({
			data: { code: params.code },
		});
		if (!narrative) throw redirect({ to: "/pulse" });
		return { narrative };
	},
	head: () => ({
		meta: [
			{ title: "Story · hastur" },
			{ name: "description", content: "A shared hastur narrative." },
		],
	}),
	component: SharedStoryPage,
});

function SharedStoryPage() {
	const { narrative } = Route.useLoaderData();
	const navigate = useNavigate();
	return (
		<AppShell>
			<main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 md:px-6">
				<NarrativeDetail
					narrative={narrative}
					onClose={() => {
						void navigate({ to: "/pulse" });
					}}
				/>
			</main>
		</AppShell>
	);
}
