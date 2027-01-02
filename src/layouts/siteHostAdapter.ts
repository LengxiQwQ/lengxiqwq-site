import {
	getStoredHomeTheme,
	readDeclaredPageHintFromDom,
	switchHomeThemeWithStatus,
} from "@/components/home-themes/state";
import {
	hasActiveBlockingModal,
	type ModalStackEntry,
	registerHostBlockingModalDetector,
} from "@/core/overlayCoordinator";
import { resolvePageDescriptor } from "@/core/pageDescriptor";
import {
	getCommittedPathname,
	isRealBrowserRuntime,
} from "@/core/selectionStore";
import {
	acquireSiteModalHandle,
	getNavigationDrawerHandler,
	getSiteChromeInertCount,
	isTopSiteModalHandle,
	type NavigationDrawerHandler,
	reclaimDisconnectedSiteModalHandles,
	registerNavigationDrawerHandler,
	registerSiteActionHostAdapter,
	SITE_CLOSE_OVERLAYS_EVENT,
	SITE_COLOR_MODE_OVERLAY_EVENT,
	SITE_SETTINGS_SCOPE_EVENT,
	type SiteActionHostAdapter,
} from "@/core/siteActions";
import {
	acquireDocumentScrollLockHandle,
	closeSiteOverlaySearch,
	openSiteOverlaySearch,
	reclaimDisconnectedDocumentScrollLocks,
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
	registerFloatingPanelModalBridge,
	setFloatingPanelDynamicTrigger,
} from "@/utils/floating-panel-utils";

export type { NavigationDrawerHandler };
export { registerNavigationDrawerHandler };

const CHROME_INERT_TARGET_IDS: readonly string[] = [
	"top-row",
	"wallpaper-wrapper",
	"content-panel",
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

const coordinatorInertedNodes = new WeakSet<HTMLElement>();
const trackedInertedPanels = new Set<HTMLElement>();

function collectBackgroundInertTargets(): HTMLElement[] {
	if (typeof document === "undefined") return [];
	const seen = new Set<HTMLElement>();
	const targets: HTMLElement[] = [];
	for (const id of CHROME_INERT_TARGET_IDS) {
		const el = document.getElementById(id);
		if (el && !seen.has(el)) {
			seen.add(el);
			targets.push(el);
		}
	}
	for (const el of Array.from(
		document.querySelectorAll<HTMLElement>(".floating-controls-container"),
	)) {
		if (!seen.has(el)) {
			seen.add(el);
			targets.push(el);
		}
	}
	return targets;
}

const HOST_BLOCKING_MODAL_SELECTOR =
	'#chat-modal-layer [role="dialog"], [data-chat-modal-open="true"], [data-chat-modal-active="true"], .fancybox__container';

/** 宿主专属业务阻塞模态（聊天弹窗与灯箱）探测器，由宿主注册给核心协调器（闭合 R05 2C / E-7） */
export function detectHostBlockingModal(doc: Document): boolean {
	return Boolean(doc.querySelector(HOST_BLOCKING_MODAL_SELECTOR));
}

function safeApplyCoordinatorInert(
	el: HTMLElement | null,
	wantInert: boolean,
	activeModalEls: readonly HTMLElement[],
): void {
	if (!el) return;
	// 构造级安全护栏：绝不对任何活跃模态节点或其祖先设置 inert，避免反锁当前模态；
	// R05 2C：仅对原本未 inert 的节点接管并记入 coordinatorInertedNodes，绝不误清外部原有 inert = true
	const effectiveInert =
		wantInert &&
		!activeModalEls.some((modalEl) => el === modalEl || el.contains(modalEl));
	if (effectiveInert) {
		if (!el.inert) {
			el.inert = true;
			coordinatorInertedNodes.add(el);
		}
	} else if (coordinatorInertedNodes.has(el)) {
		el.inert = false;
		coordinatorInertedNodes.delete(el);
	}
}

function applyChromeInertToDom(inert: boolean): void {
	if (typeof document === "undefined") return;
	for (const el of collectBackgroundInertTargets()) {
		safeApplyCoordinatorInert(el, inert, []);
	}
}

/**
 * 宿主按抽象语义栈同步全站背景与跨层 inert（闭合 K10 + D-1 + D-2 + P1-1 + P1-4）：
 * - 任一活跃模态入栈即隔离全部页面背景根（含 .floating-controls-container），背景防反锁避开全部活跃模态；
 * - 跨层隔离（#site-overlay-layer 位于 workspace-modal 下方、#nav-menu-panel 位于高层模态下方）仅避开栈顶模态
 *   `topModalEls`，绝不被待隔离的下层模态自身豁免（闭合 P1-1）；
 * - 严格以 WeakSet 记录本协调器所施加的 inert，且绝不在清栈时把关闭态（float-panel-closed）
 *   的 #nav-menu-panel 误翻回 inert = false（闭合 D-1）；
 * - 以 trackedInertedPanels 追踪动态施加的同层非栈顶 panelEl，下层先出栈或离栈时自动回收清 inert（闭合 P1-4）。
 */
export function syncModalIsolationToDom(
	stack: readonly ModalStackEntry[],
	legacyDepth: number,
): void {
	if (typeof document === "undefined") return;
	const activeModalEls = stack
		.map((entry) => entry.panelEl)
		.filter((el): el is HTMLElement => Boolean(el?.isConnected));

	const hasAnyModal = stack.length > 0 || legacyDepth > 0;
	for (const bgEl of collectBackgroundInertTargets()) {
		safeApplyCoordinatorInert(bgEl, hasAnyModal, activeModalEls);
	}

	const topEntry = stack.at(-1) ?? null;
	const topModalEls: HTMLElement[] = topEntry?.panelEl?.isConnected
		? [topEntry.panelEl]
		: [];
	const topIsWorkspace =
		topEntry?.role === "workspace-modal" ||
		(stack.length === 0 && legacyDepth > 0);
	const topIsSiteOverlay = topEntry?.role === "site-overlay";

	const siteOverlayLayer = document.getElementById("site-overlay-layer");
	if (siteOverlayLayer) {
		safeApplyCoordinatorInert(siteOverlayLayer, topIsWorkspace, topModalEls);
	}

	// D-1 + P1-1：高层模态仅避开栈顶模态，可正常隔离打开态的 #nav-menu-panel；
	// 清栈或降级时仅解封仍打开的 #nav-menu-panel，关闭态（float-panel-closed）恒保持 inert = true
	const navMenuPanel = document.getElementById("nav-menu-panel");
	if (navMenuPanel) {
		const isolateNavByHigherModal = topIsWorkspace || topIsSiteOverlay;
		if (isolateNavByHigherModal) {
			safeApplyCoordinatorInert(navMenuPanel, true, topModalEls);
		} else if (coordinatorInertedNodes.has(navMenuPanel)) {
			coordinatorInertedNodes.delete(navMenuPanel);
			if (!navMenuPanel.classList.contains("float-panel-closed")) {
				navMenuPanel.inert = false;
			}
		}
	}

	// P1-4：按差集同步动态同层（site-overlay）非栈顶模态 panelEl，确保先出栈的下层模态不残留 inert = true
	const desiredInertedPanels = new Set<HTMLElement>();
	for (const entry of stack) {
		if (entry.role !== "site-overlay" || !entry.panelEl?.isConnected) continue;
		const isBehind = Boolean(topEntry && entry.id !== topEntry.id);
		if (isBehind) {
			desiredInertedPanels.add(entry.panelEl);
		}
	}

	for (const panelEl of Array.from(trackedInertedPanels)) {
		if (!desiredInertedPanels.has(panelEl)) {
			trackedInertedPanels.delete(panelEl);
			if (coordinatorInertedNodes.has(panelEl)) {
				coordinatorInertedNodes.delete(panelEl);
				if (!panelEl.classList.contains("float-panel-closed")) {
					panelEl.inert = false;
				}
			}
		}
	}

	for (const panelEl of desiredInertedPanels) {
		safeApplyCoordinatorInert(panelEl, true, topModalEls);
		if (coordinatorInertedNodes.has(panelEl)) {
			trackedInertedPanels.add(panelEl);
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
			if (hasActiveBlockingModal(document)) return;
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
		syncModalIsolation: syncModalIsolationToDom,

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
	registerHostBlockingModalDetector(detectHostBlockingModal);
	registerSiteActionHostAdapter(createBrowserHostAdapter());
	registerFloatingPanelModalBridge({
		onModalOpen(panel) {
			const modalHandle = acquireSiteModalHandle(
				panel.id || "floating-modal-drawer",
				"nav-drawer",
				panel,
			);
			const scrollHandle = acquireDocumentScrollLockHandle(
				panel.id || "floating-modal-drawer",
				panel,
			);
			return {
				handleId: modalHandle.id,
				releaseIsolation: () => {
					modalHandle.release();
				},
				releaseScroll: () => {
					scrollHandle.release();
				},
			};
		},
		isTopModal(handleId) {
			return isTopSiteModalHandle(handleId);
		},
		hasActiveModal() {
			return getSiteChromeInertCount() > 0;
		},
	});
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
			const hasChatPage = Boolean(document.getElementById("chat-page"));
			reclaimDisconnectedSiteModalHandles(
				(entry) =>
					Boolean(entry.panelEl && !entry.panelEl.isConnected) ||
					(entry.role === "workspace-modal" && !hasChatPage),
			);
			reclaimDisconnectedDocumentScrollLocks(
				(info) =>
					Boolean(info.panelEl && !info.panelEl.isConnected) ||
					(info.owner === "chat-modal" && !hasChatPage),
			);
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
