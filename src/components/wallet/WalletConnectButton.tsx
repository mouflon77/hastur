import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Wallet } from "lucide-react";
import { cn } from "#/lib/cn";

function shortPk(pk: string) {
	if (pk.length < 10) return pk;
	return `${pk.slice(0, 4)}…${pk.slice(-4)}`;
}

export function WalletConnectButton({
	className,
	compact,
}: {
	className?: string;
	compact?: boolean;
}) {
	const { publicKey, connected, connecting } = useWallet();
	const { setVisible } = useWalletModal();

	return (
		<button
			type="button"
			className={cn(
				compact ? "btn-glass px-2.5 py-1.5 text-[11px]" : "btn-glass text-xs",
				className,
			)}
			disabled={connecting}
			onClick={() => setVisible(true)}
		>
			<Wallet className="h-3.5 w-3.5" />
			{connecting
				? "Connecting…"
				: connected && publicKey
					? shortPk(publicKey.toBase58())
					: "Connect wallet"}
		</button>
	);
}

export function CreateWalletLink({ className }: { className?: string }) {
	return (
		<a
			href="https://solflare.com/download"
			target="_blank"
			rel="noreferrer"
			className={cn(
				"text-[11px] font-semibold text-brand underline-offset-2 hover:underline",
				className,
			)}
		>
			Create a wallet
		</a>
	);
}
