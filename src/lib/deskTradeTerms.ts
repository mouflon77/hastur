import {
	DESK_TRADE_TERMS_STORAGE_KEY,
	DESK_TRADE_TERMS_VERSION,
} from "#/lib/buyDisclaimer";

const CHANGE_EVENT = "hastur:desk-trade-terms-changed";

export function readDeskTradeTermsAccepted(): boolean {
	if (typeof window === "undefined") return false;
	try {
		return window.localStorage.getItem(DESK_TRADE_TERMS_STORAGE_KEY) === "1";
	} catch {
		return false;
	}
}

export function writeDeskTradeTermsAccepted(accepted: boolean): void {
	if (typeof window === "undefined") return;
	try {
		if (accepted) {
			window.localStorage.setItem(DESK_TRADE_TERMS_STORAGE_KEY, "1");
		} else {
			window.localStorage.removeItem(DESK_TRADE_TERMS_STORAGE_KEY);
		}
		window.dispatchEvent(
			new CustomEvent(CHANGE_EVENT, { detail: { accepted, version: DESK_TRADE_TERMS_VERSION } }),
		);
	} catch {
		/* private mode */
	}
}

export function subscribeDeskTradeTerms(
	listener: (accepted: boolean) => void,
): () => void {
	if (typeof window === "undefined") return () => undefined;
	const onStorage = (e: StorageEvent) => {
		if (e.key === DESK_TRADE_TERMS_STORAGE_KEY || e.key === null) {
			listener(readDeskTradeTermsAccepted());
		}
	};
	const onCustom = (e: Event) => {
		const detail = (e as CustomEvent<{ accepted?: boolean }>).detail;
		listener(
			typeof detail?.accepted === "boolean"
				? detail.accepted
				: readDeskTradeTermsAccepted(),
		);
	};
	window.addEventListener("storage", onStorage);
	window.addEventListener(CHANGE_EVENT, onCustom);
	return () => {
		window.removeEventListener("storage", onStorage);
		window.removeEventListener(CHANGE_EVENT, onCustom);
	};
}
