import {
	useEffect,
	useMemo,
	useState,
	type ReactNode,
} from "react";
import {
	ConnectionProvider,
	WalletProvider,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import {
	WalletAdapterNetwork,
	type Adapter,
} from "@solana/wallet-adapter-base";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { useServerFn } from "@tanstack/react-start";
import { getWalletConnectConfigFn } from "#/server/swap";

import "@solana/wallet-adapter-react-ui/styles.css";

const FALLBACK_RPC = "https://api.mainnet-beta.solana.com";

/**
 * Client-only Solana wallet stack (Phantom / Solflare / WalletConnect).
 */
export function SolanaWalletProvider({ children }: { children: ReactNode }) {
	const loadConfig = useServerFn(getWalletConnectConfigFn);
	const [wallets, setWallets] = useState<Adapter[]>([]);
	const [mounted, setMounted] = useState(false);

	useEffect(() => {
		setMounted(true);
		let cancelled = false;
		(async () => {
			const adapters: Adapter[] = [
				new PhantomWalletAdapter(),
				new SolflareWalletAdapter(),
			];
			try {
				const cfg = await loadConfig();
				const projectId =
					cfg.projectId ||
					(import.meta as { env?: Record<string, string> }).env
						?.VITE_WALLETCONNECT_PROJECT_ID ||
					"";
				if (projectId) {
					const mod = await import("@walletconnect/solana-adapter");
					adapters.push(
						new mod.WalletConnectWalletAdapter({
							network: WalletAdapterNetwork.Mainnet,
							options: { projectId },
						}) as unknown as Adapter,
					);
				}
			} catch {
				/* WC optional */
			}
			if (!cancelled) setWallets(adapters);
		})();
		return () => {
			cancelled = true;
		};
	}, [loadConfig]);

	const endpoint = useMemo(() => FALLBACK_RPC, []);

	// Always provide context so useWallet() in TopNav never throws pre-mount.
	return (
		<ConnectionProvider endpoint={endpoint}>
			<WalletProvider wallets={mounted ? wallets : []} autoConnect={mounted}>
				<WalletModalProvider>{children}</WalletModalProvider>
			</WalletProvider>
		</ConnectionProvider>
	);
}
