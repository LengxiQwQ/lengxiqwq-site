<script lang="ts">
import { onMount, untrack } from "svelte";
import { getHomeFeedState, updateHomeFeedState } from "@/core/homeFeedState";
import { siteActions } from "@/core/siteActions";
import { hydrateShellData } from "../services/shellDataStore.svelte";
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
let feedStateHydrated = $state(false);

onMount(() => {
	const persisted = getHomeFeedState();
	selectedCategory = persisted.selectedCategory;
	selectedTag = persisted.selectedTag;
	feedStateHydrated = true;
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