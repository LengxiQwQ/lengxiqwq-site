<script lang="ts">
import { untrack } from "svelte";
import { hydrateShellData } from "../services/shellDataStore.svelte";
import { openThemeSearch } from "../services/themeRuntime.svelte";
import MacaronCenterFeed from "./MacaronCenterFeed.svelte";
import type { MacaronHomeData } from "./types";

interface Props {
	data: MacaronHomeData;
}

let { data }: Props = $props();

// 首页 SSR 数据立即可同步注水至全站常驻外壳仓库，
// 让 Swup 外的 Hero / Navbar / LeftRail / RightRail / Footer 首屏零等待复用且切页不重载！
hydrateShellData(untrack(() => data));

let selectedCategory = $state<string | null>(null);
let selectedTag = $state<string | null>(null);

function handleSelectCategory(cat: string | null) {
	selectedCategory = cat;
	if (cat !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}

function handleSelectTag(tag: string | null) {
	selectedTag = tag;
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
		initialPage={data.initialPage}
		onSelectCategory={handleSelectCategory}
		onSelectTag={handleSelectTag}
		onOpenSearch={openThemeSearch}
	/>
</div>