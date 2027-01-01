import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	DEFAULT_KEYWORDS,
	extractDynamicApiCandidatesFromCode,
	extractFriendItemsFromJson,
	isNonFriendListEndpoint,
	matchKeywordsInJsonPayload,
} from "../../scripts/check-friends-reciprocal.ts";

describe("friends reciprocal crawler dynamic helpers", () => {
	it("extracts versioned API base and relative friend endpoint from Next.js bundle", () => {
		const sampleBundle = `
			let a="/api/v1";
			async function i(e){return fetch(\`\${a}\${e}\`)}
			o.Ay.get("/friends").then(s);
			o.Ay.get(\`/friends/\${e}/comments\`);
		`;
		const candidates = extractDynamicApiCandidatesFromCode(
			sampleBundle,
			"https://kexitu.com/friends",
		);
		assert.ok(
			candidates.includes("https://kexitu.com/api/v1/friends"),
			`expected /api/v1/friends in ${JSON.stringify(candidates)}`,
		);
		assert.equal(
			candidates.some((u) => u.includes("comments")),
			false,
		);
	});

	it("filters out private hosts and non-friend endpoints", () => {
		const evilBundle = `
			fetch("http://127.0.0.1:8080/api/v1/friends");
			fetch("http://169.254.169.254/api/friends");
			fetch("https://example.com/api/v1/comments");
			fetch("https://example.com/api/v1/friends/apply");
			fetch("https://example.com/api/v1/friend-links");
		`;
		const candidates = extractDynamicApiCandidatesFromCode(
			evilBundle,
			"https://example.com/friends",
		);
		assert.equal(
			candidates.some((u) => u.includes("127.0.0.1") || u.includes("169.254")),
			false,
		);
		assert.equal(
			candidates.some((u) => isNonFriendListEndpoint(u)),
			false,
		);
		assert.ok(candidates.includes("https://example.com/api/v1/friend-links"));
	});

	it("unpacks { items: [...] } and ignores self card and pending entries", () => {
		const approvedPayload = JSON.stringify({
			items: [
				{
					id: 1,
					name: "冷汐的杂货铺",
					url: "https://lengxiqwq.com",
					is_me: false,
					status: 1,
				},
			],
			my_info: {
				id: 0,
				name: "柯希兔",
				url: "https://kexitu.com",
				is_me: true,
				status: 1,
			},
		});
		assert.equal(
			matchKeywordsInJsonPayload(approvedPayload, DEFAULT_KEYWORDS),
			"lengxiqwq.com",
		);

		const pendingPayload = JSON.stringify({
			items: [
				{
					id: 2,
					name: "冷汐的杂货铺",
					url: "https://lengxiqwq.com",
					status: "pending",
				},
			],
		});
		assert.equal(
			matchKeywordsInJsonPayload(pendingPayload, DEFAULT_KEYWORDS),
			undefined,
		);

		const selfOnlyPayload = JSON.stringify({
			items: [
				{
					id: 3,
					name: "冷汐的杂货铺",
					url: "https://lengxiqwq.com",
					is_me: true,
					status: 1,
				},
			],
		});
		assert.equal(
			matchKeywordsInJsonPayload(selfOnlyPayload, DEFAULT_KEYWORDS),
			undefined,
		);
	});

	it("unpacks nested data.list and grouped category arrays", () => {
		const grouped = {
			data: {
				groups: [
					{
						name: "技术博客",
						links: [
							{
								title: "冷汐的杂货铺",
								url: "https://lengxiqwq.com",
								hide: false,
							},
						],
					},
					{
						name: "隐藏分组",
						links: [{ title: "测试", url: "https://other.test", hide: true }],
					},
				],
			},
		};
		const items = extractFriendItemsFromJson(grouped);
		assert.ok(items && items.length === 2);
		assert.equal(
			matchKeywordsInJsonPayload(JSON.stringify(grouped), DEFAULT_KEYWORDS),
			"lengxiqwq.com",
		);
	});
});
