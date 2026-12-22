/**
 * Cloudflare Worker API 统一地址配置助手
 * 负责解析并返回博客系统对接 Worker 微服务的最优 API 基础地址
 */

export function getWorkerApiUrl(): string {
	const envUrl = import.meta.env.PUBLIC_WORKER_API_URL;
	if (typeof envUrl === "string" && envUrl.trim().length > 0) {
		return envUrl.trim().replace(/\/+$/, "");
	}

	// 生产与开发环境统一走已绑定的自定义域名（后续 EdgeOne 回源 api-origin.lengxiqwq.com）
	return "https://api.lengxiqwq.com";
}

/**
 * 新加坡 VPS 博客管理后端 API 地址助手
 * 承载真实 Git 仓库文章 CRUD、友链管理与统一巡检引擎（经 EdgeOne 反代至 VPS Caddy）
 */
export function getAdminApiUrl(): string {
	const envUrl = import.meta.env.PUBLIC_ADMIN_API_URL;
	if (typeof envUrl === "string" && envUrl.trim().length > 0) {
		return envUrl.trim().replace(/\/+$/, "");
	}

	return "https://admin-api.lengxiqwq.com";
}
