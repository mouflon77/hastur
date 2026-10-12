/**
 * Web Push (RFC 8291 aes128gcm + VAPID ES256) using Web Crypto.
 * Runs inside the Worker. No third-party push service.
 */

export type PushSubscriptionKeys = {
	endpoint: string;
	p256dh: string;
	auth: string;
};

export type PushMessage = {
	title: string;
	body: string;
	href: string | null;
};

const text = new TextEncoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
	let bin = "";
	for (const byte of bytes) bin += String.fromCharCode(byte);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(value: string): Uint8Array {
	const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
	const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + pad;
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
	const size = parts.reduce((sum, part) => sum + part.length, 0);
	const out = new Uint8Array(size);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

function raw(input: Uint8Array): Uint8Array<ArrayBuffer> {
	const copy = new Uint8Array(new ArrayBuffer(input.byteLength));
	copy.set(input);
	return copy;
}

async function hkdf(
	ikm: Uint8Array,
	salt: Uint8Array,
	info: Uint8Array,
	length: number,
): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey("raw", raw(ikm), "HKDF", false, [
		"deriveBits",
	]);
	const bits = await crypto.subtle.deriveBits(
		{ name: "HKDF", hash: "SHA-256", salt: raw(salt), info: raw(info) },
		key,
		length * 8,
	);
	return new Uint8Array(bits);
}

async function encryptPayload(
	subscription: PushSubscriptionKeys,
	message: PushMessage,
): Promise<Uint8Array> {
	const userPublic = base64UrlToBytes(subscription.p256dh);
	const userAuth = base64UrlToBytes(subscription.auth);
	const local = await crypto.subtle.generateKey(
		{ name: "ECDH", namedCurve: "P-256" },
		true,
		["deriveBits"],
	);
	const localPublic = new Uint8Array(
		await crypto.subtle.exportKey("raw", local.publicKey),
	);
	const subscriber = await crypto.subtle.importKey(
		"raw",
		userPublic.buffer.slice(
			userPublic.byteOffset,
			userPublic.byteOffset + userPublic.byteLength,
		) as ArrayBuffer,
		{ name: "ECDH", namedCurve: "P-256" },
		false,
		[],
	);
	const shared = new Uint8Array(
		await crypto.subtle.deriveBits(
			{ name: "ECDH", public: subscriber },
			local.privateKey,
			256,
		),
	);
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const ikm = await hkdf(
		shared,
		userAuth,
		concat([text.encode("WebPush: info\0"), userPublic, localPublic]),
		32,
	);
	const cek = await hkdf(
		ikm,
		salt,
		text.encode("Content-Encoding: aes128gcm\0"),
		16,
	);
	const nonce = await hkdf(
		ikm,
		salt,
		text.encode("Content-Encoding: nonce\0"),
		12,
	);
	const plaintext = text.encode(JSON.stringify(message));
	const padded = concat([plaintext, new Uint8Array([2])]);
	const aes = await crypto.subtle.importKey("raw", raw(cek), "AES-GCM", false, [
		"encrypt",
	]);
	const ciphertext = new Uint8Array(
		await crypto.subtle.encrypt(
			{ name: "AES-GCM", iv: raw(nonce) },
			aes,
			raw(padded),
		),
	);
	const recordSize = new Uint8Array(4);
	new DataView(recordSize.buffer).setUint32(0, 4096);
	return concat([
		salt,
		recordSize,
		new Uint8Array([localPublic.length]),
		localPublic,
		ciphertext,
	]);
}

async function vapidJwt(
	endpoint: string,
	publicKey: string,
	privateKey: string,
): Promise<string> {
	const pub = base64UrlToBytes(publicKey);
	const header = bytesToBase64Url(
		text.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
	);
	const aud = new URL(endpoint).origin;
	const payload = bytesToBase64Url(
		text.encode(
			JSON.stringify({
				aud,
				exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
				sub: process.env.VAPID_SUBJECT || "mailto:info@frontiertechhub.com",
			}),
		),
	);
	const key = await crypto.subtle.importKey(
		"jwk",
		{
			kty: "EC",
			crv: "P-256",
			x: bytesToBase64Url(pub.slice(1, 33)),
			y: bytesToBase64Url(pub.slice(33, 65)),
			d: privateKey,
		},
		{ name: "ECDSA", namedCurve: "P-256" },
		false,
		["sign"],
	);
	const signed = new Uint8Array(
		await crypto.subtle.sign(
			{ name: "ECDSA", hash: "SHA-256" },
			key,
			text.encode(`${header}.${payload}`),
		),
	);
	return `${header}.${payload}.${bytesToBase64Url(signed)}`;
}

export function vapidConfigured(): boolean {
	return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

export function vapidPublicKey(): string | null {
	const key = process.env.VAPID_PUBLIC_KEY;
	return key && key.length > 0 ? key : null;
}

/** 404 and 410 mean the browser dropped the subscription. */
export async function sendWebPush(
	subscription: PushSubscriptionKeys,
	message: PushMessage,
): Promise<"sent" | "gone" | "skipped" | "failed"> {
	const publicKey = process.env.VAPID_PUBLIC_KEY;
	const privateKey = process.env.VAPID_PRIVATE_KEY;
	if (!publicKey || !privateKey) {
		console.error("[push] skipped");
		return "skipped";
	}
	try {
		const jwt = await vapidJwt(subscription.endpoint, publicKey, privateKey);
		const body = await encryptPayload(subscription, message);
		const response = await fetch(subscription.endpoint, {
			method: "POST",
			headers: {
				Authorization: `vapid t=${jwt}, k=${publicKey}`,
				"Content-Encoding": "aes128gcm",
				"Content-Type": "application/octet-stream",
				TTL: "43200",
			},
			body: raw(body),
		});
		if (response.status === 404 || response.status === 410) return "gone";
		if (!response.ok) {
			const detail = (await response.text()).slice(0, 180);
			console.error("[push] rejected", response.status, detail);
			return "failed";
		}
		console.log("[push] sent", response.status);
		return "sent";
	} catch (error) {
		console.error("[push] failed", error);
		return "failed";
	}
}
