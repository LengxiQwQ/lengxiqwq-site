<script lang="ts">
import { flushSync, onMount, untrack } from "svelte";
import type { HomePageData, HomeThemeComponent } from "./contract";
import MacaronJournalHome from "./macaron/MacaronJournalHome.svelte";
import {
	getCachedThemeComponent,
	getCachedThemeSkin,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	type HomeThemeId,
	loadThemeComponent,
	loadThemeSkin,
	registerPreloadedThemeComponent,
} from "./registry";
import { hydrateShellData } from "./services/shellDataStore.svelte";
import { syncThemeRuntimeFromEnvironment } from "./services/themeRuntime.svelte";
import { getStoredHomeTheme, type ThemeChangeEventDetail } from "./state";

interface Props {
	data: HomePageData;
}

let { data }: Props = $props();

// 首页启动即向常驻壳层仓库注水，使 Swup 外常驻区域零请求立即就绪
hydrateShellData(untrack(() => data));

// 默认家族首页组件预注册，保障首屏零白屏 SSR
registerPreloadedThemeComponent("macaron-journal", MacaronJournalHome);

let ActiveComponent = $state.raw<HomeThemeComponent | null>(MacaronJournalHome);
let activateRequestId = 0;

function commitComponentAndRuntime(
	comp: HomeThemeComponent | null,
	syncFlush: boolean,
) {
	const apply = () => {
		if (ActiveComponent !== comp) {
			ActiveComponent = comp;
		}
		syncThemeRuntimeFromEnvironment();
	};
	if (syncFlush) {
		flushSync(apply);
	} else {
		apply();
	}
}

async function activateTheme(id: HomeThemeId, syncFlush = false) {
	const reqId = ++activateRequestId;
	const meta = getHomeThemeMeta(id);
	// 按家族定义 `hasCustomHomeFeed` 独立决定首页主体，不再用单一常驻布尔捆绑
	if (!meta.hasCustomHomeFeed) {
		commitComponentAndRuntime(null, syncFlush);
		return;
	}

	const needsAsyncSkin = Boolean(meta.skinLoader && !getCachedThemeSkin(id));
	const cachedComp = getCachedThemeComponent(id);

	if (cachedComp && !needsAsyncSkin) {
		commitComponentAndRuntime(cachedComp, syncFlush);
		return;
	}

	if (needsAsyncSkin) {
		await loadThemeSkin(id);
		if (reqId !== activateRequestId) return;
	}

	const resolvedComp = cachedComp ?? (await loadThemeComponent(id));
	if (reqId !== activateRequestId) return;

	commitComponentAndRuntime(resolvedComp, syncFlush);
}

onMount(() => {
	void activateTheme(getStoredHomeTheme(), false);

	const onThemeChange = (e: Event) => {
		const detail = (e as CustomEvent<ThemeChangeEventDetail>).detail;
		const nextId = detail?.themeId ?? getStoredHomeTheme();
		void activateTheme(nextId, true);
	};

	window.addEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	return () => {
		activateRequestId += 1;
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	};
});
</script>

{#if ActiveComponent}
	<ActiveComponent {data} />
{/if}
