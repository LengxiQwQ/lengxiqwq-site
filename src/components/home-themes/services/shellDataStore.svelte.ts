import type { MacaronBaseShellData } from "../macaron/types";
import { seedSharedMusicPlaylist } from "./themeRuntime.svelte";

export interface ShellDataStoreState {
	data: MacaronBaseShellData | null;
	status: "idle" | "loading" | "ready" | "error";
}

/**
 * 跨页跨主题单例外壳数据仓库：
 * - 首页 SSR 注水后直接写入内存，后续 Swup 导航到任意子页 0ms 零请求复用；
 * - 子页面冷启动时单次拉取 /api/theme-shell.json（静态强缓存，避免每页内联 30KB 冗余 HTML）。
 */
const GLOBAL_SHELL_STORE_KEY = Symbol.for("lengxi.shellDataStore.v2");

function getOrCreateShellDataStore(): ShellDataStoreState {
	if (typeof window !== "undefined") {
		const g = globalThis as unknown as Record<
			symbol,
			ShellDataStoreState | undefined
		>;
		if (g[GLOBAL_SHELL_STORE_KEY]) {
			return g[GLOBAL_SHELL_STORE_KEY];
		}
		const created = $state<ShellDataStoreState>({
			data: null,
			status: "idle",
		});
		g[GLOBAL_SHELL_STORE_KEY] = created;
		return created;
	}
	return { data: null, status: "idle" };
}

export const shellDataStore: ShellDataStoreState = getOrCreateShellDataStore();

let inflightFetch: Promise<MacaronBaseShellData | null> | null = null;

/** 使用客户端已准备好的外壳数据直接注水（仅在浏览器端执行，避免 SSR 污染模块级单例） */
export function hydrateShellData(data: MacaronBaseShellData): void {
	if (typeof window === "undefined") return;
	const existing = shellDataStore.data;
	if (!existing) {
		shellDataStore.data = data;
		shellDataStore.status = "ready";
		seedSharedMusicPlaylist(data.playlist);
		return;
	}

	// 已就绪时绝不整体替换 shellDataStore.data 引用（避免回到首页时引发 5 大常驻槽位级联重渲染），
	// 仅在冷启动于精简 /api/theme-shell.json 后首次进入首页时，按需原地补全缺失的可选字段
	if (!existing.posts?.length && data.posts?.length) {
		existing.posts = data.posts;
	}
	if (!existing.projects?.length && data.projects?.length) {
		existing.projects = data.projects;
	}
	if (!existing.categories?.length && data.categories?.length) {
		existing.categories = data.categories;
	}
	if (!existing.tags?.length && data.tags?.length) {
		existing.tags = data.tags;
	}
	if (!existing.subtitles?.length && data.subtitles?.length) {
		existing.subtitles = data.subtitles;
	}
	if (shellDataStore.status !== "ready") {
		shellDataStore.status = "ready";
	}
	seedSharedMusicPlaylist(data.playlist);
}

/** 确保外壳数据已就绪（已注水或已缓存则立即返回，并发自动去重） */
export async function ensureShellDataLoaded(
	forceRetry = false,
): Promise<MacaronBaseShellData | null> {
	if (!forceRetry && shellDataStore.data) {
		if (shellDataStore.status !== "ready") {
			shellDataStore.status = "ready";
		}
		return shellDataStore.data;
	}
	if (typeof window === "undefined") return shellDataStore.data;
	if (inflightFetch) return inflightFetch;

	shellDataStore.status = "loading";
	inflightFetch = fetch("/api/theme-shell.json", {
		signal: AbortSignal.timeout(8000),
	})
		.then((res) => {
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.json() as Promise<MacaronBaseShellData>;
		})
		.then((json) => {
			if (forceRetry || !shellDataStore.data) {
				shellDataStore.data = json;
			}
			if (shellDataStore.status !== "ready") {
				shellDataStore.status = "ready";
			}
			seedSharedMusicPlaylist(json.playlist);
			inflightFetch = null;
			return shellDataStore.data;
		})
		.catch((err) => {
			console.error(
				"[ThemeShellStore] Failed to load /api/theme-shell.json:",
				err,
			);
			shellDataStore.status = "error";
			inflightFetch = null;
			return null;
		});

	return inflightFetch;
}
