import {
	getStoredHomeTheme,
	readDeclaredPageHintFromDom,
	switchHomeThemeWithStatus,
} from "@/components/home-themes/state";
import { hasActiveBlockingModal } from "@/core/overlayCoordinator";
import { resolvePageDescriptor } from "@/core/pageDescriptor";
import {
	getCommittedPathname,
	isRealBrowserRuntime,
} from "@/core/selectionStore";
import {
	getNavigationDrawerHandler,
	type NavigationDrawerHandler,
	registerNavigationDrawerHandler,
	registerSiteActionHostAdapter,
	SITE_CLOSE_OVERLAYS_EVENT,
	SITE_COLOR_MODE_OVERLAY_EVENT,
	SITE_SETTINGS_SCOPE_EVENT,
	type SiteActionHostAdapter,
} from "@/core/siteActions";
import {
	closeSiteOverlaySearch,
	openSiteOverlaySearch,
	resetDocumentScrollLocks,
	showSiteOverlayToast,
	siteOverlayState,
} from "@/core/siteOverlayState.svelte";
import type { SiteActionTriggerOptions, ThemeId } from "@/themes/contracts";
import {
	getDevExtensionDeclarations,
	isDevThemesEnabledInBrowser,
} from "@/themes/dev/runtimeRegistry";
import { getThemeCatalog } from "@/themes/registry";
import {
	closeFloatingPanel,
	guardFloatingPanelOpenThisTick,
	setFloatingPanelDynamicTrigger,
} from "@/utils/floating-panel-utils";

export type { NavigationDrawerHandler };
export { registerNavigationDrawerHandler };

const CHROME_INERT_TARGETS: readonly string[] = [
	"top-row",
	"theme-chrome-top",
	"theme-hero-top",
	"theme-rail-left",
	"theme-rail-right",
	"theme-chrome-bottom",
	"chat-page",
] as const;

const FLOATING_PANEL_IDS: readonly string[] = [
	"display-setting",
	"theme-mode-panel",
	"music-nav-panel",
	"search-panel",
	"nav-menu-panel",
] as const;

function applyChromeInertToDom(inert: boolean): void {
	if (typeof document === "undefined") return;
	for (const id of CHROME_INERT_TARGETS) {
		const el = document.getElementById(id);
		if (el) {
			el.inert = inert;
		}
	}
}

function closeAllHostOverlays(exceptPanelId?: string): void {
	if (typeof document === "undefined") return;
	for (const id of FLOATING_PANEL_IDS) {
		if (id === exceptPanelId) continue;
		const el = document.getElementById(id);
		if (
			el &&
			(!el.classList.contains("float-panel-closed") ||
				el.hasAttribute("data-floating-panel-scroll-lock"))
		) {
			closeFloatingPanel(el, { immediateUnlock: true });
		}
	}
	if (exceptPanelId !== "site-search") {
		closeSiteOverlaySearch();
	}
	if (isRealBrowserRuntime()) {
		window.dispatchEvent(
			new CustomEvent(SITE_CLOSE_OVERLAYS_EVENT, {
				detail: { exceptPanelId },
			}),
		);
		if (exceptPanelId !== "nav-menus") {
			window.dispatchEvent(new CustomEvent("mj:close-nav-menus"));
		}
		if (exceptPanelId !== "site-style-switcher") {
			window.dispatchEvent(new CustomEvent("mj:close-style-switcher"));
		}
	}
}

function toggleHostFloatingPanelById(
	panelId: string,
	opts?: SiteActionTriggerOptions,
): boolean {
	if (typeof document === "undefined") return false;
	const panel = document.getElementById(panelId);
	if (!panel) return false;
	const willOpen = panel.classList.contains("float-panel-closed");
	if (willOpen) {
		closeAllHostOverlays(panelId);
		if (opts?.triggerEl) {
			setFloatingPanelDynamicTrigger(panelId, opts.triggerEl);
		}
		guardFloatingPanelOpenThisTick(panelId);
		panel.classList.remove("float-panel-closed");
	} else {
		panel.classList.add("float-panel-closed");
	}
	return willOpen;
}

function usesHostSearchModal(): boolean {
	if (typeof document === "undefined") return false;
	const root = document.documentElement;
	return (
		root.getAttribute("data-theme-chrome") === "persistent" ||
		root.getAttribute("data-home-theme-active") === "true" ||
		root.hasAttribute("data-chat-page")
	);
}

function createBrowserHostAdapter(): SiteActionHostAdapter {
	return {
		getCurrentThemeId(): ThemeId {
			return getStoredHomeTheme();
		},

		getSelectableCatalog(explicitThemeId?: ThemeId) {
			const currentThemeId = getStoredHomeTheme();
			const devDecls = import.meta.env.DEV ? getDevExtensionDeclarations() : [];
			const includeDev =
				Boolean(import.meta.env.DEV) &&
				(isDevThemesEnabledInBrowser() ||
					devDecls.some(
						(item) => item.id === currentThemeId || item.id === explicitThemeId,
					));
			return getThemeCatalog(includeDev ? devDecls : undefined);
		},

		async switchTheme(themeId, options) {
			return switchHomeThemeWithStatus(themeId as never, options);
		},

		getCurrentPageDescriptor() {
			if (!isRealBrowserRuntime()) {
				return resolvePageDescriptor("/");
			}
			return resolvePageDescriptor(
				getCommittedPathname(),
				readDeclaredPageHintFromDom(),
			);
		},

		openSearch(opts) {
			if (typeof document === "undefined") return;
			if (usesHostSearchModal()) {
				closeAllHostOverlays("site-search");
				openSiteOverlaySearch();
				return;
			}
			const desktopInput = document.getElementById(
				"search-input-desktop",
			) as HTMLInputElement | null;
			if (desktopInput && desktopInput.offsetParent !== null) {
				desktopInput.focus();
				return;
			}
			toggleHostFloatingPanelById("search-panel", opts);
		},

		closeSearch() {
			closeSiteOverlaySearch();
			if (typeof document !== "undefined") {
				document
					.getElementById("search-panel")
					?.classList.add("float-panel-closed");
			}
		},

		openSettings(opts) {
			const panel =
				typeof document !== "undefined"
					? document.getElementById("display-setting")
					: null;
			const opened = toggleHostFloatingPanelById("display-setting", opts);
			if (opened && isRealBrowserRuntime()) {
				const resolvedScope =
					opts?.scope ??
					(document.documentElement.hasAttribute("data-chat-page")
						? "chat"
						: "site");
				if (panel) {
					panel.dataset.settingsScope = resolvedScope;
				}
				window.dispatchEvent(
					new CustomEvent(SITE_SETTINGS_SCOPE_EVENT, {
						detail: { scope: resolvedScope },
					}),
				);
			}
		},

		openColorModePanel(opts) {
			if (!isRealBrowserRuntime()) return;
			const root = document.documentElement;
			const isClassicVisible =
				root.getAttribute("data-theme-chrome") !== "persistent" &&
				root.getAttribute("data-home-theme-active") !== "true" &&
				!root.hasAttribute("data-chat-page");
			if (isClassicVisible && document.getElementById("theme-mode-panel")) {
				toggleHostFloatingPanelById("theme-mode-panel", opts);
				return;
			}
			closeAllHostOverlays("site-color-mode");
			window.dispatchEvent(
				new CustomEvent(SITE_COLOR_MODE_OVERLAY_EVENT, {
					detail: { triggerEl: opts?.triggerEl ?? null },
				}),
			);
		},

		openNavigationDrawer(opts) {
			const customHandler = getNavigationDrawerHandler();
			if (customHandler) {
				try {
					const handled = customHandler(opts);
					if (handled !== false) {
						return;
					}
				} catch (err) {
					console.warn(
						"[SiteHostAdapter] custom navigation drawer handler failed, falling back to #nav-menu-panel:",
						err,
					);
				}
			}
			toggleHostFloatingPanelById("nav-menu-panel", opts);
		},

		closeAllOverlays: closeAllHostOverlays,
		applyChromeInert: applyChromeInertToDom,

		navigate(href) {
			if (!isRealBrowserRuntime() || !href) return;
			const swup = (
				window as Window & { swup?: { navigate?: (url: string) => void } }
			).swup;
			if (swup?.navigate) {
				swup.navigate(href);
			} else {
				window.location.href = href;
			}
		},

		showToast(message) {
			showSiteOverlayToast(message);
		},
	};
}

const GLOBAL_HOST_REGISTERED_KEY = Symbol.for(
	"lengxi.siteHostAdapterRegistered.v1",
);

/**
 * 宿主一次性幂等注册站点动作适配器：
 * 由 `layout-init.ts` 与 `SiteOverlayHost.svelte` 共同保底调用，
 * 确保任意家族按钮在任意时刻触发 `siteActions.*` 均命中同一宿主实现。
 */
export function ensureSiteHostAdapterRegistered(): void {
	if (!isRealBrowserRuntime()) return;
	const g = globalThis as unknown as Record<symbol, boolean | undefined>;
	if (g[GLOBAL_HOST_REGISTERED_KEY]) return;
	registerSiteActionHostAdapter(createBrowserHostAdapter());
	g[GLOBAL_HOST_REGISTERED_KEY] = true;
}

interface HostLifecycleHandles {
	refCount: number;
	cleanup: (() => void) | null;
}

const GLOBAL_HOST_LIFECYCLE_KEY = Symbol.for("lengxi.siteHostLifecycle.v1");
const localHostLifecycle: HostLifecycleHandles = {
	refCount: 0,
	cleanup: null,
};

function getHostLifecycleHandles(): HostLifecycleHandles {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			HostLifecycleHandles | undefined
		>;
		if (!g[GLOBAL_HOST_LIFECYCLE_KEY]) {
			g[GLOBAL_HOST_LIFECYCLE_KEY] = { refCount: 0, cleanup: null };
		}
		return g[GLOBAL_HOST_LIFECYCLE_KEY];
	}
	return localHostLifecycle;
}

/**
 * 宿主按整份文档寿命持有的公共快捷键与浮层清理：
 * - 全局 `Ctrl+K` / `Cmd+K` 在常驻槽位家族与聊天工作区统一开关全站搜索弹窗（保留原版流萤不劫持快捷键行为）；
 * - Swup 换页时自动释放任何遗留文档滚动锁。
 */
export function retainHostDocumentLifecycle(): () => void {
	ensureSiteHostAdapterRegistered();
	const handles = getHostLifecycleHandles();
	let released = false;
	handles.refCount += 1;

	if (handles.refCount === 1 && isRealBrowserRuntime()) {
		const onGlobalKey = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey) return;
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				if (!usesHostSearchModal()) return;
				// 存在活跃 ChatModal、原生 dialog:modal 或 Fancybox 等阻塞模态时无条件放行 Ctrl+K，不穿透劫持更不误关下层模态
				if (hasActiveBlockingModal(document)) {
					return;
				}
				e.preventDefault();
				if (siteOverlayState.searchOpen) {
					closeSiteOverlaySearch();
				} else {
					closeAllHostOverlays("site-search");
					openSiteOverlaySearch();
				}
			}
		};

		const onSwupReplace = () => {
			resetDocumentScrollLocks();
		};

		document.addEventListener("keydown", onGlobalKey);
		document.addEventListener("swup:content:replace", onSwupReplace);

		handles.cleanup = () => {
			document.removeEventListener("keydown", onGlobalKey);
			document.removeEventListener("swup:content:replace", onSwupReplace);
		};
	}

	return () => {
		if (released) return;
		released = true;
		handles.refCount = Math.max(0, handles.refCount - 1);
		if (handles.refCount === 0 && handles.cleanup) {
			handles.cleanup();
			handles.cleanup = null;
		}
	};
}
