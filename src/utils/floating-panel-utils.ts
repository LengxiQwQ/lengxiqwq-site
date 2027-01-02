import { hasActiveBlockingModal } from "@/core/overlayCoordinator";

const CLOSED_CLASS = "float-panel-closed";
const PANEL_SELECTOR = "[data-floating-panel]";
const MODAL_DRAWER_ATTRIBUTE = "data-floating-panel-modal-drawer";
const FOCUS_RETURN_ATTRIBUTE = "data-floating-panel-focus-return";
const SITE_THEME_CHANGE_EVENT = "lengxi:home-theme-change";
const FOCUSABLE_SELECTOR =
	'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';
export const FLOATING_PANEL_CLOSE_EVENT = "floating-panel:close";
export const FLOATING_PANEL_OPEN_EVENT = "floating-panel:open";

export interface FloatingPanelModalHandles {
	handleId: number;
	releaseIsolation: () => void;
	releaseScroll: () => void;
}

export interface FloatingPanelModalBridge {
	onModalOpen: (panel: HTMLElement) => FloatingPanelModalHandles;
	isTopModal?: (handleId: number) => boolean;
	hasActiveModal?: () => boolean;
}

const panelObservers = new Map<HTMLElement, MutationObserver>();
const panelOpenStates = new WeakMap<HTMLElement, boolean>();
const panelModalHandles = new WeakMap<HTMLElement, FloatingPanelModalHandles>();
const panelDynamicTriggers = new Map<string, HTMLElement>();
const panelSameTickOpenGuard = new Set<string>();
let floatingPanelModalBridge: FloatingPanelModalBridge | null = null;
let globalListenersAttached = false;

/** 由站点宿主注册模态抽屉背景隔离与统一滚锁桥接（保留独立浮层工具轻量化与零循环依赖） */
export function registerFloatingPanelModalBridge(
	bridge: FloatingPanelModalBridge | null,
): void {
	floatingPanelModalBridge = bridge;
}

/**
 * 标记面板在当前点击事件 tick 中被程序化打开：
 * 1. 让 setClickOutsideToClose 在同一次 click 冒泡中直接跳过关闭；
 * 2. 在上级 EventTarget（window）的冒泡阶段挂一次性恢复守卫——严格晚于 document 上的
 *    Svelte 5 委托监听器与 Navbar.astro 旧 document click 监听，彻底免疫同步秒关。
 */
export function guardFloatingPanelOpenThisTick(panelId: string): void {
	if (
		!panelId ||
		typeof window === "undefined" ||
		typeof document === "undefined"
	) {
		return;
	}
	panelSameTickOpenGuard.add(panelId);

	let cleaned = false;
	const cleanup = () => {
		if (cleaned) return;
		cleaned = true;
		panelSameTickOpenGuard.delete(panelId);
		window.removeEventListener("click", onWindowBubble);
	};

	const onWindowBubble = () => {
		const panel = document.getElementById(panelId);
		if (panel && panelSameTickOpenGuard.has(panelId)) {
			panel.classList.remove(CLOSED_CLASS);
		}
		cleanup();
	};

	window.addEventListener("click", onWindowBubble, { once: true });
	window.setTimeout(cleanup, 0);
}

/** 注册面板本次打开的动态触发元素（如聊天室手机端按钮），关闭时自动归还焦点，避免篡改 DOM dataset */
export function setFloatingPanelDynamicTrigger(
	panelId: string,
	triggerEl: HTMLElement | null,
): void {
	if (!panelId) return;
	if (triggerEl) {
		panelDynamicTriggers.set(panelId, triggerEl);
	} else {
		panelDynamicTriggers.delete(panelId);
	}
}

function getPanelTriggers(panel: HTMLElement): HTMLElement[] {
	const results: HTMLElement[] = [];
	if (panel.id) {
		const dynamicTrigger = panelDynamicTriggers.get(panel.id);
		if (dynamicTrigger?.isConnected) {
			results.push(dynamicTrigger);
		}
	}
	const triggerIds = panel.dataset.floatingPanelTrigger
		?.split(/\s+/)
		.filter(Boolean);

	if (triggerIds) {
		for (const id of triggerIds) {
			const el = document.getElementById(id);
			if (el && !results.includes(el)) {
				results.push(el);
			}
		}
	}

	return results;
}

const mobileMenuViewports = new WeakMap<
	HTMLElement,
	{ width: number; scale: number; orientation: string }
>();
const scrollUnlockCleanup = new WeakMap<HTMLElement, () => void>();
const pendingImmediateUnlockPanels = new WeakSet<HTMLElement>();

function isModalDrawerPanel(panel: HTMLElement): boolean {
	return panel.hasAttribute(MODAL_DRAWER_ATTRIBUTE);
}

/** 仅检测元素渲染布局可见性（不查 [inert]，供断点跨档与主题显隐判定，防背景 inert 误触发秒关） */
export function isRenderedVisible(element: HTMLElement): boolean {
	if (!element.isConnected) return false;
	const style = window.getComputedStyle(element);
	return (
		style.display !== "none" &&
		style.visibility !== "hidden" &&
		element.getClientRects().length > 0
	);
}

/** 检测元素是否既渲染可见又可聚焦（排除位于 [inert] 子树内的节点） */
function isVisible(element: HTMLElement): boolean {
	if (!isRenderedVisible(element) || element.closest("[inert]")) return false;
	return true;
}

function isSiteSearchOverlayOpen(): boolean {
	const overlay = document.querySelector<HTMLElement>(".mj-search-overlay");
	return Boolean(overlay && isVisible(overlay));
}

function getVisibleFocusableElements(panel: HTMLElement): HTMLElement[] {
	return Array.from(
		panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
	).filter(
		(el) =>
			isVisible(el) && el.tabIndex >= 0 && !el.closest('[aria-hidden="true"]'),
	);
}

function getModalDrawerFallbackContainer(
	panel: HTMLElement,
): HTMLElement | null {
	return panel.querySelector<HTMLElement>('[role="dialog"][tabindex="-1"]');
}

export function findFamilyNeutralFallbackControl(
	panel: HTMLElement | null,
): HTMLElement | null {
	const filterCandidate = (el: HTMLElement): boolean =>
		!panel?.contains(el) &&
		isVisible(el) &&
		el.tabIndex >= 0 &&
		!el.closest('[aria-hidden="true"]');

	// 跨家族中立优先级：先命宿主顶栏语义区域 [data-region="topbar"]（覆盖流萤 #top-row 且零 #navbar 硬编码），再回退 <header>/<nav>
	const topbarCandidates = Array.from(
		document.querySelectorAll<HTMLElement>(
			'[data-region="topbar"] a[href], [data-region="topbar"] button:not([disabled])',
		),
	);
	const topbarHit = topbarCandidates.find(filterCandidate);
	if (topbarHit) return topbarHit;

	const landmarkCandidates = Array.from(
		document.querySelectorAll<HTMLElement>(
			"header a[href], header button:not([disabled]), nav a[href], nav button:not([disabled])",
		),
	);
	return landmarkCandidates.find(filterCandidate) ?? null;
}

function focusTriggerWithReturnMarker(trigger: HTMLElement): void {
	try {
		trigger.setAttribute(FOCUS_RETURN_ATTRIBUTE, "");
		trigger.focus({ preventScroll: true });
	} finally {
		trigger.removeAttribute(FOCUS_RETURN_ATTRIBUTE);
	}
}

function scheduleModalDrawerInitialFocus(panel: HTMLElement): void {
	queueMicrotask(() => {
		const handles = panelModalHandles.get(panel);
		const blockedByHigherModal =
			handles && floatingPanelModalBridge?.isTopModal
				? !floatingPanelModalBridge.isTopModal(handles.handleId)
				: isSiteSearchOverlayOpen();
		if (
			!panel.isConnected ||
			panel.classList.contains(CLOSED_CLASS) ||
			panel.inert ||
			hasActiveBlockingModal(document) ||
			blockedByHigherModal
		) {
			return;
		}
		const activeEl = document.activeElement;
		if (activeEl instanceof HTMLElement && panel.contains(activeEl)) {
			return;
		}
		const focusables = getVisibleFocusableElements(panel);
		const target = focusables[0] ?? getModalDrawerFallbackContainer(panel);
		target?.focus({ preventScroll: true });
	});
}

// 文档定位绕过 Safari 对 fixed 图层在浮动工具栏上方的裁剪。
// 打开时测量；移动端忽略浏览器工具栏引起的纯高度变化，旋转/缩放仍重新测量。
function updateMobileMenuBounds(panel: HTMLElement, force = false): void {
	if (panel.id !== "nav-menu-panel") return;
	const viewport = window.visualViewport;
	const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
	const bounds = {
		width: window.innerWidth,
		scale: viewport?.scale ?? 1,
		orientation:
			window.screen.orientation?.type ??
			`${window.screen.width}x${window.screen.height}`,
	};
	const previous = mobileMenuViewports.get(panel);
	if (
		!force &&
		coarsePointer &&
		previous &&
		previous.width === bounds.width &&
		previous.scale === bounds.scale &&
		previous.orientation === bounds.orientation
	)
		return;
	mobileMenuViewports.set(panel, bounds);
	const visibleHeight = viewport?.height ?? window.innerHeight;
	const paintHeight = coarsePointer
		? Math.max(window.screen.height, window.innerHeight, visibleHeight)
		: Math.max(window.innerHeight, visibleHeight);
	panel.style.setProperty(
		"--mobile-menu-document-top",
		`${window.scrollY + (viewport?.offsetTop ?? 0)}px`,
	);
	panel.style.setProperty("--mobile-menu-paint-height", `${paintHeight}px`);
	panel.style.setProperty("--mobile-menu-visible-height", `${visibleHeight}px`);
}

function restoreFocusBeforeHidingPanel(panel: HTMLElement): void {
	const activeEl = document.activeElement;
	if (!(activeEl instanceof HTMLElement) || !panel.contains(activeEl)) {
		return;
	}
	const triggers = getPanelTriggers(panel);
	const trigger = triggers.find(isVisible);
	if (trigger) {
		focusTriggerWithReturnMarker(trigger);
		return;
	}
	if (isModalDrawerPanel(panel)) {
		const fallbackControl = findFamilyNeutralFallbackControl(panel);
		if (fallbackControl) {
			fallbackControl.focus({ preventScroll: true });
			return;
		}
	}
	activeEl.blur();
}

function releaseBodyScrollLockIfUnused(): void {
	const anotherOpen = document.querySelector(
		"[data-floating-panel-scroll-lock]:not(.float-panel-closed)",
	);
	if (!anotherOpen) {
		document.body.classList.remove("menu-open");
	}
}

function syncFloatingPanelState(
	panel: HTMLElement,
	opts?: { immediateUnlock?: boolean },
): void {
	const isOpen = !panel.classList.contains(CLOSED_CLASS);
	const wasOpen = panelOpenStates.get(panel);
	if (isOpen && wasOpen !== true) updateMobileMenuBounds(panel, true);

	// P1-2：模态抽屉关闭时，必须先同步释放背景 inert（modalHandle），再归还焦点至触发器或顶栏兜底控件，
	// 防止背景根仍带 inert 导致焦点归还 100% 失效并回落至 document.body。
	if (!isOpen && isModalDrawerPanel(panel)) {
		const existingHandles = panelModalHandles.get(panel);
		existingHandles?.releaseIsolation();
		if (!panel.hasAttribute("data-floating-panel-scroll-lock")) {
			existingHandles?.releaseScroll();
			panelModalHandles.delete(panel);
		}
	}

	// 关闭面板设置 aria-hidden / inert 之前，先移出面板内部焦点，彻底消除 WAI-ARIA aria-hidden 焦点告警
	if (!isOpen) {
		restoreFocusBeforeHidingPanel(panel);
	}

	// R-C04-B2A-CORE-R3 P0-1：当模态抽屉由关闭态重新打开（含 300ms 延迟退场窗内重开）时，
	// 必须先替换旧句柄并推入新栈顶句柄，再基于当次有效句柄计算 isolatedByHigherModal 与 panel.inert，
	// 彻底杜绝读到已释放隔离的旧 handleId 误将新打开抽屉设为 inert = true 引发全页死锁。
	if (
		isOpen &&
		wasOpen !== true &&
		isModalDrawerPanel(panel) &&
		floatingPanelModalBridge
	) {
		const prev = panelModalHandles.get(panel);
		prev?.releaseIsolation();
		prev?.releaseScroll();
		panelModalHandles.set(panel, floatingPanelModalBridge.onModalOpen(panel));
	}

	// P2-3：若打开态模态抽屉当前正被更高层模态隔离（非栈顶），非开关类 class 变更/重扫不得将其 inert 误翻回 false
	const openHandles = isOpen ? panelModalHandles.get(panel) : undefined;
	const isolatedByHigherModal = Boolean(
		isOpen &&
			isModalDrawerPanel(panel) &&
			openHandles &&
			floatingPanelModalBridge?.isTopModal &&
			!floatingPanelModalBridge.isTopModal(openHandles.handleId),
	);
	panel.inert = !isOpen || isolatedByHigherModal;
	panel.setAttribute("aria-hidden", String(!isOpen));

	const stateChanged = wasOpen === undefined || wasOpen !== isOpen;
	for (const trigger of getPanelTriggers(panel)) {
		if (panel.id) trigger.setAttribute("aria-controls", panel.id);
		if (
			stateChanged &&
			!trigger.hasAttribute("data-floating-panel-no-expanded")
		) {
			trigger.setAttribute("aria-expanded", String(isOpen));
		}
	}

	panelOpenStates.set(panel, isOpen);
	if (isOpen && wasOpen !== true) {
		panel.dispatchEvent(new Event(FLOATING_PANEL_OPEN_EVENT));
	} else if (wasOpen === true && !isOpen) {
		if (panel.id) {
			panelDynamicTriggers.delete(panel.id);
		}
		panel.dispatchEvent(new Event(FLOATING_PANEL_CLOSE_EVENT));
	}

	// 模态抽屉打开并在 panel.inert = false 落位后，异步微任务聚焦首个可见可聚焦元素（过滤折叠子菜单）
	if (isOpen && wasOpen !== true && isModalDrawerPanel(panel)) {
		scheduleModalDrawerInitialFocus(panel);
	}

	// 带 data-floating-panel-scroll-lock 的面板打开时锁定背景滚动（app drawer 行为）；
	// 该函数在初始化/class 变化/Swup 重扫时都会跑，各类关闭路径都会同步滚动锁。
	if (panel.hasAttribute("data-floating-panel-scroll-lock")) {
		const immediateUnlock =
			Boolean(opts?.immediateUnlock) || pendingImmediateUnlockPanels.has(panel);
		pendingImmediateUnlockPanels.delete(panel);
		const cancelUnlock = scrollUnlockCleanup.get(panel);
		if (isOpen) {
			cancelUnlock?.();
			scrollUnlockCleanup.delete(panel);
			document.body.classList.add("menu-open");
		} else if (wasOpen === true || (immediateUnlock && cancelUnlock)) {
			// 保持关闭动画期间视口稳定，避免 iOS 滚动解锁触发工具栏/布局跳动；跨断点自动收起立即解锁。
			const delay =
				immediateUnlock ||
				window.matchMedia("(prefers-reduced-motion: reduce)").matches
					? 0
					: Number(panel.dataset.floatingPanelCloseDelay) || 0;
			const unlock = () => {
				scrollUnlockCleanup.get(panel)?.();
				scrollUnlockCleanup.delete(panel);
				const handles = panelModalHandles.get(panel);
				handles?.releaseIsolation();
				handles?.releaseScroll();
				panelModalHandles.delete(panel);
				releaseBodyScrollLockIfUnused();
				panel.style.removeProperty("--mobile-menu-document-top");
			};
			if (delay > 0) {
				// 以真正绘制结束为准；计时器仅在 transitionend 未触发时兜底。
				let firstFrame = 0;
				let secondFrame = 0;
				const afterHiddenPaint = () => {
					if (firstFrame || secondFrame) return;
					// 先让隐藏态绘制一帧，再解锁；Safari 底栏变化不再重排仍可见的玻璃。
					firstFrame = requestAnimationFrame(() => {
						secondFrame = requestAnimationFrame(unlock);
					});
				};
				const onEnd = (event: TransitionEvent) => {
					if (event.target === panel && event.propertyName === "visibility")
						afterHiddenPaint();
				};
				const timer = setTimeout(afterHiddenPaint, delay + 100);
				panel.addEventListener("transitionend", onEnd);
				scrollUnlockCleanup.set(panel, () => {
					clearTimeout(timer);
					cancelAnimationFrame(firstFrame);
					cancelAnimationFrame(secondFrame);
					panel.removeEventListener("transitionend", onEnd);
				});
			} else unlock();
		}
	}
}

function setFloatingPanelOpen(
	panel: HTMLElement,
	isOpen: boolean,
	opts?: { immediateUnlock?: boolean },
): void {
	if (!isOpen && opts?.immediateUnlock) {
		pendingImmediateUnlockPanels.add(panel);
	}
	panel.classList.toggle(CLOSED_CLASS, !isOpen);
	syncFloatingPanelState(panel, opts);
}

/** 受控关闭指定浮层（支持切页/跨族隐身时立即冲刷延迟滚锁计时器并释放 body.menu-open） */
export function closeFloatingPanel(
	panel: HTMLElement | null,
	opts?: { immediateUnlock?: boolean },
): void {
	if (!panel) return;
	setFloatingPanelOpen(panel, false, opts);
}

function handleKeydown(event: KeyboardEvent): void {
	if (event.defaultPrevented || event.isComposing) {
		return;
	}
	if (hasActiveBlockingModal(document)) {
		return;
	}

	const openPanels = Array.from(
		document.querySelectorAll<HTMLElement>(PANEL_SELECTOR),
	).filter((panel) => !panel.classList.contains(CLOSED_CLASS));
	if (openPanels.length === 0) return;

	if (event.key === "Tab") {
		const openModalDrawers = openPanels.filter((panel) => {
			if (!isModalDrawerPanel(panel) || panel.inert || !isVisible(panel)) {
				return false;
			}
			const handles = panelModalHandles.get(panel);
			if (handles && floatingPanelModalBridge?.isTopModal) {
				return floatingPanelModalBridge.isTopModal(handles.handleId);
			}
			return !isSiteSearchOverlayOpen();
		});
		if (openModalDrawers.length === 0) return;
		const topDrawer = openModalDrawers[openModalDrawers.length - 1];
		const focusables = getVisibleFocusableElements(topDrawer);
		if (focusables.length === 0) {
			const fallbackDialog = getModalDrawerFallbackContainer(topDrawer);
			if (fallbackDialog && isVisible(fallbackDialog)) {
				event.preventDefault();
				fallbackDialog.focus({ preventScroll: true });
			}
			return;
		}
		const first = focusables[0];
		const last = focusables[focusables.length - 1];
		const activeEl =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		const insideDrawer = Boolean(activeEl && topDrawer.contains(activeEl));

		if (!insideDrawer || !focusables.includes(activeEl as HTMLElement)) {
			event.preventDefault();
			(event.shiftKey ? last : first).focus({ preventScroll: true });
			return;
		}
		if (event.shiftKey) {
			if (activeEl === first) {
				event.preventDefault();
				last.focus({ preventScroll: true });
			}
			return;
		}
		if (activeEl === last) {
			event.preventDefault();
			first.focus({ preventScroll: true });
		}
		return;
	}

	if (event.key !== "Escape") {
		return;
	}

	// INT-P1-01：模态抽屉优先按协调器栈顶仲裁响应 Escape，杜绝下层 .mj-search-overlay 导致栈顶抽屉死锁
	const topOpenModalDrawers = openPanels.filter((panel) => {
		if (!isModalDrawerPanel(panel) || panel.inert) {
			return false;
		}
		const handles = panelModalHandles.get(panel);
		if (handles && floatingPanelModalBridge?.isTopModal) {
			return floatingPanelModalBridge.isTopModal(handles.handleId);
		}
		return !isSiteSearchOverlayOpen();
	});

	let activePanel: HTMLElement | undefined;
	if (topOpenModalDrawers.length > 0) {
		activePanel = topOpenModalDrawers[topOpenModalDrawers.length - 1];
	} else {
		// INT-P2-01：无栈顶模态抽屉时，非模态浮层统一避让任意活跃模态（含搜索弹窗、手账抽屉与聊天模态）
		if (
			floatingPanelModalBridge?.hasActiveModal?.() ||
			isSiteSearchOverlayOpen()
		) {
			return;
		}
		const nonModalPanels = openPanels.filter(
			(panel) => !isModalDrawerPanel(panel),
		);
		if (nonModalPanels.length === 0) return;

		const target = event.target instanceof Node ? event.target : null;
		activePanel = nonModalPanels.find((panel) => {
			if (!target) return false;
			return (
				panel.contains(target) ||
				getPanelTriggers(panel).some((trigger) => trigger.contains(target))
			);
		});

		// 若原触发菜单项销毁导致焦点回落至 body/documentElement，兜底关闭最顶层已打开非模态浮层并归还焦点
		if (
			!activePanel &&
			(!target ||
				target === document.body ||
				target === document.documentElement)
		) {
			activePanel = nonModalPanels[nonModalPanels.length - 1];
		}
	}

	if (!activePanel) return;

	event.preventDefault();
	const triggers = getPanelTriggers(activePanel);
	setFloatingPanelOpen(activePanel, false);

	// 仅向真实可见且未 inert 的触发器归还焦点，绝不强行聚焦隐藏的 triggers[0]
	const trigger = triggers.find(isVisible);
	if (!trigger) return;
	if (document.activeElement !== trigger) {
		focusTriggerWithReturnMarker(trigger);
	}
}

function handleViewportResize(): void {
	const openPanels = Array.from(
		document.querySelectorAll<HTMLElement>(PANEL_SELECTOR),
	).filter((panel) => !panel.classList.contains(CLOSED_CLASS));
	for (const panel of openPanels) {
		if (isModalDrawerPanel(panel)) {
			const triggers = getPanelTriggers(panel);
			// P1-2：断点跨档判断必须用 isRenderedVisible（不查 [inert]），防背景 root 设 inert 后 1px resize 秒关抽屉
			if (triggers.length > 0 && !triggers.some(isRenderedVisible)) {
				setFloatingPanelOpen(panel, false, { immediateUnlock: true });
				continue;
			}
		}
		updateMobileMenuBounds(panel);
	}
}

function disconnectRemovedPanelObservers(): void {
	let hadRemovedScrollLockPanel = false;
	for (const [panel, observer] of panelObservers) {
		if (panel.isConnected) continue;

		observer.disconnect();
		panelObservers.delete(panel);
		panelOpenStates.delete(panel);
		scrollUnlockCleanup.get(panel)?.();
		scrollUnlockCleanup.delete(panel);
		const handles = panelModalHandles.get(panel);
		handles?.releaseIsolation();
		handles?.releaseScroll();
		panelModalHandles.delete(panel);
		mobileMenuViewports.delete(panel);
		if (panel.id) {
			panelDynamicTriggers.delete(panel.id);
		}
		if (panel.hasAttribute("data-floating-panel-scroll-lock")) {
			hadRemovedScrollLockPanel = true;
		}
	}
	if (hadRemovedScrollLockPanel) {
		releaseBodyScrollLockIfUnused();
	}
}

function handleSwupContentReplace(): void {
	// P1-A：即使 closeAllHostOverlays 或抽屉链接点击已提前添加 float-panel-closed 并挂载了 300ms 延迟滚锁计时器，
	// 仍需通过 scrollUnlockCleanup.has(panel) 冲刷并立即释放 body.menu-open 与 --mobile-menu-document-top
	const targetPanels = Array.from(
		document.querySelectorAll<HTMLElement>(PANEL_SELECTOR),
	).filter(
		(panel) =>
			(isModalDrawerPanel(panel) && !panel.classList.contains(CLOSED_CLASS)) ||
			scrollUnlockCleanup.has(panel),
	);
	for (const panel of targetPanels) {
		setFloatingPanelOpen(panel, false, { immediateUnlock: true });
	}
}

function handleThemeChangeModalCleanup(): void {
	// P1-B + P1-2：在途或跨标签换肤时，按 isRenderedVisible（不查 [inert]）收起真正变隐藏的模态抽屉
	const modalDrawers = Array.from(
		document.querySelectorAll<HTMLElement>(PANEL_SELECTOR),
	).filter(
		(panel) =>
			isModalDrawerPanel(panel) &&
			(!panel.classList.contains(CLOSED_CLASS) ||
				scrollUnlockCleanup.has(panel)),
	);
	for (const panel of modalDrawers) {
		const triggers = getPanelTriggers(panel);
		if (
			!isRenderedVisible(panel) ||
			(triggers.length > 0 && !triggers.some(isRenderedVisible))
		) {
			setFloatingPanelOpen(panel, false, { immediateUnlock: true });
		}
	}
}

export function initializeFloatingPanels(root: ParentNode = document): void {
	disconnectRemovedPanelObservers();

	const panels = Array.from(root.querySelectorAll<HTMLElement>(PANEL_SELECTOR));

	if (root instanceof HTMLElement && root.matches(PANEL_SELECTOR)) {
		panels.unshift(root);
	}

	for (const panel of panels) {
		syncFloatingPanelState(panel);

		if (panelObservers.has(panel)) continue;

		const observer = new MutationObserver(() => {
			syncFloatingPanelState(panel);
		});
		observer.observe(panel, {
			attributes: true,
			attributeFilter: ["class"],
		});
		panelObservers.set(panel, observer);
	}

	if (!globalListenersAttached) {
		document.addEventListener("keydown", handleKeydown);
		document.addEventListener("swup:content:replace", handleSwupContentReplace);
		window.addEventListener(
			SITE_THEME_CHANGE_EVENT,
			handleThemeChangeModalCleanup,
		);
		window.addEventListener("resize", handleViewportResize, { passive: true });
		window.visualViewport?.addEventListener("resize", handleViewportResize, {
			passive: true,
		});
		globalListenersAttached = true;
	}
}

/** 点击指定面板及其忽略元素之外时，将其关闭（支持动态注册的触发元素与同 tick 打开免疫） */
export function setClickOutsideToClose(panel: string, ignores: string[]): void {
	document.addEventListener("click", (event) => {
		if (panelSameTickOpenGuard.has(panel)) return;
		const panelDom = document.getElementById(panel);
		if (!panelDom || panelDom.classList.contains(CLOSED_CLASS)) return;
		const tDom = event.target;
		if (!(tDom instanceof Node)) return;
		const dynamicTrigger = panelDynamicTriggers.get(panel);
		if (
			dynamicTrigger &&
			(dynamicTrigger === tDom || dynamicTrigger.contains(tDom))
		) {
			return;
		}
		for (const ig of ignores) {
			const ie = document.getElementById(ig);
			if (ie === tDom || ie?.contains(tDom)) {
				return;
			}
		}
		panelDom.classList.add("float-panel-closed");
	});
}
