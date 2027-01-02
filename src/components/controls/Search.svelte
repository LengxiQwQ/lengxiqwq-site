<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { navigateToPage } from "@utils/navigation-utils";
import { onMount } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import type { SearchResult } from "@/global";
import {
	FLOATING_PANEL_CLOSE_EVENT,
	FLOATING_PANEL_OPEN_EVENT,
} from "@/utils/floating-panel-utils";
import {
	createPagefindSearchController,
	getSharedPagefindClient,
	type PagefindLoadStatus,
	type PagefindSearchController,
	type PagefindSearchSnapshot,
	resolveSearchPanelVisibility,
} from "@/utils/pagefind-client";
import { url as formatUrl, getSearchUrl } from "@/utils/url-utils";

// --- State ---
let keywordDesktop = "";
let keywordMobile = "";
let activeInputMode: "desktop" | "mobile" = "desktop";
let result: SearchResult[] = [];
let resultKeyword = "";
let isSearching = false;
let hasPendingQuery = false;
let loadStatus: PagefindLoadStatus = import.meta.env.DEV ? "ready" : "idle";
let searchError = false;
let isRetrying = false;
let desktopInteractionActive = false;
let mobileInteractionActive = false;
let desktopInputEl: HTMLInputElement | null = null;
let mobileInputEl: HTMLInputElement | null = null;
let closePanelTimer: ReturnType<typeof setTimeout> | null = null;
let searchController: PagefindSearchController | null = null;

$: activeKeyword =
	activeInputMode === "desktop" ? keywordDesktop : keywordMobile;
$: visibleResults = resultKeyword === activeKeyword.trim() ? result : [];

// --- Mocks for Dev Mode ---
const fakeResult: SearchResult[] = [
	{
		url: formatUrl("/"),
		meta: { title: "This Is a Fake Search Result" },
		excerpt:
			"Because Pagefind cannot work in the <mark>dev</mark> environment.",
	},
	{
		url: formatUrl("/"),
		meta: { title: "If You Want to Test the Search" },
		excerpt: "Try running <mark>npm build && npm preview</mark> instead.",
	},
];

// --- UI Logic ---
const getActiveKeyword = (): string =>
	activeInputMode === "desktop" ? keywordDesktop : keywordMobile;

const isDesktopViewportActive = (): boolean =>
	Boolean(desktopInputEl && desktopInputEl.offsetParent !== null);

const isMobileViewportActive = (): boolean =>
	Boolean(mobileInputEl && mobileInputEl.offsetParent !== null);

const syncPanelVisibility = (
	isDesktop?: boolean,
	userInitiated = false,
): void => {
	if (typeof document === "undefined") return;
	const panel = document.getElementById("search-panel");
	if (!panel) return;
	const desktopMode =
		typeof isDesktop === "boolean"
			? isDesktop
			: activeInputMode === "desktop" && isDesktopViewportActive();
	const currentKeyword = desktopMode ? keywordDesktop : keywordMobile;
	const decision = resolveSearchPanelVisibility({
		isDesktop: desktopMode,
		hasKeyword: Boolean(currentKeyword.trim()),
		loadStatus,
		isSearching,
		searchError,
		isRetrying,
		hasPendingQuery,
		panelOpen: !panel.classList.contains("float-panel-closed"),
		inputFocused: desktopMode
			? desktopInteractionActive
			: mobileInteractionActive,
		userInitiated,
	});
	if (decision === "open") {
		panel.classList.remove("float-panel-closed");
	} else if (decision === "close") {
		panel.classList.add("float-panel-closed");
		if (desktopInputEl && document.activeElement !== desktopInputEl) {
			desktopInteractionActive = false;
		}
	}
};

// pagefind.js 是按需加载的（见 Navbar.astro），搜索 UI 一被碰到就触发。
// 失败状态再次触发会自动重试。
const requestPagefind = (userInitiated = true): void => {
	void searchController?.requestLoad();
	syncPanelVisibility(undefined, userInitiated);
};

const togglePanel = (): void => {
	const panel = document.getElementById("search-panel");
	if (!panel) return;
	const willOpen = panel.classList.contains("float-panel-closed");
	panel.classList.toggle("float-panel-closed");
	if (willOpen) {
		activeInputMode = "mobile";
		mobileInteractionActive = true;
		desktopInteractionActive = false;
		requestPagefind(true);
		void searchController?.syncCurrentKeyword();
	} else {
		mobileInteractionActive = false;
		cancelPendingSearch();
	}
};

const handleDesktopFocus = (event: FocusEvent): void => {
	const input = event.currentTarget;
	if (
		input instanceof HTMLElement &&
		input.hasAttribute("data-floating-panel-focus-return")
	) {
		return;
	}

	activeInputMode = "desktop";
	desktopInteractionActive = true;
	mobileInteractionActive = false;
	requestPagefind(true);
	void searchController?.syncCurrentKeyword();
};

const handleDesktopBlur = (): void => {
	desktopInteractionActive = false;
};

const handleMobileFocus = (): void => {
	activeInputMode = "mobile";
	mobileInteractionActive = true;
	desktopInteractionActive = false;
	requestPagefind(true);
	void searchController?.syncCurrentKeyword();
};

const handlePanelOpen = (): void => {
	const prevMode = activeInputMode;
	const activeEl =
		typeof document !== "undefined" ? document.activeElement : null;
	const nextMode: "desktop" | "mobile" =
		mobileInputEl && activeEl === mobileInputEl
			? "mobile"
			: desktopInputEl && activeEl === desktopInputEl
				? "desktop"
				: isDesktopViewportActive()
					? "desktop"
					: "mobile";
	activeInputMode = nextMode;
	desktopInteractionActive = nextMode === "desktop";
	mobileInteractionActive = nextMode === "mobile";
	if (loadStatus === "error") {
		return;
	}
	if (
		searchError &&
		prevMode === nextMode &&
		getActiveKeyword().trim().length > 0
	) {
		return;
	}
	void searchController?.syncCurrentKeyword();
	if (!getActiveKeyword().trim() && loadStatus === "idle") {
		void searchController?.requestLoad();
	}
};

const handleViewportBreakpointSync = (): void => {
	if (typeof document === "undefined") return;
	const panel = document.getElementById("search-panel");
	if (!panel || panel.classList.contains("float-panel-closed")) {
		return;
	}
	const desktopVisible = isDesktopViewportActive();
	const mobileVisible = isMobileViewportActive();
	const activeEl = document.activeElement;

	if (activeInputMode === "desktop" && !desktopVisible && mobileVisible) {
		activeInputMode = "mobile";
		mobileInteractionActive = true;
		desktopInteractionActive = false;
		void searchController?.syncCurrentKeyword();
		syncPanelVisibility(false, false);
		return;
	}

	if (
		activeInputMode === "mobile" &&
		!mobileVisible &&
		desktopVisible &&
		activeEl !== mobileInputEl
	) {
		activeInputMode = "desktop";
		desktopInteractionActive = true;
		mobileInteractionActive = false;
		void searchController?.syncCurrentKeyword();
		syncPanelVisibility(true, false);
	}
};

const handleMobileBlur = (): void => {
	mobileInteractionActive = false;
};

const handleRetry = (): void => {
	const activeEl =
		typeof document !== "undefined" ? document.activeElement : null;
	const desktopVisible = isDesktopViewportActive();
	const mobileVisible = isMobileViewportActive();
	const nextMode: "desktop" | "mobile" =
		mobileInputEl && activeEl === mobileInputEl
			? "mobile"
			: desktopInputEl && activeEl === desktopInputEl
				? "desktop"
				: desktopVisible && !mobileVisible
					? "desktop"
					: mobileVisible && !desktopVisible
						? "mobile"
						: activeInputMode === "desktop" && desktopVisible
							? "desktop"
							: "mobile";
	const desktopMode = nextMode === "desktop";
	activeInputMode = nextMode;
	desktopInteractionActive = desktopMode;
	mobileInteractionActive = !desktopMode;
	document
		.getElementById("search-panel")
		?.classList.remove("float-panel-closed");
	void searchController?.retry();
	if (!getActiveKeyword().trim()) {
		void searchController?.syncCurrentKeyword();
	}
	syncPanelVisibility(desktopMode, true);
};

const clearClosePanelTimer = (): void => {
	if (closePanelTimer !== null) {
		clearTimeout(closePanelTimer);
		closePanelTimer = null;
	}
};

const cancelPendingSearch = (): void => {
	desktopInteractionActive = false;
	mobileInteractionActive = false;
	searchController?.cancelPending();
};

const closeSearchPanel = (): void => {
	clearClosePanelTimer();
	desktopInteractionActive = false;
	mobileInteractionActive = false;
	document.getElementById("search-panel")?.classList.add("float-panel-closed");
	keywordDesktop = "";
	keywordMobile = "";
	searchController?.reset();
	result = [];
	resultKeyword = "";
	isSearching = false;
	hasPendingQuery = false;
	isRetrying = false;
	searchError = false;
};

const scheduleCloseSearchPanel = (): void => {
	clearClosePanelTimer();
	closePanelTimer = setTimeout(() => {
		closePanelTimer = null;
		closeSearchPanel();
	}, 0);
};

const handleResultClick = (event: MouseEvent, url: string): void => {
	// 保留修饰键（Ctrl/Cmd/Shift/Alt）与中键新开标签页原生行为
	if (
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey ||
		event.button !== 0
	) {
		return;
	}
	// Swup 4 就绪时放行 <a> 冒泡由 document 委托接管，并延后 0ms 收起结果面板以免提前销毁 <a> 打断拦截
	if (typeof window !== "undefined" && window.swup) {
		scheduleCloseSearchPanel();
		return;
	}
	event.preventDefault();
	scheduleCloseSearchPanel();
	navigateToPage(url);
};

// --- Core Search Logic ---
const search = async (keyword: string, isDesktop: boolean): Promise<void> => {
	activeInputMode = isDesktop ? "desktop" : "mobile";
	desktopInteractionActive = isDesktop;
	mobileInteractionActive = !isDesktop;
	if (!keyword.trim()) {
		searchController?.scheduleSearch("");
		syncPanelVisibility(isDesktop, true);
		return;
	}
	searchController?.scheduleSearch(keyword);
	syncPanelVisibility(isDesktop, true);
};

// --- Initialization onMount ---
onMount(() => {
	const client = getSharedPagefindClient();
	const applySnapshot = (snapshot: PagefindSearchSnapshot): void => {
		loadStatus = snapshot.loadStatus;
		isSearching = snapshot.isSearching;
		hasPendingQuery = snapshot.hasPendingQuery;
		isRetrying = snapshot.isRetrying;
		result = snapshot.results;
		resultKeyword = snapshot.resultKeyword;
		searchError = snapshot.searchError;
		syncPanelVisibility(undefined, false);
	};

	const controller = createPagefindSearchController({
		client,
		getKeyword: getActiveKeyword,
		getActiveSource: () => activeInputMode,
		executeSearch: async (keyword: string): Promise<SearchResult[]> => {
			if (import.meta.env.DEV) {
				return fakeResult;
			}
			return client.search(keyword);
		},
		debounceMs: 300,
		onStateChange: applySnapshot,
	});
	searchController = controller;
	applySnapshot(controller.getState());

	if (import.meta.env.DEV) {
		console.log("Pagefind mock enabled in development mode.");
	}

	const panel = document.getElementById("search-panel");
	panel?.addEventListener(FLOATING_PANEL_OPEN_EVENT, handlePanelOpen);
	panel?.addEventListener(FLOATING_PANEL_CLOSE_EVENT, cancelPendingSearch);
	document.addEventListener("swup:content:replace", closeSearchPanel);
	window.addEventListener("resize", handleViewportBreakpointSync, {
		passive: true,
	});

	return () => {
		panel?.removeEventListener(FLOATING_PANEL_OPEN_EVENT, handlePanelOpen);
		panel?.removeEventListener(FLOATING_PANEL_CLOSE_EVENT, cancelPendingSearch);
		document.removeEventListener("swup:content:replace", closeSearchPanel);
		window.removeEventListener("resize", handleViewportBreakpointSync);
		clearClosePanelTimer();
		controller.dispose();
		if (searchController === controller) {
			searchController = null;
		}
	};
});
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex transition-all items-center h-11 mr-2 rounded-lg
      bg-black/4 hover:bg-black/6 focus-within:bg-black/6
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <Icon icon="material-symbols:search"
          class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-30"></Icon>
    <input bind:this={desktopInputEl} id="search-input-desktop" placeholder="{i18n(I18nKey.search)}" bind:value={keywordDesktop}
           aria-controls="search-panel" data-floating-panel-no-expanded
           data-clarity-mask="true"
           on:focus={handleDesktopFocus}
           on:blur={handleDesktopBlur}
           on:input={(e) => {
               activeInputMode = "desktop";
               desktopInteractionActive = true;
               mobileInteractionActive = false;
               keywordDesktop = e.currentTarget.value;
               void search(e.currentTarget.value, true);
           }}
           class="transition-all pl-10 text-sm bg-transparent outline-0
         h-full w-40 active:w-60 focus:w-60 text-50"
    >
</div>

<!-- toggle btn for phone/tablet view -->
<button on:click={togglePanel} aria-label="Search Panel" aria-controls="search-panel" aria-expanded="false" id="search-switch"
		class="btn-plain scale-animation lg:hidden! rounded-lg w-11 h-11 active:scale-90">
    <Icon icon="material-symbols:search" class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div id="search-panel" class="float-panel float-panel-closed search-panel absolute md:w-120
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2"
     data-floating-panel data-floating-panel-trigger="search-switch search-input-desktop" inert aria-hidden="true">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/4 hover:bg-black/6 focus-within:bg-black/6
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon="material-symbols:search"
              class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-30"></Icon>
        <input bind:this={mobileInputEl} placeholder={i18n(I18nKey.search)} bind:value={keywordMobile}
               data-clarity-mask="true"
               on:focus={handleMobileFocus}
               on:blur={handleMobileBlur}
               on:input={(e) => {
                   activeInputMode = "mobile";
                   mobileInteractionActive = true;
                   desktopInteractionActive = false;
                   keywordMobile = e.currentTarget.value;
                   void search(e.currentTarget.value, false);
               }}
               class="pl-10 absolute inset-0 text-sm bg-transparent outline-0
               focus:w-60 text-50"
        >
    </div>

    <!-- search results -->
    {#if loadStatus === "error" || searchError}
        <div role="alert" class="transition first-of-type:mt-2 lg:first-of-type:mt-0 flex items-center justify-between gap-3 rounded-xl text-sm px-3 py-2.5 text-75">
            <span>{loadStatus === "error" ? "搜索索引加载失败，请重试" : "搜索请求失败，请重试"}</span>
            <button
                type="button"
                on:click={handleRetry}
                class="btn-regular px-3 py-1 rounded-lg text-xs font-medium shrink-0 cursor-pointer"
            >
                重试
            </button>
        </div>
    {:else if isSearching || (loadStatus === "loading" && (isRetrying || Boolean(activeKeyword.trim())))}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchLoading)}
        </div>
    {:else if visibleResults.length > 0}
        {#each visibleResults.slice(0, 5) as item}
            <a href={item.url}
               on:click={(e) => handleResultClick(e, item.url)}
               class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
           rounded-xl text-lg px-3 py-2 hover:bg-(--btn-plain-bg-hover) active:bg-(--btn-plain-bg-active)">
                <div class="transition text-90 inline-flex font-bold group-hover:text-(--primary)">
                    {@html item.meta.title}
                    <Icon icon="fa7-solid:chevron-right"
                          class="transition text-[0.75rem] translate-x-1 my-auto text-(--primary)"></Icon>
                </div>
                {#if item.excerpt.includes('<mark>')}
                    <div class="transition text-sm text-50" style="display: flex; align-items: flex-start; margin-top: 0.1rem">
                        <div>
                            {@html item.excerpt}
                        </div>
                    </div>
                {/if}

                {#if item.content && item.content.includes('<mark>')}
                    <div class="transition text-sm text-30" style="display: flex; align-items: flex-start; margin-top: 0.1rem">
                        <span style="display: inline-block; background-color: var(--btn-plain-bg-active); color: var(--primary); padding: 0.1em 0.4em; border-radius: 5px; font-size: 0.75em; font-weight: 600; margin-right: 0.5em; shrink: 0;">
                            {i18n(I18nKey.searchContent)}
                        </span>
                        <div>
                            {@html item.content}
                        </div>
                    </div>
                {/if}
            </a>
        {/each}
        {#if visibleResults.length > 5}
            <a href={getSearchUrl(activeKeyword)}
               on:click={(e) => handleResultClick(e, getSearchUrl(activeKeyword))}
               class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block rounded-xl text-lg px-3 py-2 hover:bg-(--btn-plain-bg-hover) active:bg-(--btn-plain-bg-active) text-(--primary) font-bold text-center">
                <span class="inline-flex items-center">
                    {i18n(I18nKey.searchViewMore).replace('{count}', (visibleResults.length - 5).toString())}
                    <Icon icon="fa7-solid:arrow-right" class="transition text-[0.75rem] ml-1"></Icon>
                </span>
            </a>
        {/if}
    {:else if activeKeyword.trim() && resultKeyword === activeKeyword.trim()}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchNoResults)}
        </div>
    {:else if activeKeyword.trim()}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchLoading)}
        </div>
    {:else}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchTypeSomething)}
        </div>
    {/if}
</div>

<style>
    input:focus {
        outline: 0;
    }

    .search-panel {
        max-height: calc(100vh - 100px);
        overflow-y: auto;
    }
</style>
