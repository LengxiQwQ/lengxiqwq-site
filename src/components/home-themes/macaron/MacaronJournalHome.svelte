<script lang="ts">
import { onMount, untrack } from "svelte";
import {
	consumeHomeFeedHistoryEntryForPage,
	getHomeFeedState,
	type HomeFeedHistoryEntry,
	updateHomeFeedState,
} from "@/core/homeFeedState";
import {
	getCommittedPathname,
	getCurrentPageInstanceId,
	isRouteThemeSyncedForCurrentPage,
} from "@/core/selectionStore";
import { siteActions } from "@/core/siteActions";
import { getHomeThemeMeta, HOME_THEME_CHANGE_EVENT } from "../registry";
import { hydrateShellData } from "../services/shellDataStore.svelte";
import { getStoredHomeTheme, HOME_THEME_ROUTE_SYNC_EVENT } from "../state";
import MacaronCenterFeed from "./MacaronCenterFeed.svelte";
import type { MacaronHomeData } from "./types";

interface Props {
	data: MacaronHomeData;
}

let { data }: Props = $props();

// 首页 SSR 数据立即可同步注水至全站常驻外壳仓库，
// 让 Swup 外的 Hero / Navbar / LeftRail / RightRail / Footer 首屏零等待复用且切页不重载！
hydrateShellData(untrack(() => data));

// 顶层状态与 Astro SSR 完全保持一致，避免 Swup 返回 `/` 时触发 Svelte 5 hydration 失配；
// 客户端挂载后再在 onMount 恢复中立首页状态并通知子组件同步页码与视图。
let selectedCategory = $state<string | null>(null);
let selectedTag = $state<string | null>(null);
let restoredHistoryEntry = $state<HomeFeedHistoryEntry | null>(null);
let feedStateHydrated = $state(false);

onMount(() => {
	let listenersBound = false;

	function unbindSyncListeners(): void {
		if (!listenersBound || typeof window === "undefined") return;
		listenersBound = false;
		window.removeEventListener(
			HOME_THEME_ROUTE_SYNC_EVENT,
			hydrateFeedStateIfReady,
		);
		window.removeEventListener(
			HOME_THEME_CHANGE_EVENT,
			hydrateFeedStateIfReady,
		);
	}

	function hydrateFeedStateIfReady(): void {
		if (feedStateHydrated) {
			unbindSyncListeners();
			return;
		}
		// P1-2：若本页实例尚未完成 syncHomeThemeForRoute（Swup hooks.replace 到 hooks.on 间的微任务裂口），
		// 绝不按旧主题抢先水合、绝不消费历史桶、绝不触发 MacaronCenterFeed 写 historyEntries 或 familyPages
		if (!isRouteThemeSyncedForCurrentPage()) {
			return;
		}
		// R-C03-B3B-CORE-R2 P2-1：仅当前已提交主题确属手账家族时才消费历史桶与水合
		if (getHomeThemeMeta(getStoredHomeTheme()).family !== "macaron") {
			return;
		}

		const consumedHistory = consumeHomeFeedHistoryEntryForPage(
			getCurrentPageInstanceId(),
			getCommittedPathname(),
			"macaron",
		);

		if (consumedHistory !== null) {
			// C-8a 单一事务原子回写：先回写全局 homeFeedState 并同步本地状态，最后才置 feedStateHydrated = true，
			// 杜绝父子 filterSig 撕裂导致历史页码被误重置回第 1 页
			updateHomeFeedState({
				selectedCategory: consumedHistory.selectedCategory,
				selectedTag: consumedHistory.selectedTag,
				sortBy: consumedHistory.sortBy,
				viewMode: consumedHistory.viewMode,
				anchorPostId: consumedHistory.anchorPostId,
			});
			selectedCategory = consumedHistory.selectedCategory;
			selectedTag = consumedHistory.selectedTag;
			restoredHistoryEntry = consumedHistory;
			feedStateHydrated = true;
			unbindSyncListeners();
			return;
		}

		const persisted = getHomeFeedState();
		selectedCategory = persisted.selectedCategory;
		selectedTag = persisted.selectedTag;
		restoredHistoryEntry = null;
		feedStateHydrated = true;
		unbindSyncListeners();
	}

	// 冷启动与同页换肤时路由主题已就绪，同步 0ms 完成水合；
	// 若命中 Swup 切页微任务窗口或复用已挂载组件，则挂双事件等待裁决完成后补水合并立即自解绑
	hydrateFeedStateIfReady();

	if (!feedStateHydrated && typeof window !== "undefined") {
		listenersBound = true;
		window.addEventListener(
			HOME_THEME_ROUTE_SYNC_EVENT,
			hydrateFeedStateIfReady,
		);
		window.addEventListener(HOME_THEME_CHANGE_EVENT, hydrateFeedStateIfReady);
	}

	return () => {
		unbindSyncListeners();
	};
});

function handleSelectCategory(cat: string | null) {
	selectedCategory = cat;
	updateHomeFeedState({ selectedCategory: cat });
	if (cat !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}

function handleSelectTag(tag: string | null) {
	selectedTag = tag;
	updateHomeFeedState({ selectedTag: tag });
	if (tag !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}
</script>

<div id="mj-zakka-desk" class="mj-home-feed-host">
	<MacaronCenterFeed
		projects={data.projects}
		posts={data.posts}
		categories={data.categories}
		{selectedCategory}
		{selectedTag}
		{restoredHistoryEntry}
		{feedStateHydrated}
		initialPage={data.initialPage}
		onSelectCategory={handleSelectCategory}
		onSelectTag={handleSelectTag}
		onOpenSearch={() => siteActions.openSearch()}
	/>
</div>

<style>
	.mj-home-feed-host {
		scroll-margin-top: calc(var(--mj-nav-h, 66px) + 1rem);
	}
</style>