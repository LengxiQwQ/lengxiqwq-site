import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	createStaleRequestGuard,
	querySiteMetadataSearch,
	SITE_SEARCH_QUICK_ROUTES,
} from "../../src/services/searchService";
import type { SitePostSummary, SiteProject } from "../../src/themes/contracts";

describe("Public Search Service & Stale Async Request Guard", () => {
	const samplePosts: SitePostSummary[] = [
		{
			id: "chat-music",
			title: "茶室点歌台实现记录",
			description: "多人同步听歌与音源解析",
			url: "/posts/chat-music/",
			published: "2026-10-01",
			publishedTs: 1,
			category: "技术",
			tags: ["Music", "Matrix"],
			image: "",
			pinned: false,
			words: 5000,
			minutes: 10,
			password: false,
		},
	];

	const sampleProjects: SiteProject[] = [
		{
			id: "playlist-out",
			title: "Playlist Out",
			description: "歌单导出小工具",
			image: "",
			status: "active",
			statusLabel: "维护中",
			tags: ["Tool", "Music"],
			url: "/projects/playlist-out/",
		},
	];

	it("returns featured projects + posts on empty query, and matches projects, posts, and quick routes on keyword", () => {
		const emptyRes = querySiteMetadataSearch({
			query: "",
			posts: samplePosts,
			projects: sampleProjects,
		});
		assert.equal(emptyRes.length, 2);
		assert.equal(emptyRes[0].kind, "项目");
		assert.equal(emptyRes[1].kind, "技术");

		const emptyFallback = querySiteMetadataSearch({
			query: "",
			posts: [],
			projects: [],
		});
		assert.equal(emptyFallback.length, 4);
		assert.equal(emptyFallback[0].url, SITE_SEARCH_QUICK_ROUTES[0].url);

		const hit = querySiteMetadataSearch({
			query: "点歌台",
			posts: samplePosts,
			projects: sampleProjects,
		});
		assert.equal(hit.length, 2);
		assert.ok(hit.some((r) => r.url === "/posts/chat-music/"));
		assert.ok(hit.some((r) => r.url === "/chat/"));
	});

	it("invalidates stale async tokens so late responses never overwrite newer state", () => {
		const guard = createStaleRequestGuard();
		const t1 = guard.nextToken();
		assert.equal(guard.isCurrent(t1), true);

		const t2 = guard.nextToken();
		assert.equal(guard.isCurrent(t1), false);
		assert.equal(guard.isCurrent(t2), true);

		guard.invalidate();
		assert.equal(guard.isCurrent(t2), false);
	});
});
