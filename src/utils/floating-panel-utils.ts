import { hasActiveBlockingModal } from "@/core/overlayCoordinator";

const CLOSED_CLASS = "float-panel-closed";
const PANEL_SELECTOR = "[data-floating-panel]";
const FOCUS_RETURN_ATTRIBUTE = "data-floating-panel-focus-return";
export const FLOATING_PANEL_CLOSE_EVENT = "floating-panel:close";

const panelObservers = new Map<HTMLElement, MutationObserver>();
const panelOpenStates = new WeakMap<HTMLElement, boolean>();
const panelDynamicTriggers = new Map<string, HTMLElement>();
const panelSameTickOpenGuard = new Set<string>();
let escapeListenerAttached = false;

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

function isVisible(element: HTMLElement): boolean {
	if (!element.isConnected || element.closest("[inert]")) return false;
	const style = window.getComputedStyle(element);
	return (
		style.display !== "none" &&
		style.visibility !== "hidden" &&
		element.getClientRects().length > 0
	);
}

function isSiteSearchOverlayOpen(): boolean {
	const overlay = document.querySelector<HTMLElement>(".mj-search-overlay");
	return Boolean(overlay && isVisible(overlay));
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
		try {
			trigger.setAttribute(FOCUS_RETURN_ATTRIBUTE, "");
			trigger.focus({ preventScroll: true });
		} finally {
			trigger.removeAttribute(FOCUS_RETURN_ATTRIBUTE);
		}
		return;
	}
	activeEl.blur();
}

function syncFloatingPanelState(panel: HTMLElement): void {
	const isOpen = !panel.classList.contains(CLOSED_CLASS);
	const wasOpen = panelOpenStates.get(panel);
	if (isOpen && wasOpen !== true) updateMobileMenuBounds(panel, true);

	// 关闭面板设置 aria-hidden / inert 之前，先移出面板内部焦点，彻底消除 WAI-ARIA aria-hidden 焦点告警
	if (!isOpen) {
		restoreFocusBeforeHidingPanel(panel);
	}

	panel.inert = !isOpen;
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
	if (wasOpen === true && !isOpen) {
		if (panel.id) {
			panelDynamicTriggers.delete(panel.id);
		}
		panel.dispatchEvent(new Event(FLOATING_PANEL_CLOSE_EVENT));
	}

	// 带 data-floating-panel-scroll-lock 的面板打开时锁定背景滚动（app drawer 行为）；
	// 该函数在初始化/class 变化/Swup 重扫时都会跑，各类关闭路径都会同步滚动锁。
	if (panel.hasAttribute("data-floating-panel-scroll-lock")) {
		const cancelUnlock = scrollUnlockCleanup.get(panel);
		if (isOpen) {
			cancelUnlock?.();
			scrollUnlockCleanup.delete(panel);
			document.body.classList.add("menu-open");
		} else if (wasOpen === true) {
			// 保持关闭动画期间视口稳定，避免 iOS 滚动解锁触发工具栏/布局跳动。
			const delay = window.matchMedia("(prefers-reduced-motion: reduce)")
				.matches
				? 0
				: Number(panel.dataset.floatingPanelCloseDelay) || 0;
			const unlock = () => {
				scrollUnlockCleanup.get(panel)?.();
				scrollUnlockCleanup.delete(panel);
				const anotherOpen = document.querySelector(
					"[data-floating-panel-scroll-lock]:not(.float-panel-closed)",
				);
				if (!anotherOpen) document.body.classList.remove("menu-open");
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

function setFloatingPanelOpen(panel: HTMLElement, isOpen: boolean): void {
	panel.classList.toggle(CLOSED_CLASS, !isOpen);
	syncFloatingPanelState(panel);
}

function handleEscape(event: KeyboardEvent): void {
	if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
		return;
	}
	if (hasActiveBlockingModal(document) || isSiteSearchOverlayOpen()) {
		return;
	}

	const target = event.target instanceof Node ? event.target : null;
	const openPanels = Array.from(
		document.querySelectorAll<HTMLElement>(PANEL_SELECTOR),
	).filter((panel) => !panel.classList.contains(CLOSED_CLASS));
	if (openPanels.length === 0) return;

	let activePanel = openPanels.find((panel) => {
		if (!target) return false;
		return (
			panel.contains(target) ||
			getPanelTriggers(panel).some((trigger) => trigger.contains(target))
		);
	});

	// 若原触发菜单项销毁导致焦点回落至 body/documentElement，兜底关闭最顶层已打开浮层并归还焦点
	if (
		!activePanel &&
		(!target || target === document.body || target === document.documentElement)
	) {
		activePanel = openPanels[openPanels.length - 1];
	}

	if (!activePanel) return;

	event.preventDefault();
	const triggers = getPanelTriggers(activePanel);
	setFloatingPanelOpen(activePanel, false);

	// 仅向真实可见且未 inert 的触发器归还焦点，绝不强行聚焦隐藏的 triggers[0]
	const trigger = triggers.find(isVisible);
	if (!trigger) return;

	try {
		trigger.setAttribute(FOCUS_RETURN_ATTRIBUTE, "");
		trigger.focus({ preventScroll: true });
	} finally {
		trigger.removeAttribute(FOCUS_RETURN_ATTRIBUTE);
	}
}

function disconnectRemovedPanelObservers(): void {
	for (const [panel, observer] of panelObservers) {
		if (panel.isConnected) continue;

		observer.disconnect();
		panelObservers.delete(panel);
		panelOpenStates.delete(panel);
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

	if (!escapeListenerAttached) {
		document.addEventListener("keydown", handleEscape);
		const updateOpenMenu = () => {
			const panel = document.getElementById("nav-menu-panel");
			if (panel && !panel.classList.contains(CLOSED_CLASS))
				updateMobileMenuBounds(panel);
		};
		window.addEventListener("resize", updateOpenMenu, { passive: true });
		window.visualViewport?.addEventListener("resize", updateOpenMenu, {
			passive: true,
		});
		escapeListenerAttached = true;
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
