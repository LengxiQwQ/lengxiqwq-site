<script lang="ts">
import { flushSync, onMount } from "svelte";
import type { HomePageData, HomeThemeComponent } from "./contract";
import MacaronJournalHome from "./macaron/MacaronJournalHome.svelte";
import {
	DEFAULT_HOME_THEME,
	getCachedThemeComponent,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	type HomeThemeId,
	loadThemeComponent,
	registerPreloadedThemeComponent,
} from "./registry";
import { getStoredHomeTheme } from "./state";

interface Props {
	data: HomePageData;
}

let { data }: Props = $props();

// 默认主题预注册以保证首屏零白屏 SSR；未来新增的第 3、4、5 套主题均走 registry.loader 按需拆包
registerPreloadedThemeComponent("macaron-journal", MacaronJournalHome);

let activeThemeId = $state<HomeThemeId>(DEFAULT_HOME_THEME);
let ActiveComponent = $state<HomeThemeComponent | null>(MacaronJournalHome);

async function activateTheme(id: HomeThemeId, syncFlush = false) {
	activeThemeId = id;
	const meta = getHomeThemeMeta(id);
	if (meta.mode !== "custom-svelte") {
		// 切回原版流萤时立即卸载自定义主题，释放全部事件监听、定时器、observer 与 DOM
		if (syncFlush) {
			flushSync(() => {
				ActiveComponent = null;
			});
		} else {
			ActiveComponent = null;
		}
		return;
	}

	const cached = getCachedThemeComponent(id);
	if (cached) {
		if (syncFlush) {
			flushSync(() => {
				ActiveComponent = cached;
			});
		} else {
			ActiveComponent = cached;
		}
		return;
	}

	const loaded = await loadThemeComponent(id);
	if (activeThemeId === id) {
		ActiveComponent = loaded;
	}
}

onMount(() => {
	// 水合后按本地真实偏好同步（若用户偏好原版流萤则立即卸载默认主题）
	void activateTheme(getStoredHomeTheme(), false);

	const onThemeChange = (e: Event) => {
		const detail = (e as CustomEvent<{ themeId?: HomeThemeId }>).detail;
		const nextId = detail?.themeId ?? getStoredHomeTheme();
		void activateTheme(nextId, true);
	};

	window.addEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	return () => {
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	};
});
</script>

{#if ActiveComponent}
	<ActiveComponent {data} />
{/if}
