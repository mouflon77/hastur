import { readFileSync, writeFileSync } from "node:fs";

function loadEnv() {
	const env = {};
	for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
		if (!line || line.startsWith("#") || !line.includes("=")) continue;
		const i = line.indexOf("=");
		let v = line.slice(i + 1).trim();
		if (
			(v.startsWith('"') && v.endsWith('"')) ||
			(v.startsWith("'") && v.endsWith("'"))
		) {
			v = v.slice(1, -1);
		}
		env[line.slice(0, i).trim()] = v;
	}
	return env;
}

const key = loadEnv().RESEND_API_KEY;
const list = await fetch("https://api.resend.com/emails?limit=20", {
	headers: { Authorization: `Bearer ${key}` },
});
const listed = await list.json();
const hit = (listed.data || []).find((row) =>
	/sign-in code/i.test(row.subject || ""),
);
if (!hit) {
	console.log(JSON.stringify({ error: "no sign-in email on first page" }));
	process.exit(1);
}
const detailRes = await fetch(`https://api.resend.com/emails/${hit.id}`, {
	headers: { Authorization: `Bearer ${key}` },
});
const detail = await detailRes.json();
const html = typeof detail.html === "string" ? detail.html : "";
const text = typeof detail.text === "string" ? detail.text : "";
const blob = `${html}\n${text}`;
const fromUrl = blob.match(/[?&]code=(\d{8})/);
const fromWords = blob.match(/sign-in code is\s+(\d{4})\s*(\d{4})/i);
const summary = {
	detailStatus: detailRes.status,
	detailKeys: Object.keys(detail),
	htmlLength: html.length,
	textLength: text.length,
	hasUrlCode: Boolean(fromUrl),
	hasWordCode: Boolean(fromWords),
	toIsArray: Array.isArray(detail.to),
	created: detail.created_at || hit.created_at,
};
writeFileSync(
	"scripts/tmp-login-codes-summary.json",
	JSON.stringify(summary, null, 2),
);
console.log(JSON.stringify(summary, null, 2));
