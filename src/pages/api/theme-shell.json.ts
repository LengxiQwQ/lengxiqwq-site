import type { APIRoute } from "astro";
import { buildMacaronSubpageShellData } from "@/components/home-themes/macaron/buildShellData";

export const prerender = true;

/**
 * 静态构建期输出的公共主题外壳数据（/api/theme-shell.json）
 * 供子页面冷启动时单次拉取并由 shellDataStore 全会话强缓存，
 * 避免把导航、侧栏、歌单、友链（~30KB）重复内联序列化进几十上百个子页静态 HTML。
 */
export const GET: APIRoute = async () => {
	const data = await buildMacaronSubpageShellData({
		includeActivityMap: true,
		includeRightRailData: true,
		includeProjects: true,
	});

	return new Response(JSON.stringify(data), {
		status: 200,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "public, max-age=3600",
		},
	});
};