import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { z } from "zod";
import { LegalPage } from "#/components/shell/LegalPage";
import { needsProfileHandle } from "#/lib/profileName";
import { needsTerms } from "#/lib/terms";
import { acceptTermsFn, getAdminSessionFn } from "#/server/auth";

const termsSearchSchema = z.object({
	next: z
		.string()
		.regex(/^\/s\/[a-z0-9]{8}$/)
		.optional()
		.catch(undefined),
});

export const Route = createFileRoute("/terms")({
	validateSearch: termsSearchSchema,
	loader: async () => {
		const session = await getAdminSessionFn();
		return { mustAccept: needsTerms(session) };
	},
	head: () => ({
		meta: [
			{ title: "Terms · hastur" },
			{
				name: "description",
				content: "Terms of use for hastur.",
			},
		],
	}),
	component: TermsRoute,
});

function TermsRoute() {
	const { mustAccept } = Route.useLoaderData();
	const { next: nextPath } = Route.useSearch();
	const accept = useServerFn(acceptTermsFn);
	const navigate = useNavigate();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	return (
		<LegalPage title="Terms">
			<p>Last updated: 11 October 2026.</p>
			<p>
				By using hastur you agree to these terms. If you do not agree, do not
				use the product. If these terms change, you need to accept the new
				version before you can keep using your account.
			</p>

			<h2>The product</h2>
			<p>
				hastur is an early, invite-only beta. Features can change, break, or go
				away without notice. Information on Pulse is for attention and research
				context. It is not financial advice and not a recommendation to buy or
				sell anything.
			</p>

			<h2>Beta access</h2>
			<p>
				Access is limited and can be withdrawn. If you are not using the
				platform during the beta, your access may be revoked.
			</p>

			<h2>Accounts</h2>
			<p>
				You need an invite or an approved early access request to create an
				account. Keep your login details to yourself. Do not share your account.
				We may suspend or remove access if the product is abused or these terms
				are broken.
			</p>

			<h2>Handles</h2>
			<p>
				Your handle is the public name on your account. Do not choose a name
				that is hateful, sexual, abusive, or that pretends to be someone else.
				We may refuse a handle, revoke it, and ban the account.
			</p>

			<h2>Misuse</h2>
			<p>
				Do not misuse hastur. That includes attacking or disrupting the service,
				scraping it, reverse engineering it in a way that harms other people or
				the platform, impersonating someone, or using the product to mislead
				people or to break the law. Misuse can result in a ban.
			</p>

			<h2>Content</h2>
			<p>
				Lore, news, and coin data may come from third parties. We do not
				guarantee accuracy, completeness, or that a matched coin is related to a
				story in the way you expect.
			</p>

			<h2>Privacy</h2>
			<p>
				How we handle data is described in our{" "}
				<Link to="/privacy">Privacy</Link> policy and{" "}
				<Link to="/cookies">Cookie policy</Link>.
			</p>

			<h2>Liability</h2>
			<p>
				The service is provided as is. To the fullest extent allowed by law, we
				are not liable for losses from trading decisions, downtime, or reliance
				on Pulse content.
			</p>

			<h2>Contact</h2>
			<p>
				Operated with{" "}
				<a href="https://frontiertechhub.com" target="_blank" rel="noreferrer">
					Frontier Tech Hub
				</a>
				.
			</p>

			{mustAccept ? (
				<form
					className="mt-8"
					onSubmit={(event) => {
						event.preventDefault();
						setError(null);
						setPending(true);
						accept()
							.then(async (session) => {
								if (needsProfileHandle(session)) {
									await navigate({ to: "/login" });
									return;
								}
								if (!session.onboarded) {
									await navigate({ to: "/onboarding" });
									return;
								}
								if (nextPath) {
									await navigate({ href: nextPath });
									return;
								}
								await navigate({ to: "/pulse" });
							})
							.catch((reason: unknown) => {
								setError(
									reason instanceof Error
										? reason.message
										: "Could not save your acceptance.",
								);
							})
							.finally(() => setPending(false));
					}}
				>
					<button
						type="submit"
						className="btn-amber text-xs tracking-wide"
						disabled={pending}
					>
						{pending ? "Saving…" : "I agree"}
					</button>
					{error ? <p className="mt-2 text-xs text-rose-200">{error}</p> : null}
				</form>
			) : null}
		</LegalPage>
	);
}
