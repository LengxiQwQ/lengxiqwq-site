<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { onMount } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import type { SearchResult } from "@/global";
import {
	createPagefindSearchController,
	getSharedPagefindClient,
	type PagefindLoadStatus,
	type PagefindSearchController,
	type PagefindSearchSnapshot,
} from "@/utils/pagefind-client";
import { url as formatUrl } from "@/utils/url-utils";

// --- Props ---
export let title = i18n(I18nKey.search);
export let description = "";

// --- State ---
let keyword = "";
let results: SearchResult[] = [];
let isSearching = false;
let loadStatus: PagefindLoadStatus = import.meta.env.DEV ? "ready" : "idle";
let searchError = false;
let isRetrying = false;
let searchController: PagefindSearchController | null = null;

// 在客户端获取 URL 参数
const getInitialKeyword = (): string => {
	if (typeof window !== "undefined") {
		const searchParams = new URLSearchParams(window.location.search);
		return searchParams.get("q") || "";
	}
	return "";
};

// --- Mocks for Dev Mode ---
const fakeResult: SearchResult[] = [
	{
		url: formatUrl("/"),
		meta: { title: "Dev Mode Search Result 1" },
		excerpt: "This is a <mark>mock</mark> result for development.",
	},
	{
		url: formatUrl("/"),
		meta: { title: "Dev Mode Search Result 2" },
		excerpt: "Pagefind only works in <mark>production</mark> build.",
	},
];

// --- Initialization onMount ---
onMount(() => {
	// 立即回显 URL 中的 ?q= 参数，不等待索引加载完成
	const initialKeyword = getInitialKeyword();
	if (initialKeyword) {
		keyword = initialKeyword;
	}

	const client = getSharedPagefindClient();
	const applySnapshot = (snapshot: PagefindSearchSnapshot): void => {
		loadStatus = snapshot.loadStatus;
		isSearching = snapshot.isSearching;
		isRetrying = snapshot.isRetrying;
		results = snapshot.results;
		searchError = snapshot.searchError;
	};

	const controller = createPagefindSearchController({
		client,
		getKeyword: () => keyword,
		executeSearch: async (query: string): Promise<SearchResult[]> => {
			if (import.meta.env.DEV) {
				const lower = query.toLowerCase();
				return fakeResult.filter(
					(item) =>
						item.excerpt.toLowerCase().includes(lower) ||
						item.meta.title.toLowerCase().includes(lower),
				);
			}
			return client.search(query);
		},
		debounceMs: 300,
		onStateChange: applySnapshot,
	});
	searchController = controller;
	applySnapshot(controller.getState());

	if (keyword.trim()) {
		void controller.runSearchNow(keyword);
	} else {
		void controller.requestLoad();
	}

	return () => {
		controller.dispose();
		if (searchController === controller) {
			searchController = null;
		}
	};
});

const handleInput = (event: Event): void => {
	const target = event.currentTarget;
	if (target instanceof HTMLInputElement) {
		keyword = target.value;
	}
	searchController?.scheduleSearch(keyword);
};

const handleRetry = (): void => {
	void searchController?.retry();
};
</script>

<div class="card-base px-6 py-6 md:px-9 md:py-6 mb-4 rounded-(--radius-large)">
    <!-- Title Section -->
    <div class="mb-4">
        <div class="flex items-center gap-3 mb-3">
            <div class="h-8 w-8 rounded-lg bg-(--primary) flex items-center justify-center text-white dark:text-black/70">
                <Icon icon="material-symbols:search" class="text-[1.5rem]"></Icon>
            </div>
            <div class="text-3xl font-bold text-90">
                {title}
            </div>
        </div>
        {#if description}
            <p class="text-base text-50 leading-relaxed">
                {description}
            </p>
        {/if}
    </div>

    <!-- Search Bar -->
    <div class="relative flex">
        <div class="relative flex-1">
            <div class="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                <Icon icon="material-symbols:search" class="text-2xl text-50" />
            </div>
            <input
                type="text"
                data-clarity-mask="true"
                class="block w-full p-4 pl-10 text-sm bg-transparent border border-black/10 dark:border-white/10 rounded-lg focus:ring-2 focus:ring-(--primary) focus:border-(--primary) hover:border-black/20 dark:hover:border-white/20 text-75 placeholder:opacity-50 transition-colors outline-hidden"
                placeholder={i18n(I18nKey.search)}
                bind:value={keyword}
                on:input={handleInput}
            >
        </div>
    </div>
</div>

<div class="grid grid-cols-1 gap-4">
    <!-- Results Area -->
    <div>
        {#if loadStatus === "error" || searchError}
            <div role="alert" class="card-base p-10 text-center rounded-(--radius-large) flex flex-col items-center gap-4">
                <p class="text-75 m-0">
                    {loadStatus === "error"
                        ? "搜索索引加载失败，请检查网络后重试"
                        : "搜索请求失败，请重试"}
                </p>
                <button
                    type="button"
                    on:click={handleRetry}
                    class="btn-regular px-4 py-2 rounded-lg text-sm font-medium cursor-pointer"
                >
                    重试
                </button>
            </div>
        {:else if isSearching || (loadStatus === "loading" && (isRetrying || Boolean(keyword.trim())))}
            <div class="flex justify-center py-10">
                <Icon icon="svg-spinners:ring-resize" class="text-4xl text-(--primary)" />
            </div>
        {:else if results.length > 0}
            <div class="space-y-4">
                {#each results as result}
                    <div class="card-base p-6 block rounded-(--radius-large)">
                        <a href={result.url} class="block group">
                            <h5 class="mb-2 text-2xl font-bold tracking-tight text-90 group-hover:text-(--primary) transition-colors">
                                {@html result.meta.title}
                            </h5>
                            <p class="font-normal text-75">
                                {@html result.excerpt}
                            </p>
                        </a>
                    </div>
                {/each}
            </div>
        {:else if keyword.trim()}
            <div class="card-base p-10 text-center text-50 rounded-(--radius-large)">
                {i18n(I18nKey.searchNoResults)}
            </div>
        {:else}
            <div class="card-base p-10 text-center text-50 rounded-(--radius-large)">
                {i18n(I18nKey.searchTypeSomething)}
            </div>
        {/if}
    </div>
</div>

<style>
    /* 关键字高亮效果 - 主题色 */
    :global(mark) {
        background: transparent;
        color: var(--primary);
        font-weight: 600;
        padding: 0 0.1em;
    }
</style>