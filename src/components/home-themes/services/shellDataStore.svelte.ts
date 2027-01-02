import { isRealBrowserRuntime } from "@/core/selectionStore";
import type { SiteShellData } from "@/themes/contracts";
import { seedSharedMusicPlaylist } from "./themeRuntime.svelte";

export interface ShellDataStoreState {
	data: SiteShellData | null;
	status: "idle" | "loading" | "ready" | "error";
	hasFullSlices: boolean;
}

/**
 * 跨页跨主题中立单例外壳数据仓库：
 * - 首页 SSR 注水后直接写入内存，后续 Swup 导航到任意子页 0ms 零请求复用；
 * - `/chat/` 或 `/404/` 按路由切片首屏免构建侧栏数据，Swup 返回常规博客页时自动单次拉取 `/api/theme-shell.json` 补全切片。
 */
const GLOBAL_SHELL_STORE_KEY = Symbol.for("lengxi.shellDataStore.v2");

function getOrCreateShellDataStore(): ShellDataStoreState {
	if (isRealBrowserRuntime()) {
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
			hasFullSlices: false,
		});
		g[GLOBAL_SHELL_STORE_KEY] = created;
		return created;
	}
	return { data: null, status: "idle", hasFullSlices: false };
}

export const shellDataStore: ShellDataStoreState = getOrCreateShellDataStore();

const GLOBAL_SHELL_FETCH_KEY = Symbol.for("lengxi.shellDataFetch.v1");
const localFetchState: { inflight: Promise<SiteShellData | null> | null } = {
	inflight: null,
};

function getShellFetchState(): {
	inflight: Promise<SiteShellData | null> | null;
} {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			{ inflight: Promise<SiteShellData | null> | null } | undefined
		>;
		if (!g[GLOBAL_SHELL_FETCH_KEY]) {
			g[GLOBAL_SHELL_FETCH_KEY] = { inflight: null };
		}
		return g[GLOBAL_SHELL_FETCH_KEY];
	}
	return localFetchState;
}

function mergeShellSlices(target: SiteShellData, source: SiteShellData): void {
	if (!target.posts?.length && source.posts?.length) {
		target.posts = source.posts;
	}
	if (!target.projects?.length && source.projects?.length) {
		target.projects = source.projects;
	}
	if (!target.categories?.length && source.categories?.length) {
		target.categories = source.categories;
	}
	if (!target.tags?.length && source.tags?.length) {
		target.tags = source.tags;
	}
	if (!target.subtitles?.length && source.subtitles?.length) {
		target.subtitles = source.subtitles;
	}
	if (!target.dynamics?.length && source.dynamics?.length) {
		target.dynamics = source.dynamics;
	}
	if (!target.friends?.length && source.friends?.length) {
		target.friends = source.friends;
	}
	if (!target.albums?.length && source.albums?.length) {
		target.albums = source.albums;
	}
	if (!target.siteInfo && source.siteInfo) {
		target.siteInfo = source.siteInfo;
	}
	if (
		Object.keys(target.activityMap ?? {}).length === 0 &&
		Object.keys(source.activityMap ?? {}).length > 0
	) {
		target.activityMap = source.activityMap;
	}
}

/** 使用客户端已准备好的中立外壳数据直接注水（仅在真实浏览器执行，免疫 SSR 残缺垫片污染） */
export function hydrateShellData(
	data: SiteShellData,
	isFullSlice = true,
): void {
	if (!isRealBrowserRuntime()) return;
	const existing = shellDataStore.data;
	if (!existing) {
		shellDataStore.data = data;
		shellDataStore.status = "ready";
		shellDataStore.hasFullSlices = isFullSlice;
		seedSharedMusicPlaylist(data.playlist);
		return;
	}

	mergeShellSlices(existing, data);
	if (isFullSlice) {
		shellDataStore.hasFullSlices = true;
	}
	if (shellDataStore.status !== "ready") {
		shellDataStore.status = "ready";
	}
	seedSharedMusicPlaylist(data.playlist);
}

/** 确保外壳完整切片已就绪（已完整注水或缓存则立即返回，并发自动去重） */
export async function ensureShellDataLoaded(
	forceRetry = false,
): Promise<SiteShellData | null> {
	if (!forceRetry && shellDataStore.data && shellDataStore.hasFullSlices) {
		if (shellDataStore.status !== "ready") {
			shellDataStore.status = "ready";
		}
		return shellDataStore.data;
	}
	if (!isRealBrowserRuntime()) return shellDataStore.data;
	const fetchState = getShellFetchState();
	if (fetchState.inflight) return fetchState.inflight;

	shellDataStore.status = "loading";
	fetchState.inflight = fetch("/api/theme-shell.json", {
		signal: AbortSignal.timeout(8000),
	})
		.then((res) => {
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.json() as Promise<SiteShellData>;
		})
		.then((json) => {
			if (forceRetry || !shellDataStore.data) {
				shellDataStore.data = json;
			} else {
				mergeShellSlices(shellDataStore.data, json);
			}
			shellDataStore.hasFullSlices = true;
			if (shellDataStore.status !== "ready") {
				shellDataStore.status = "ready";
			}
			seedSharedMusicPlaylist(json.playlist);
			fetchState.inflight = null;
			return shellDataStore.data;
		})
		.catch((err) => {
			console.error(
				"[ThemeShellStore] Failed to load /api/theme-shell.json:",
				err,
			);
			shellDataStore.status = "error";
			fetchState.inflight = null;
			return null;
		});

	return fetchState.inflight;
}
