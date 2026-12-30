<script lang="ts">
import { flushSync, onMount, untrack } from "svelte";
import type { HomePageData, HomeThemeComponent } from "./contract";
import MacaronJournalHome from "./macaron/MacaronJournalHome.svelte";
import {
	DEFAULT_HOME_THEME,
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

// 首页启动即向常驻壳层仓库注水，使 Swup 外 Hero/导航/左右侧栏/页脚零请求立即就绪
hydrateShellData(untrack(() => data));

// 默认家族主题预注册以保证首屏零白屏 SSR；同家族衍生皮肤（如 macaron-v01）共享此主体并仅按需加载皮肤包
registerPreloadedThemeComponent("macaron-journal", MacaronJournalHome);

let ActiveComponent = $state<HomeThemeComponent | null>(MacaronJournalHome);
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
	if (meta.mode !== "custom-svelte") {
		// 切回原版流萤时立即卸载自定义主题，释放全部事件监听、定时器、observer 与 DOM
		commitComponentAndRuntime(null, syncFlush);
		return;
	}

	const needsAsyncSkin = Boolean(meta.skinLoader && !getCachedThemeSkin(id));
	const cachedComp = getCachedThemeComponent(id);

	// 快速同步路径：主体与皮肤均已预热就绪时，零 await 同步 flushSync，确保 View Transitions 新帧零空白闪烁！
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
	// 水合后按本地真实偏好同步（若用户偏好草莓则立即拉取草莓皮肤包；偏好原版则立即卸载）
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