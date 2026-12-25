<script lang="ts">
import { type Component, flushSync, onMount, untrack } from "svelte";
import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	type HomeThemeId,
} from "./registry";
import { isCustomThemeRoute } from "./routes";
import { getStoredHomeTheme } from "./state";

/**
 * 全站通用的子页面双主题挂载宿主
 *
 * 解决未来每个子页面（/projects/、/posts/*、/archive/、/friends/、/gallery/ 等）
 * 重复编写「监听 HOME_THEME_CHANGE_EVENT + 按路由门控 + flushSync 卸载释放资源」样板代码的问题。
 *
 * 接入方式：
 * 1. 在 `routes.ts` 登记该页面路由；
 * 2. 在对应 `.astro` 页面中挂载 `<ThemePageHost client:load component={MacaronXxxPage} componentProps={{ data: shellData, ... }} />`
 *    （亦支持仅传 `loader` 按需懒拆包）；
 * 3. 原版流萤页面内容包在 `<div class="classic-theme-fallback">...</div>` 中，即自动实现双主题零冲突秒切。
 */
// biome-ignore lint/suspicious/noExplicitAny: 通用宿主需适配任意 props 结构的子页面组件
type AnyPageComponent = Component<any>;

interface Props {
	/** 归属的自定义主题 ID（默认 "macaron-journal"） */
	themeId?: HomeThemeId;
	/** 同步预传入的目标页面组件（适合首屏零白屏 SSR） */
	component?: AnyPageComponent;
	/** 可选异步拆包加载器（仅在用户激活该主题时拉取 chunk） */
	loader?: () => Promise<{ default: AnyPageComponent }>;
	/** 透传给目标手账页面组件的 props 对象 */
	componentProps?: Record<string, unknown>;
	/** 调试与日志标识（如 "projects"、"post-detail"） */
	pageId?: string;
}

let {
	themeId = DEFAULT_HOME_THEME,
	component,
	loader,
	componentProps = {},
	pageId = "page",
}: Props = $props();

let loadedComponent = $state<AnyPageComponent | null>(
	untrack(() => component ?? null),
);
let shouldMount = $state(untrack(() => Boolean(component)));

async function syncActiveState(nextThemeId: HomeThemeId, syncFlush = false) {
	const meta = getHomeThemeMeta(nextThemeId);
	const onAdaptedRoute =
		typeof window === "undefined"
			? true
			: isCustomThemeRoute(window.location.pathname);
	const nextActive =
		meta.mode === "custom-svelte" && nextThemeId === themeId && onAdaptedRoute;

	if (!nextActive) {
		if (syncFlush) {
			flushSync(() => {
				shouldMount = false;
			});
		} else {
			shouldMount = false;
		}
		return;
	}

	if (!loadedComponent && loader) {
		try {
			const mod = await loader();
			loadedComponent = mod.default;
		} catch (err) {
			console.error(`[ThemePageHost:${pageId}] Failed to load component:`, err);
			return;
		}
	}

	if (syncFlush) {
		flushSync(() => {
			shouldMount = true;
		});
	} else {
		shouldMount = true;
	}
}

onMount(() => {
	void syncActiveState(getStoredHomeTheme(), false);

	const onThemeChange = (e: Event) => {
		const detail = (e as CustomEvent<{ themeId?: HomeThemeId }>).detail;
		const nextId = detail?.themeId ?? getStoredHomeTheme();
		void syncActiveState(nextId, true);
	};

	window.addEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	return () => {
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	};
});
</script>

{#if shouldMount && loadedComponent}
	{@const ActivePage = loadedComponent}
	<ActivePage {...componentProps} />
{/if}
