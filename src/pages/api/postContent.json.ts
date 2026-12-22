import type { APIRoute } from "astro";
import { getSortedPosts } from "@/utils/content-utils";
import { formatDateToYYYYMMDD } from "@/utils/date-utils";

export const prerender = true;

/**
 * GET /api/postContent.json
 * 一站式返回全站文章元数据与 Markdown 正文内容
 * 供控制台长文管理、搜索与快速载入编辑使用
 */
export const GET: APIRoute = async () => {
	const posts = await getSortedPosts();

	const list = posts.map((p) => {
		const rawData = p.data as Record<string, unknown>;
		const slug =
			(typeof rawData.slug === "string" && rawData.slug) ||
			p.id
				.replace(/\.[^/.]+$/, "")
				.split("/")
				.pop() ||
			p.id;
		const normalizedFilePath = (() => {
			if (typeof p.filePath === "string" && p.filePath.trim().length > 0) {
				const unixPath = p.filePath.replace(/\\/g, "/");
				const marker = "content/posts/";
				const idx = unixPath.indexOf(marker);
				if (idx !== -1) {
					return unixPath.slice(idx);
				}
				return `content/posts/${unixPath.split("/").pop() || `${slug}.md`}`;
			}
			return `content/posts/${slug}.md`;
		})();
		return {
			id: p.id,
			filePath: normalizedFilePath,
			slug,
			title: p.data.title,
			description: p.data.description || "",
			published: p.data.published.getTime(),
			publishedDate: formatDateToYYYYMMDD(p.data.published),
			category: p.data.category || "技术笔记",
			tags: Array.isArray(p.data.tags) ? p.data.tags : [],
			cover: p.data.image || "",
			pinned: Boolean(p.data.pinned),
			draft: Boolean(p.data.draft),
			series: typeof p.data.series === "string" ? p.data.series : "",
			seriesOrder:
				typeof p.data.seriesOrder === "number" ? p.data.seriesOrder : undefined,
			wordCount: (p.body || "").length,
			content: p.body || "",
		};
	});

	return new Response(
		JSON.stringify({
			code: 200,
			total: list.length,
			data: list,
		}),
		{
			status: 200,
			headers: {
				"Content-Type": "application/json",
				"Cache-Control": "no-store, max-age=0",
			},
		},
	);
};
