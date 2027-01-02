import type {
	PageDescriptor,
	SiteActions,
	SiteActionTriggerOptions,
	SiteThemeSwitchResult,
	SiteThemeSwitchStatus,
	SiteWallpaperSelectResult,
	ThemeDeclaration,
	ThemeId,
} from "@/themes/contracts";
import {
	DEFAULT_PUBLIC_THEME_ID,
	getThemeCatalog,
	SITE_THEME_WALLPAPER_MAP_KEY,
} from "@/themes/registry";
import { resolveWallpaperSelectionAction } from "@/themes/wallpaperBinding";
import { getRuntimeSiteWallpaperAssets } from "@/themes/wallpaperCatalog";
import { pauseSiteMusic } from "./audioCoordinator";
import {
	createInertRefCounter,
	createModalLayerCoordinator,
	hasActiveBlockingModal,
	type InertRefCounter,
	type ModalLayerCoordinator,
	type ModalLayerHandle,
	type ModalLayerRole,
	type ModalStackEntry,
	type OverlayLockHandle,
} from "./overlayCoordinator";
import { resolvePageDescriptor } from "./pageDescriptor";
import {
	beginSelectionIntent,
	commitThemeWallpaperPreference,
	getCommittedThemeId,
	getCommittedWallpaperId,
	isRealBrowserRuntime,
} from "./selectionStore";
import { resolveEffectiveSiteWallpaper } from "./wallpaperSelector";

export const SITE_WALLPAPER_CHANGE_EVENT: string =
	"lengxi:site-wallpaper-change";
export const SITE_COLOR_MODE_OVERLAY_EVENT: string =
	"lengxi:open-color-mode-overlay";
export const SITE_CLOSE_OVERLAYS_EVENT: string = "lengxi:close-all-overlays";
export const SITE_SETTINGS_SCOPE_EVENT: string = "lengxi:open-settings-scope";

export type {
	InertRefCounter,
	ModalLayerCoordinator,
	ModalLayerHandle,
	ModalLayerRole,
	ModalStackEntry,
	OverlayLockHandle,
};
export {
	createInertRefCounter,
	createModalLayerCoordinator,
	hasActiveBlockingModal,
};

/**
 * 宿主向纯核心注册的动作适配器契约：
 * - `src/core/siteActions.ts` 仅依赖中立契约与核心选择协调器，严禁反向导入 `src/components/`、`src/utils/` 或具体家族实现；
 * - 站点宿主（`src/layouts/siteHostAdapter.ts`）在启动期注册唯一适配器，承接所有浮层 DOM、主题状态与导航动作。
 */
export interface SiteActionHostAdapter {
	getCurrentThemeId: () => ThemeId;
	getSelectableCatalog: (
		explicitThemeId?: ThemeId,
	) => readonly ThemeDeclaration[];
	switchTheme: (
		themeId: ThemeId,
		options?: { wallpaperId?: string },
	) => Promise<SiteThemeSwitchStatus>;
	getCurrentPageDescriptor: () => PageDescriptor;
	openSearch: (opts?: SiteActionTriggerOptions) => void;
	closeSearch: () => void;
	openSettings: (
		opts?: SiteActionTriggerOptions & { scope?: "site" | "chat" },
	) => void;
	openColorModePanel: (opts?: SiteActionTriggerOptions) => void;
	openNavigationDrawer: (opts?: SiteActionTriggerOptions) => void;
	closeAllOverlays: (exceptPanelId?: string) => void;
	applyChromeInert: (inert: boolean) => void;
	syncModalIsolation?: (
		stack: readonly ModalStackEntry[],
		legacyDepth: number,
	) => void;
	navigate: (href: string) => void;
	showToast: (message: string) => void;
}

export type NavigationDrawerHandler = (
	opts?: SiteActionTriggerOptions,
) => boolean | undefined;

const GLOBAL_HOST_ADAPTER_KEY = Symbol.for("lengxi.siteActionHostAdapter.v1");
const GLOBAL_MODAL_COORDINATOR_KEY = Symbol.for(
	"lengxi.siteModalCoordinator.v2",
);
const GLOBAL_MODAL_FALLBACK_INERT_KEY = Symbol.for(
	"lengxi.siteModalFallbackInert.v1",
);
const GLOBAL_NAV_DRAWER_HANDLER_KEY = Symbol.for(
	"lengxi.siteNavDrawerHandler.v1",
);

let localHostAdapter: SiteActionHostAdapter | null = null;
let localModalCoordinator: ModalLayerCoordinator | null = null;
const localFallbackInertState: {
	adapter: SiteActionHostAdapter | null;
	inert: boolean;
} = { adapter: null, inert: false };
let localNavDrawerHandler: NavigationDrawerHandler | null = null;

function getFallbackInertState(): {
	adapter: SiteActionHostAdapter | null;
	inert: boolean;
} {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			{ adapter: SiteActionHostAdapter | null; inert: boolean } | undefined
		>;
		if (!g[GLOBAL_MODAL_FALLBACK_INERT_KEY]) {
			g[GLOBAL_MODAL_FALLBACK_INERT_KEY] = { adapter: null, inert: false };
		}
		return g[GLOBAL_MODAL_FALLBACK_INERT_KEY];
	}
	return localFallbackInertState;
}

function resetFallbackInertState(): void {
	const state = getFallbackInertState();
	state.adapter = null;
	state.inert = false;
}

export function getNavigationDrawerHandler(): NavigationDrawerHandler | null {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			NavigationDrawerHandler | null | undefined
		>;
		return g[GLOBAL_NAV_DRAWER_HANDLER_KEY] ?? null;
	}
	return localNavDrawerHandler;
}

/**
 * 注册当前活跃家族的导航抽屉处理器（如 MacaronNavbar 水合后接管手机/平板抽屉）：
 * - 浏览器端仅读写 globalThis[Symbol.for(...)] 单一真源，绝不回落局部副本复活旧岛僵尸处理器；
 * - 返回幂等反注册函数；未注册或卸载后，宿主 `openNavigationDrawer()` 自动平滑回退至流萤 `#nav-menu-panel`。
 */
export function registerNavigationDrawerHandler(
	handler: NavigationDrawerHandler | null,
): () => void {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			NavigationDrawerHandler | null | undefined
		>;
		g[GLOBAL_NAV_DRAWER_HANDLER_KEY] = handler;
	} else {
		localNavDrawerHandler = handler;
	}
	let cleaned = false;
	return () => {
		if (cleaned) return;
		cleaned = true;
		if (isRealBrowserRuntime()) {
			const g = globalThis as unknown as Record<
				symbol,
				NavigationDrawerHandler | null | undefined
			>;
			if (g[GLOBAL_NAV_DRAWER_HANDLER_KEY] === handler) {
				g[GLOBAL_NAV_DRAWER_HANDLER_KEY] = null;
			}
		} else if (localNavDrawerHandler === handler) {
			localNavDrawerHandler = null;
		}
	};
}

export function getSiteActionHostAdapter(): SiteActionHostAdapter | null {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			SiteActionHostAdapter | null | undefined
		>;
		return g[GLOBAL_HOST_ADAPTER_KEY] ?? null;
	}
	return localHostAdapter;
}

/** 由站点宿主（或单测）注册唯一站点动作执行适配器，返回幂等卸载函数 */
export function registerSiteActionHostAdapter(
	adapter: SiteActionHostAdapter | null,
): () => void {
	resetFallbackInertState();
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			SiteActionHostAdapter | null | undefined
		>;
		g[GLOBAL_HOST_ADAPTER_KEY] = adapter;
	} else {
		localHostAdapter = adapter;
	}
	let cleaned = false;
	return () => {
		if (cleaned) return;
		cleaned = true;
		if (isRealBrowserRuntime()) {
			const g = globalThis as unknown as Record<
				symbol,
				SiteActionHostAdapter | null | undefined
			>;
			if (g[GLOBAL_HOST_ADAPTER_KEY] === adapter) {
				g[GLOBAL_HOST_ADAPTER_KEY] = null;
				resetFallbackInertState();
			}
		} else if (localHostAdapter === adapter) {
			localHostAdapter = null;
			resetFallbackInertState();
		}
	};
}

function getModalCoordinator(): ModalLayerCoordinator {
	const onChange = (stack: readonly ModalStackEntry[], legacyDepth: number) => {
		const adapter = getSiteActionHostAdapter();
		if (!adapter) return;
		if (adapter.syncModalIsolation) {
			resetFallbackInertState();
			adapter.syncModalIsolation(stack, legacyDepth);
			return;
		}
		// P1-2：无 syncModalIsolation 时严格沿用原 0 ↔ >0 边沿跃迁契约，兼容既有单测与调用方
		const nextInert = stack.length + legacyDepth > 0;
		const fb = getFallbackInertState();
		if (fb.adapter !== adapter) {
			fb.adapter = adapter;
			fb.inert = false;
		}
		if (fb.inert === nextInert) return;
		fb.inert = nextInert;
		adapter.applyChromeInert(nextInert);
	};
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			ModalLayerCoordinator | undefined
		>;
		if (!g[GLOBAL_MODAL_COORDINATOR_KEY]) {
			g[GLOBAL_MODAL_COORDINATOR_KEY] = createModalLayerCoordinator(onChange);
		}
		return g[GLOBAL_MODAL_COORDINATOR_KEY];
	}
	if (!localModalCoordinator) {
		localModalCoordinator = createModalLayerCoordinator(onChange);
	}
	return localModalCoordinator;
}

/** 获取带抽象语义层角色的全站模态隔离句柄（与 acquireSiteChromeInertHandle 共用唯一真源） */
export function acquireSiteModalHandle(
	owner = "site-modal",
	role: ModalLayerRole = "site-overlay",
	panelEl: HTMLElement | null = null,
): ModalLayerHandle {
	return getModalCoordinator().acquireHandle(owner, role, panelEl);
}

export function isTopSiteModalHandle(handleId: number): boolean {
	return getModalCoordinator().isTopHandle(handleId);
}

export function reclaimDisconnectedSiteModalHandles(
	predicate?: (entry: ModalStackEntry) => boolean,
): number {
	return getModalCoordinator().reclaimDisconnectedHandles(predicate);
}

/** 获取独立幂等句柄式站点常驻外壳 inert 锁（同一 owner 多层并发模态互不干扰、重复释放安全空操作） */
export function acquireSiteChromeInertHandle(
	owner = "site-modal",
	panelEl: HTMLElement | null = null,
): OverlayLockHandle {
	return acquireSiteModalHandle(owner, "workspace-modal", panelEl);
}

export function getSiteChromeInertCount(): number {
	return getModalCoordinator().count;
}

/** 统一设置站点常驻外壳与主区域的 inert 状态（带引用计数，具体区域由宿主适配器掌管） */
export function setSiteChromeInert(inert: boolean): void {
	const coordinator = getModalCoordinator();
	if (inert) {
		coordinator.acquireLegacyDepth();
	} else {
		coordinator.releaseLegacyDepth();
	}
}

export function resetSiteChromeInert(): void {
	getModalCoordinator().reset();
	resetFallbackInertState();
}

/** 读取各主题在多对多壁纸模式下持久化的选中壁纸映射 */
export function readThemeWallpaperPreferenceMap(): Record<string, string> {
	if (!isRealBrowserRuntime()) return {};
	try {
		const raw = window.localStorage.getItem(SITE_THEME_WALLPAPER_MAP_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return {};
		}
		const out: Record<string, string> = {};
		for (const [k, v] of Object.entries(parsed)) {
			if (typeof v === "string" && v.trim()) {
				out[k] = v.trim();
			}
		}
		return out;
	} catch {
		return {};
	}
}

export function saveThemeWallpaperPreference(
	themeId: ThemeId,
	wallpaperId: string,
): void {
	commitThemeWallpaperPreference(themeId, wallpaperId);
}

export function getPreferredWallpaperIdForTheme(
	themeId: ThemeId,
): string | null {
	const committed = getCommittedWallpaperId(themeId);
	if (committed) return committed;
	const adapter = getSiteActionHostAdapter();
	if (!adapter && isRealBrowserRuntime()) {
		const resolver = (
			window as Window & {
				__lengxiResolveEffectiveWallpaper?: (
					id?: string,
				) => { wallpaperId?: string | null } | null;
			}
		).__lengxiResolveEffectiveWallpaper;
		const headResolved = resolver?.(themeId);
		if (headResolved?.wallpaperId) {
			return headResolved.wallpaperId;
		}
	}
	const map = readThemeWallpaperPreferenceMap();
	const catalog = adapter
		? adapter.getSelectableCatalog(themeId)
		: getThemeCatalog();
	const resolved = resolveEffectiveSiteWallpaper({
		themeId,
		device: "desktop",
		catalog,
		assets: getRuntimeSiteWallpaperAssets(),
		preferredMap: map,
	});
	return resolved.wallpaperId ?? null;
}

/** 关闭全部互斥的全站浮层面板（不触碰聊天室内部独立模态框） */
export function closeAllSiteOverlays(exceptPanelId?: string): void {
	getSiteActionHostAdapter()?.closeAllOverlays(exceptPanelId);
}

/** 统一主题切换动作：保留完整状态结果（switched / unchanged / cancelled / failed），无需调用方绕开核心 */
export async function selectSiteTheme(
	themeId: ThemeId,
): Promise<SiteThemeSwitchResult> {
	const adapter = getSiteActionHostAdapter();
	if (!adapter) {
		return { ok: false, status: "failed", themeId };
	}
	const status = await adapter.switchTheme(themeId);
	return {
		ok: status === "switched" || status === "unchanged",
		status,
		themeId,
	};
}

/**
 * 统一站点壁纸选图动作（支持灵活 M:N 配置并返回完整结构化结果）：
 * - 若选中的壁纸在当前主题的可选列表内 → 递增共享意图序号并原地更新当前主题壁纸；
 * - 若属于唯一其他主题 → 经宿主原子切换至该主题并同提交落位壁纸（零中间态）；
 * - 若被多个其他主题共享 → 由调用方通过 explicitThemeId 指定，未指定时不臆测并返回 candidateThemeIds。
 */
export async function selectSiteWallpaper(
	wallpaperId: string,
	explicitThemeId?: ThemeId,
): Promise<SiteWallpaperSelectResult> {
	const adapter = getSiteActionHostAdapter();
	const currentThemeId =
		adapter?.getCurrentThemeId() ??
		getCommittedThemeId() ??
		DEFAULT_PUBLIC_THEME_ID;
	const catalog = adapter
		? adapter.getSelectableCatalog(explicitThemeId)
		: getThemeCatalog();

	const action = resolveWallpaperSelectionAction({
		currentThemeId,
		clickedWallpaperId: wallpaperId,
		themes: catalog,
		assets: getRuntimeSiteWallpaperAssets(),
	});

	if (action.action === "invalid") {
		return { ok: false, reason: "invalid" };
	}

	let targetThemeId: ThemeId;
	if (explicitThemeId) {
		const explicitTheme = catalog.find((item) => item.id === explicitThemeId);
		if (explicitTheme?.wallpapers.wallpaperIds.includes(action.wallpaperId)) {
			targetThemeId = explicitTheme.id;
		} else if (action.action === "ambiguous-theme-choice") {
			return {
				ok: false,
				reason: "ambiguous-theme-choice",
				wallpaperId: action.wallpaperId,
				candidateThemeIds: action.candidateThemeIds,
			};
		} else {
			targetThemeId = action.themeId;
		}
	} else if (action.action === "switch-wallpaper-in-theme") {
		targetThemeId = action.themeId;
	} else if (action.action === "switch-theme-and-wallpaper") {
		targetThemeId = action.themeId;
	} else {
		return {
			ok: false,
			reason: "ambiguous-theme-choice",
			wallpaperId: action.wallpaperId,
			candidateThemeIds: action.candidateThemeIds,
		};
	}

	if (targetThemeId !== currentThemeId) {
		if (!adapter) {
			return {
				ok: false,
				reason: "failed",
				themeId: targetThemeId,
				wallpaperId: action.wallpaperId,
			};
		}
		const status = await adapter.switchTheme(targetThemeId, {
			wallpaperId: action.wallpaperId,
		});
		if (status === "cancelled") {
			return {
				ok: false,
				reason: "cancelled",
				themeId: targetThemeId,
				wallpaperId: action.wallpaperId,
			};
		}
		if (status === "failed") {
			return {
				ok: false,
				reason: "failed",
				themeId: targetThemeId,
				wallpaperId: action.wallpaperId,
			};
		}
		return {
			ok: true,
			reason: "switched-theme-and-wallpaper",
			themeId: targetThemeId,
			wallpaperId: action.wallpaperId,
		};
	}

	// 同主题内选图：共享意图序号立即作废在途较慢的跨主题切换，单次提交壁纸偏好与事件
	beginSelectionIntent();
	saveThemeWallpaperPreference(targetThemeId, action.wallpaperId);
	if (isRealBrowserRuntime()) {
		window.dispatchEvent(
			new CustomEvent(SITE_WALLPAPER_CHANGE_EVENT, {
				detail: {
					themeId: targetThemeId,
					wallpaperId: action.wallpaperId,
					source: "wallpaper-picker",
				},
			}),
		);
	}
	return {
		ok: true,
		reason: "switched-wallpaper",
		themeId: targetThemeId,
		wallpaperId: action.wallpaperId,
	};
}

export function openSiteSearch(opts?: SiteActionTriggerOptions): void {
	getSiteActionHostAdapter()?.openSearch(opts);
}

export function closeSiteSearch(): void {
	getSiteActionHostAdapter()?.closeSearch();
}

export function openSiteSettings(
	opts?: SiteActionTriggerOptions & { scope?: "site" | "chat" },
): void {
	getSiteActionHostAdapter()?.openSettings(opts);
}

export function openColorModePanel(opts?: SiteActionTriggerOptions): void {
	getSiteActionHostAdapter()?.openColorModePanel(opts);
}

export function openSiteNavigationDrawer(
	opts?: SiteActionTriggerOptions,
): void {
	getSiteActionHostAdapter()?.openNavigationDrawer(opts);
}

export function navigateSite(href: string): void {
	if (!href) return;
	const adapter = getSiteActionHostAdapter();
	if (adapter) {
		adapter.navigate(href);
		return;
	}
	if (isRealBrowserRuntime()) {
		window.location.href = href;
	}
}

export function showSiteToast(message: string): void {
	getSiteActionHostAdapter()?.showToast(message);
}

export function getCurrentPageDescriptor(): PageDescriptor {
	const adapter = getSiteActionHostAdapter();
	if (adapter) {
		return adapter.getCurrentPageDescriptor();
	}
	if (!isRealBrowserRuntime()) {
		return resolvePageDescriptor("/");
	}
	return resolvePageDescriptor(window.location.pathname || "/");
}

/** 统一站点动作门面实例（纯核心入口，完整返回选择与选图结果，供宿主、各家族控件与聊天工作区共用） */
export const siteActions: SiteActions = {
	selectTheme: selectSiteTheme,
	selectSiteWallpaper,
	openSearch: openSiteSearch,
	closeSearch: closeSiteSearch,
	openSettings: openSiteSettings,
	openColorModePanel,
	openNavigationDrawer: openSiteNavigationDrawer,
	closeAllOverlays: closeAllSiteOverlays,
	setSiteChromeInert,
	pauseSiteMusic,
	navigate: navigateSite,
	showToast: showSiteToast,
	getCurrentPageDescriptor,
};
