import {
	createFileRoute,
	Link,
	redirect,
	useNavigate,
} from "@tanstack/react-router";
import { z } from "zod";
import { ProfileAuth } from "#/components/auth/ProfileAuth";
import { AppShell } from "#/components/shell/AppShell";
import { needsProfileHandle } from "#/lib/profileName";
import { redirectUnlessTerms } from "#/lib/terms";
import { getAdminSessionFn } from "#/server/auth";

const loginSearchSchema = z.object({
	email: z.string().email().optional().catch(undefined),
	code: z.string().trim().min(6).max(12).optional().catch(undefined),
	invite: z.string().trim().min(1).max(40).optional().catch(undefined),
	next: z
		.string()
		.regex(/^\/s\/[a-z0-9]{8}$/)
		.optional()
		.catch(undefined),
});

export const Route = createFileRoute("/login")({
	validateSearch: loginSearchSchema,
	loader: async ({ location }) => {
		const session = await getAdminSessionFn();
		if (needsProfileHandle(session)) return { session };
		redirectUnlessTerms(session);
		if (session && !session.onboarded) throw redirect({ to: "/onboarding" });
		if (session) {
			const raw = location.search;
			const next =
				raw &&
				typeof raw === "object" &&
				"next" in raw &&
				typeof raw.next === "string" &&
				/^\/s\/[a-z0-9]{8}$/.test(raw.next)
					? raw.next
					: undefined;
			if (next) throw redirect({ href: next });
			throw redirect({ to: "/pulse" });
		}
		return { session };
	},
	head: () => ({
		meta: [
			{ title: "Sign up · hastur" },
			{
				name: "description",
				content:
					"Sign up or log in to hastur, then choose a unique profile name.",
			},
		],
	}),
	component: LoginPage,
});

function LoginPage() {
	const { session } = Route.useLoaderData();
	const { email, code, invite, next: nextPath } = Route.useSearch();
	const navigate = useNavigate();

	return (
		<AppShell>
			<main className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
				<ProfileAuth
					session={session}
					linkEmail={email}
					linkCode={code}
					linkInvite={invite}
					onDone={(next) => {
						if (needsProfileHandle(next)) return;
						if (next.role === "member" && next.termsCurrent !== true) {
							void navigate({
								to: "/terms",
								search: nextPath ? { next: nextPath } : {},
							});
							return;
						}
						if (!next.onboarded) {
							void navigate({ to: "/onboarding" });
							return;
						}
						if (nextPath) {
							void navigate({ href: nextPath });
							return;
						}
						void navigate({ to: "/pulse" });
					}}
				/>
				<p className="mx-auto mt-8 max-w-md text-center text-xs text-muted-foreground">
					Need an invite?{" "}
					<Link
						to="/"
						className="text-brand underline-offset-2 hover:underline"
					>
						Request early access
					</Link>
				</p>
			</main>
		</AppShell>
	);
}
