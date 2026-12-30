<script lang="ts">
import { type Component, flushSync, onMount, untrack } from "svelte";
import {
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	type HomeThemeId,
	type ThemeFamilyId,
} from "./registry";
import { isCustomThemeRoute } from "./routes";
import { getStoredHomeTheme } from "./state";

/**
 * 全站通用的子页面轨道 2（专属定制视图）多主题宿主
 *
 * 核心安全保障（彻底杜绝多主题子页白屏）：
 * 1. 支持按精确 `themeId` → `family`（如 "macaron" 同时服务基线手账、草莓蕾丝及未来同族皮肤）匹配视图；
 * 2. 只有当目标视图真正命中并成功加载挂载后，才在宿主节点写入 `data-subpage-override="active"` 来隐藏
 *    兄弟节点 `.classic-theme-fallback`；
 * 3. 若未来新增的异构主题尚未给该页写轨道 2 视图，原版单源内容（叠加轨道 1 皮肤）自动保持可见，永不白屏！
 */
// biome-ignore lint/suspicious/noExplicitAny: 通用宿主需适配任意 props 结构的子页面组件
type AnyPageComponent = Component<any>;
type ViewLoader = () => Promise<{ default: AnyPageComponent }>;

interface Props {
	/** 推荐：按主题 ID 或家族 ID（如 "macaron"）映射异步视图加载器 */
	views?: Partial<Record<ThemeFamilyId | HomeThemeId, ViewLoader>>;
	/** 兼容旧版：限定单个主题 ID 或家族 ID（默认匹配整个 "macaron" 家族） */
	themeId?: HomeThemeId | ThemeFamilyId;
	/** 兼容旧版：同步预传入的目标页面组件 */
	component?: AnyPageComponent;
	/** 兼容旧版：单个异步拆包加载器 */
	loader?: ViewLoader;
	/** 透传给目标子页面组件的 props 对象 */
	componentProps?: Record<string, unknown>;
	/** 调试与日志标识（如 "projects"、"friends"） */
	pageId?: string;
}

let {
	views,
	themeId = "macaron",
	component,
	loader,
	componentProps = {},
	pageId = "page",
}: Props = $props();

const loadedCache = new Map<string, AnyPageComponent>();

let hostEl: HTMLDivElement | null = $state(null);
let ActiveComponent = $state<AnyPageComponent | null>(
	untrack(() => component ?? null),
);
let shouldMount = $state(false);
let activeRequestId = 0;

$effect(() => {
	const island = hostEl?.closest("astro-island");
	if (!island) return;
	const active = shouldMount && Boolean(ActiveComponent);
	if (active) {
		island.setAttribute("data-subpage-override", "active");
	} else {
		island.removeAttribute("data-subpage-override");
	}
	return () => {
		island.removeAttribute("data-subpage-override");
	};
});

function resolveTarget(
	nextThemeId: HomeThemeId,
): { key: string; syncComp?: AnyPageComponent; load?: ViewLoader } | null {
	const meta = getHomeThemeMeta(nextThemeId);
	if (meta.mode !== "custom-svelte") return null;

	// 1. 新版 views 映射：优先精确 themeId，其次按 family 匹配（一次覆盖全部同族皮肤）
	if (views) {
		const exactLoader = views[nextThemeId];
		if (exactLoader) return { key: nextThemeId, load: exactLoader };
		const familyLoader = views[meta.family];
		if (familyLoader) return { key: meta.family, load: familyLoader };
		return null;
	}

	// 2. 兼容旧版单 component/loader 用法（同时支持传 themeId 或 family）
	const matchedLegacy = nextThemeId === themeId || meta.family === themeId;
	if (!matchedLegacy) return null;

	if (component) return { key: `sync:${themeId}`, syncComp: component };
	if (loader) return { key: `loader:${themeId}`, load: loader };
	return null;
}

async function syncActiveState(nextThemeId: HomeThemeId, syncFlush = false) {
	const reqId = ++activeRequestId;
	const onAdaptedRoute =
		typeof window === "undefined"
			? true
			: isCustomThemeRoute(window.location.pathname);

	const target = onAdaptedRoute ? resolveTarget(nextThemeId) : null;

	if (!target) {
		const commitOff = () => {
			shouldMount = false;
			ActiveComponent = null;
		};
		if (syncFlush) {
			flushSync(commitOff);
		} else {
			commitOff();
		}
		return;
	}

	let resolvedComp: AnyPageComponent | null =
		target.syncComp ?? loadedCache.get(target.key) ?? null;

	if (!resolvedComp && target.load) {
		try {
			const mod = await target.load();
			if (reqId !== activeRequestId) return;
			resolvedComp = mod.default;
			loadedCache.set(target.key, resolvedComp);
		} catch (err) {
			console.error(`[ThemePageHost:${pageId}] Failed to load view:`, err);
			if (reqId === activeRequestId) {
				shouldMount = false;
				ActiveComponent = null;
			}
			return;
		}
	}

	if (reqId !== activeRequestId || !resolvedComp) return;

	const commitOn = () => {
		ActiveComponent = resolvedComp;
		shouldMount = true;
	};
	if (syncFlush) {
		flushSync(commitOn);
	} else {
		commitOn();
	}
}

onMount(() => {
	void syncActiveState(getStoredHomeTheme(), false);

	const onThemeChange = (e: Event) => {
		const detail = (e as CustomEvent<{ themeId?: HomeThemeId }>).detail;
		const nextId = detail?.themeId ?? getStoredHomeTheme();
		void syncActiveState(nextId, true);
	};

	const onSwupReplace = () => {
		void syncActiveState(getStoredHomeTheme(), false);
	};

	window.addEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	document.addEventListener("swup:content:replace", onSwupReplace);
	return () => {
		activeRequestId += 1;
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
		document.removeEventListener("swup:content:replace", onSwupReplace);
	};
});
</script>

<div
	bind:this={hostEl}
	class="theme-page-host"
	data-page-id={pageId}
	data-subpage-override={shouldMount && ActiveComponent ? "active" : undefined}
>
	{#if shouldMount && ActiveComponent}
		<ActiveComponent {...componentProps} />
	{/if}
</div>