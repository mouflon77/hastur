/**
 * Desk trading eligibility + risk copy.
 * Restricted-jurisdiction list aligned with fomo.family/terms (sanctions / export controls).
 * Not legal advice — product-facing restriction text.
 */

/** Bump when trade disclaimer text changes so users must re-accept. */
export const DESK_TRADE_TERMS_VERSION = "2026-12-15";

export const DESK_TRADE_TERMS_STORAGE_KEY = `hastur:desk-trade-terms:${DESK_TRADE_TERMS_VERSION}`;

/** Sanctions / export-control territories (same set as FOMO Terms). */
export const BUY_RESTRICTED_JURISDICTIONS_LIST = [
	"the Crimea, Donetsk, or Luhansk regions of Ukraine",
	"Cuba",
	"the Democratic Republic of the Congo",
	"Syria",
	"Iran",
	"Libya",
	"Myanmar (Burma)",
	"North Korea",
	"Sudan",
	"Venezuela",
	"Yemen",
] as const;

export const BUY_RESTRICTED_JURISDICTIONS =
	[...BUY_RESTRICTED_JURISDICTIONS_LIST].join(", ") +
	", or any other territory where access is prohibited by applicable sanctions or export-control laws";

/**
 * Additional commercial / product restrictions for Desk trading
 * (FOMO also applies product-level limits beyond the sanctions list).
 */
export const BUY_TRADE_PRODUCT_RESTRICTIONS =
	"the United Kingdom, the United States (including U.S. persons where retail crypto trading or promotions are restricted), Canada, and Switzerland";

export const BUY_RESTRICTED_REGIONS = `${BUY_RESTRICTED_JURISDICTIONS}; and, for Desk trading specifically, also ${BUY_TRADE_PRODUCT_RESTRICTIONS}`;

export const BUY_ELIGIBILITY_SUMMARY =
	"Desk trading is not available to Restricted Persons or anyone in a Restricted Jurisdiction (including the UK and other product-restricted regions).";

/** Short line under Buy / Sell checkbox UI */
export const BUY_DISCLAIMER_SHORT = `Not available to Restricted Persons or persons in Restricted Jurisdictions (FOMO sanctions list), or in the UK / other product-restricted regions. Memecoins are high risk and can go to zero. This is not financial advice or a UK financial promotion. No VPN/proxy to evade restrictions. Platform fee 0.4%. You confirm you are eligible.`;

/** Full copy for Account / Terms */
export const BUY_DISCLAIMER_FULL = `Restricted Jurisdictions (sanctions / export controls — same areas as FOMO): Desk trading and related wallet features are not offered to Restricted Persons, or to individuals or entities who reside in, are citizens of, are located in, are incorporated in, or have a registered office or principal place of business in ${BUY_RESTRICTED_JURISDICTIONS}.

A Restricted Person includes anyone whose access is prohibited by applicable sanctions or export-control laws (including persons on a blocking or restricted-party list, and entities owned 50% or more by such persons). Hastur may also exclude persons owned or controlled by a Restricted Person, or operating from a Restricted Jurisdiction, as a matter of policy.

Product restrictions: Desk buy/sell is additionally not available to persons located in, resident in, or ordinarily resident in ${BUY_TRADE_PRODUCT_RESTRICTIONS}, or where cryptoasset promotions or retail trading are prohibited or require authorisation you do not have.

No circumvention: You must not use a VPN, proxy, false identity, or other means to evade eligibility, sanctions, or product restrictions.

Representations: By connecting a wallet or submitting a Desk trade you represent that (1) you are not a Restricted Person; (2) you will not use or control Desk trading from a Restricted Jurisdiction or product-restricted region; (3) you are at least 18 and have capacity to agree; and (4) your funds are not connected to illegal or restricted sources.

Risk: Solana memecoins are extremely volatile. You can lose all capital. Past attention or traction is not a predictor of price. Hastur does not recommend any token. Trades route through third-party DEXs / Jupiter; Hastur does not custody assets, guarantee execution, or reverse confirmed Solana transactions.

No advice: Nothing on Hastur is financial, investment, tax, or legal advice, or a financial promotion aimed at UK consumers under the Financial Services and Markets Act 2000 (Financial Promotion) Order.

Fees: A 0.4% platform fee is taken on Desk buys and sells via Jupiter routing into Hastur treasury accounts. Network and DEX/LP fees are separate and non-refundable once submitted.

If you are restricted, do not connect a wallet or attempt to trade.`;
