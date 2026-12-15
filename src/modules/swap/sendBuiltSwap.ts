/**
 * Phantom-friendly Jupiter submit path:
 * 1) wallet signTransaction only (server already Alchemy-simulated + sized CU)
 * 2) broadcast via app Alchemy RPC (browser → api.mainnet-beta is 403)
 */

import type { Connection, TransactionSignature } from "@solana/web3.js";
import { Transaction, VersionedTransaction } from "@solana/web3.js";

type SignTx = <T extends Transaction | VersionedTransaction>(
	transaction: T,
) => Promise<T>;

type SendTx = (
	transaction: Transaction | VersionedTransaction,
	connection: Connection,
	options?: {
		skipPreflight?: boolean;
		preflightCommitment?: "processed" | "confirmed" | "finalized";
	},
) => Promise<TransactionSignature>;

function decodeSwapTx(
	swapTransaction: string,
): VersionedTransaction | Transaction {
	const raw = Uint8Array.from(atob(swapTransaction), (c) =>
		c.charCodeAt(0),
	);
	try {
		return VersionedTransaction.deserialize(raw);
	} catch {
		return Transaction.from(raw);
	}
}

function bytesToBase64(bytes: Uint8Array): string {
	let s = "";
	for (let i = 0; i < bytes.length; i++) {
		s += String.fromCharCode(bytes[i]!);
	}
	return btoa(s);
}

export async function signAndSendBuiltSwap(opts: {
	swapTransaction: string;
	connection: Connection;
	signTransaction: SignTx | undefined;
	/** Fallback when the wallet has no signTransaction (rare). */
	sendTransaction: SendTx;
	/** Preferred: server broadcast through Alchemy (avoids browser RPC 403). */
	broadcastSignedTxBase64?: (
		signedTxBase64: string,
	) => Promise<TransactionSignature>;
}): Promise<TransactionSignature> {
	const tx = decodeSwapTx(opts.swapTransaction);

	if (!opts.signTransaction) {
		return opts.sendTransaction(tx, opts.connection, {
			skipPreflight: false,
			preflightCommitment: "confirmed",
		});
	}

	const signed = await opts.signTransaction(tx);
	const raw = signed.serialize();
	const signedTxBase64 = bytesToBase64(
		raw instanceof Uint8Array ? raw : new Uint8Array(raw),
	);

	if (opts.broadcastSignedTxBase64) {
		return opts.broadcastSignedTxBase64(signedTxBase64);
	}

	try {
		return await opts.connection.sendRawTransaction(raw, {
			skipPreflight: false,
			preflightCommitment: "confirmed",
			maxRetries: 3,
		});
	} catch (error) {
		throw new Error(
			error instanceof Error
				? `Broadcast failed: ${error.message}`
				: "Broadcast failed",
		);
	}
}
