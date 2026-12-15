/**
 * Jupiter Swap API v2 /build with Hastur platform fee (40 bps).
 * Assembles a VersionedTransaction server-side for the wallet to sign.
 */
import {
	AddressLookupTableAccount,
	ComputeBudgetProgram,
	PublicKey,
	TransactionInstruction,
	TransactionMessage,
	VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { getServerEnv } from "#/server/env.server";
import { solanaRpcUrl } from "#/modules/chain/client";

const JUPITER_BUILD = "https://api.jup.ag/swap/v2/build";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
const COMPUTE_UNIT_LIMIT_MAX = 1_400_000;

export type JupiterBuildResult = {
	ok: true;
	inputMint: string;
	outputMint: string;
	inAmount: string;
	outAmount: string;
	otherAmountThreshold: string;
	slippageBps: number;
	platformFeeBps: number;
	feeAccount: string | null;
	/** base64 serialized VersionedTransaction */
	swapTransaction: string;
};

export type JupiterBuildError = {
	ok: false;
	error: string;
	status?: number;
};

type ApiAccountMeta = {
	pubkey: string;
	isWritable: boolean;
	isSigner: boolean;
};

type ApiInstruction = {
	programId: string;
	accounts: ApiAccountMeta[];
	data: string;
};

type BuildResponse = {
	inputMint?: string;
	outputMint?: string;
	inAmount?: string;
	outAmount?: string;
	otherAmountThreshold?: string;
	slippageBps?: number;
	error?: unknown;
	message?: unknown;
	errorMessage?: unknown;
	code?: number | string;
	success?: boolean;
	computeBudgetInstructions?: ApiInstruction[];
	setupInstructions?: ApiInstruction[];
	swapInstruction?: ApiInstruction;
	cleanupInstruction?: ApiInstruction | null;
	otherInstructions?: ApiInstruction[];
	tipInstruction?: ApiInstruction | null;
	addressesByLookupTableAddress?: Record<string, string[]> | null;
	blockhashWithMetadata?: {
		blockhash: number[] | string;
		lastValidBlockHeight: number;
	};
	transactionVersion?: number | string;
};

function lamportsFromSol(sol: number): string {
	const n = Math.round(sol * 1e9);
	if (!Number.isFinite(n) || n <= 0) throw new Error("Invalid SOL amount");
	return String(n);
}

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Fee ATA must match input or output mint — we only hold WSOL + USDC ATAs. */
async function feeAccountForSwap(
	inputMint: string,
	outputMint: string,
): Promise<string | null> {
	const wsolAta = (await getServerEnv("SWAP_FEE_ACCOUNT_WSOL")) ?? null;
	const usdcAta = (await getServerEnv("SWAP_FEE_ACCOUNT_USDC")) ?? null;
	if (inputMint === WSOL_MINT || outputMint === WSOL_MINT) return wsolAta;
	if (inputMint === USDC_MINT || outputMint === USDC_MINT) return usdcAta;
	return null;
}

export async function resolvePlatformFeeBps(): Promise<number> {
	try {
		const { getAppSetting, SWAP_FEE_BPS_KEY } = await import(
			"#/data/queries/appSettings"
		);
		const override = await getAppSetting(SWAP_FEE_BPS_KEY);
		if (override != null && override !== "") {
			const n = Number(override);
			if (Number.isFinite(n) && n >= 0 && n <= 10_000) return Math.floor(n);
		}
	} catch {
		/* D1 unavailable */
	}
	const raw = (await getServerEnv("SWAP_PLATFORM_FEE_BPS")) ?? "40";
	const n = Number(raw);
	return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 40;
}

async function platformFeeBps(): Promise<number> {
	return resolvePlatformFeeBps();
}

/** Strip quotes/BOM/newlines that break `x-api-key` when pasted via wrangler secret. */
async function jupiterApiKey(): Promise<string | null> {
	const raw = await getServerEnv("JUPITER_API_KEY");
	if (!raw) return null;
	const cleaned = raw
		.replace(/^\uFEFF/, "")
		.replace(/[\r\n\t]/g, "")
		.trim()
		.replace(/^["']+|["']+$/g, "");
	return cleaned.length > 0 ? cleaned : null;
}

function toInstruction(ix: ApiInstruction): TransactionInstruction {
	return new TransactionInstruction({
		programId: new PublicKey(ix.programId),
		keys: ix.accounts.map((acc) => ({
			pubkey: new PublicKey(acc.pubkey),
			isSigner: acc.isSigner,
			isWritable: acc.isWritable,
		})),
		data: Buffer.from(ix.data, "base64"),
	});
}

function transformALTs(
	raw: Record<string, string[]> | null | undefined,
): AddressLookupTableAccount[] {
	if (!raw) return [];
	return Object.entries(raw).map(
		([key, addresses]) =>
			new AddressLookupTableAccount({
				key: new PublicKey(key),
				state: {
					deactivationSlot: BigInt("18446744073709551615"),
					lastExtendedSlot: 0,
					lastExtendedSlotStartIndex: 0,
					addresses: addresses.map((a) => new PublicKey(a)),
				},
			}),
	);
}

function recentBlockhashFrom(
	meta: BuildResponse["blockhashWithMetadata"],
): string {
	if (!meta) throw new Error("Jupiter response missing blockhash");
	if (typeof meta.blockhash === "string") return meta.blockhash;
	return bs58.encode(Uint8Array.from(meta.blockhash));
}

function formatJupiterField(value: unknown): string | null {
	if (typeof value === "string" && value.trim()) return value.trim();
	if (value && typeof value === "object") {
		try {
			const s = JSON.stringify(value);
			return s.length > 280 ? `${s.slice(0, 280)}…` : s;
		} catch {
			return null;
		}
	}
	return null;
}

function jupiterErrorMessage(json: BuildResponse, status: number): string {
	const msg =
		formatJupiterField(json.error) ||
		formatJupiterField(json.message) ||
		formatJupiterField(json.errorMessage) ||
		null;
	return msg ? `Jupiter: ${msg}` : `Jupiter build failed (${status})`;
}

function assertPubkey(value: string): string | null {
	try {
		return new PublicKey(value).toBase58();
	} catch {
		return null;
	}
}

function assembleSwapTransaction(
	build: BuildResponse,
	taker: string,
): string {
	if (!build.swapInstruction) {
		throw new Error("Jupiter response missing swapInstruction");
	}

	const payer = new PublicKey(taker);
	const recentBlockhash = recentBlockhashFrom(build.blockhashWithMetadata);
	const alts = transformALTs(build.addressesByLookupTableAddress);

	const instructions: TransactionInstruction[] = [
		...(build.setupInstructions ?? []).map(toInstruction),
		toInstruction(build.swapInstruction),
		...(build.cleanupInstruction
			? [toInstruction(build.cleanupInstruction)]
			: []),
		...(build.otherInstructions ?? []).map(toInstruction),
		...(build.tipInstruction ? [toInstruction(build.tipInstruction)] : []),
	];

	const cuPriceIxs = (build.computeBudgetInstructions ?? []).map(
		toInstruction,
	);

	const finalMessage = new TransactionMessage({
		payerKey: payer,
		recentBlockhash,
		instructions: [
			ComputeBudgetProgram.setComputeUnitLimit({
				units: COMPUTE_UNIT_LIMIT_MAX,
			}),
			...cuPriceIxs,
			...instructions,
		],
	}).compileToV0Message(alts);

	const tx = new VersionedTransaction(finalMessage);
	return Buffer.from(tx.serialize()).toString("base64");
}

export async function buildSwap(opts: {
	inputMint: string;
	outputMint: string;
	/** Atomic units of input mint */
	amount: string;
	taker: string;
	slippageBps?: number;
}): Promise<JupiterBuildResult | JupiterBuildError> {
	const inputMint = opts.inputMint.trim();
	const outputMint = opts.outputMint.trim();
	const taker = opts.taker.trim();
	const amount = opts.amount.trim();
	if (!inputMint || inputMint.length < 32) {
		return { ok: false, error: "Missing or invalid input mint" };
	}
	if (!outputMint || outputMint.length < 32) {
		return { ok: false, error: "Missing or invalid output mint" };
	}
	if (!taker || taker.length < 32) {
		return { ok: false, error: "Connect a wallet first" };
	}
	if (!/^\d+$/.test(amount) || amount === "0") {
		return { ok: false, error: "Invalid amount" };
	}

	const feeBps = await platformFeeBps();
	const feeAccountRaw = await feeAccountForSwap(inputMint, outputMint);
	const apiKey = await jupiterApiKey();
	const slippageBps = opts.slippageBps ?? 100;

	const inputMintPk = assertPubkey(inputMint);
	const outputMintPk = assertPubkey(outputMint);
	const takerPk = assertPubkey(taker);
	if (!inputMintPk) return { ok: false, error: "Invalid input mint address" };
	if (!outputMintPk) {
		return { ok: false, error: "Invalid output mint address" };
	}
	if (!takerPk) return { ok: false, error: "Invalid wallet address" };

	if (feeBps > 0 && !feeAccountRaw) {
		return {
			ok: false,
			error:
				"No fee ATA for this route — configure SWAP_FEE_ACCOUNT_WSOL (SOL legs)",
		};
	}

	const feeAccount = feeAccountRaw ? assertPubkey(feeAccountRaw) : null;
	if (feeBps > 0 && !feeAccount) {
		return { ok: false, error: "Fee account is not a valid Solana address" };
	}

	const pairs: Array<[string, string]> = [
		["inputMint", inputMintPk],
		["outputMint", outputMintPk],
		["amount", amount],
		["taker", takerPk],
		["slippageBps", String(Math.floor(slippageBps))],
	];
	if (feeBps > 0 && feeAccount) {
		pairs.push(["platformFeeBps", String(feeBps)]);
		pairs.push(["feeAccount", feeAccount]);
	}
	const query = pairs
		.map(
			([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
		)
		.join("&");

	async function fetchBuild(withKey: boolean): Promise<{
		res: Response;
		text: string;
	}> {
		const headers: Record<string, string> = {
			Accept: "application/json",
		};
		if (withKey && apiKey) headers["x-api-key"] = apiKey;
		const res = await fetch(`${JUPITER_BUILD}?${query}`, {
			method: "GET",
			headers,
		});
		const text = await res.text();
		return { res, text };
	}

	let res: Response;
	let text: string;
	try {
		const first = await fetchBuild(Boolean(apiKey));
		res = first.res;
		text = first.text;
		if (
			apiKey &&
			!res.ok &&
			res.status === 400 &&
			text.trim().length === 0
		) {
			console.warn(
				"[jupiter/build] keyed request empty 400 — retrying without x-api-key",
			);
			const second = await fetchBuild(false);
			res = second.res;
			text = second.text;
		}
	} catch (e) {
		return {
			ok: false,
			error: e instanceof Error ? e.message : "Jupiter network error",
		};
	}

	let json: BuildResponse = {};
	try {
		json = text ? (JSON.parse(text) as BuildResponse) : {};
	} catch {
		return {
			ok: false,
			error: `Jupiter returned non-JSON (${res.status}): ${text.slice(0, 160)}`,
			status: res.status,
		};
	}

	if (!res.ok) {
		const rawSnippet = text.replace(/\s+/g, " ").trim().slice(0, 400);
		console.error(
			"[jupiter/build]",
			res.status,
			`in=${inputMintPk.slice(0, 8)}`,
			`out=${outputMintPk.slice(0, 8)}`,
			`amount=${amount}`,
			`feeBps=${feeBps}`,
			`hasFee=${Boolean(feeAccount)}`,
			`hasKey=${Boolean(apiKey)}`,
			rawSnippet || "(empty body)",
		);
		const parsed = jupiterErrorMessage(json, res.status);
		return {
			ok: false,
			error: rawSnippet
				? parsed === `Jupiter build failed (${res.status})`
					? `Jupiter build failed (${res.status}): ${rawSnippet}`
					: parsed
				: `Jupiter build failed (${res.status}, empty body)`,
			status: res.status,
		};
	}

	let swapTransaction: string;
	try {
		swapTransaction = assembleSwapTransaction(json, takerPk);
	} catch (e) {
		return {
			ok: false,
			error:
				e instanceof Error
					? e.message
					: "Failed to assemble Jupiter transaction",
		};
	}

	return {
		ok: true,
		inputMint: inputMintPk,
		outputMint: outputMintPk,
		inAmount: String(json.inAmount ?? amount),
		outAmount: String(json.outAmount ?? ""),
		otherAmountThreshold: String(
			json.otherAmountThreshold ?? json.outAmount ?? "",
		),
		slippageBps: Number(json.slippageBps ?? slippageBps),
		platformFeeBps: feeBps,
		feeAccount,
		swapTransaction,
	};
}

export async function buildSolToMintSwap(opts: {
	outputMint: string;
	solAmount: number;
	taker: string;
	slippageBps?: number;
}): Promise<JupiterBuildResult | JupiterBuildError> {
	let amount: string;
	try {
		amount = lamportsFromSol(opts.solAmount);
	} catch (e) {
		return {
			ok: false,
			error: e instanceof Error ? e.message : "Invalid amount",
		};
	}
	return buildSwap({
		inputMint: WSOL_MINT,
		outputMint: opts.outputMint,
		amount,
		taker: opts.taker,
		slippageBps: opts.slippageBps,
	});
}

export async function buildMintToSolSwap(opts: {
	inputMint: string;
	/** Atomic token amount */
	amount: string;
	taker: string;
	slippageBps?: number;
}): Promise<JupiterBuildResult | JupiterBuildError> {
	return buildSwap({
		inputMint: opts.inputMint,
		outputMint: WSOL_MINT,
		amount: opts.amount,
		taker: opts.taker,
		slippageBps: opts.slippageBps,
	});
}

export { WSOL_MINT };

export async function getSwapRpcUrl(): Promise<string | null> {
	return solanaRpcUrl();
}

