import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCoinGeckoTokenPrices } from "./coingeckoParse.ts";

const STUB_ADDRESS = "StubMint1111111111111111111111111111111111";
const isStub = (address: string, price: number) =>
	address === STUB_ADDRESS && price === 0.000001;

test("parses prices and market caps, lowercasing keys", () => {
	const out = parseCoinGeckoTokenPrices(
		{
			data: {
				attributes: {
					token_prices: { AbcMint: "0.0042", DefMint: "1.5" },
					market_cap_usd: { AbcMint: "4200000", DefMint: null },
				},
			},
		},
		isStub,
	);
	assert.deepEqual(out.get("abcmint"), {
		price_usd: 0.0042,
		mcap_usd: 4_200_000,
		reserve_usd: null,
		price_change_24h: null,
	});
	assert.deepEqual(out.get("defmint"), {
		price_usd: 1.5,
		mcap_usd: null,
		reserve_usd: null,
		price_change_24h: null,
	});
	assert.equal(out.size, 2);
});

test("parses reserve and 24h change when present", () => {
	const out = parseCoinGeckoTokenPrices(
		{
			data: {
				attributes: {
					token_prices: { AbcMint: "0.01" },
					market_cap_usd: { AbcMint: "1000000" },
					total_reserve_in_usd: { AbcMint: "55000" },
					h24_price_change_percentage: { AbcMint: "-12.5" },
				},
			},
		},
		isStub,
	);
	assert.deepEqual(out.get("abcmint"), {
		price_usd: 0.01,
		mcap_usd: 1_000_000,
		reserve_usd: 55_000,
		price_change_24h: -12.5,
	});
});

test("drops null, zero, negative, non-numeric, and stub prices", () => {
	const out = parseCoinGeckoTokenPrices(
		{
			data: {
				attributes: {
					token_prices: {
						NullMint: null,
						ZeroMint: "0",
						NegMint: "-2",
						TextMint: "abc",
						[STUB_ADDRESS]: "0.000001",
						GoodMint: "0.5",
					},
				},
			},
		},
		isStub,
	);
	assert.deepEqual([...out.keys()], ["goodmint"]);
});

test("treats zero and non-numeric market caps as null", () => {
	const out = parseCoinGeckoTokenPrices(
		{
			data: {
				attributes: {
					token_prices: { A: "2", B: "3", C: "4" },
					market_cap_usd: { A: "0", B: "not-a-number" },
				},
			},
		},
		isStub,
	);
	assert.equal(out.get("a")?.mcap_usd, null);
	assert.equal(out.get("b")?.mcap_usd, null);
	assert.equal(out.get("c")?.mcap_usd, null);
	assert.equal(out.get("c")?.price_usd, 4);
});

test("returns an empty map for error bodies and malformed shapes", () => {
	assert.equal(parseCoinGeckoTokenPrices(null, isStub).size, 0);
	assert.equal(parseCoinGeckoTokenPrices("oops", isStub).size, 0);
	assert.equal(parseCoinGeckoTokenPrices({}, isStub).size, 0);
	assert.equal(
		parseCoinGeckoTokenPrices({ data: { attributes: null } }, isStub).size,
		0,
	);
	assert.equal(
		parseCoinGeckoTokenPrices(
			{ data: { attributes: { token_prices: "nope" } } },
			isStub,
		).size,
		0,
	);
	assert.equal(
		parseCoinGeckoTokenPrices(
			{ status: { error_code: 10005, error_message: "plan" } },
			isStub,
		).size,
		0,
	);
});
