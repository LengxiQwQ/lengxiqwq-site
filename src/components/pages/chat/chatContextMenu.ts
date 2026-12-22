import { CHAT_MOBILE_MEDIA_QUERY, chatBottomInset } from "./chatViewport";

export const LX_CHAT_CONTEXTMENU_OPEN_EVENT: string =
	"lx-chat-contextmenu-open";

export interface ChatContextMenuOpenDetail {
	sourceId: string;
}

export interface ContextMenuPosition {
	x: number;
	y: number;
}

export function notifyChatContextMenuOpen(sourceId: string): void {
	if (typeof window === "undefined") return;
	window.dispatchEvent(
		new CustomEvent<ChatContextMenuOpenDetail>(LX_CHAT_CONTEXTMENU_OPEN_EVENT, {
			detail: { sourceId },
		}),
	);
}

export function subscribeChatContextMenuOpen(
	sourceId: string,
	onOtherOpen: () => void,
): () => void {
	if (typeof window === "undefined") return () => {};
	const handleOpen = (event: Event) => {
		const detail = (event as CustomEvent<ChatContextMenuOpenDetail>).detail;
		if (detail?.sourceId && detail.sourceId !== sourceId) {
			onOtherOpen();
		}
	};
	window.addEventListener(LX_CHAT_CONTEXTMENU_OPEN_EVENT, handleOpen);
	return () => {
		window.removeEventListener(LX_CHAT_CONTEXTMENU_OPEN_EVENT, handleOpen);
	};
}

export function clampContextMenuPosition(
	rawX: number,
	rawY: number,
	menuWidth: number,
	menuHeight: number,
	pad = 10,
): ContextMenuPosition {
	if (typeof window === "undefined") {
		return { x: Math.max(pad, rawX), y: Math.max(pad, rawY) };
	}
	const vw = window.innerWidth || 1280;
	const vh = (window.innerHeight || 800) - chatBottomInset();
	const safeW = Math.max(0, menuWidth);
	const safeH = Math.max(0, menuHeight);
	const maxX = Math.max(pad, vw - safeW - pad);
	const maxY = Math.max(pad, vh - safeH - pad);
	const x =
		rawX + safeW + pad > vw
			? Math.max(pad, Math.min(maxX, rawX - safeW))
			: Math.max(pad, Math.min(maxX, rawX));
	const y =
		rawY + safeH + pad > vh
			? Math.max(pad, Math.min(maxY, rawY - safeH))
			: Math.max(pad, Math.min(maxY, rawY));
	return { x, y };
}

/** 手机单栏视口（竖屏窄屏或触屏手机横屏）：菜单使用底部全宽大按钮 Action Sheet */
export function isCompactMobileViewport(): boolean {
	if (
		typeof window === "undefined" ||
		typeof window.matchMedia !== "function"
	) {
		return false;
	}
	return window.matchMedia(CHAT_MOBILE_MEDIA_QUERY).matches;
}

/** 手机窄屏或触屏设备（含平板）：用于决定是否启用长按手势 */
export function isCoarseOrMobileViewport(): boolean {
	if (
		typeof window === "undefined" ||
		typeof window.matchMedia !== "function"
	) {
		return false;
	}
	return window.matchMedia("(width < 768px), (pointer: coarse)").matches;
}

/** 判断 contextmenu 事件是否由触控长按合成触发（避免与自定义长按菜单重复或抢占居中弹窗） */
export function isTouchContextMenuEvent(event: MouseEvent): boolean {
	return (event as PointerEvent).pointerType === "touch";
}

const LONG_PRESS_ATTR = "data-chat-long-pressing";
let activeLongPressEl: HTMLElement | null = null;
let longPressFeedbackTimer: number | null = null;

/**
 * 列表与播放条长按时仅改变底色。消息气泡单独处理缩放。
 * 延迟 65ms 生效，避免列表正常滑动时产生闪烁。
 */
export function startLongPressFeedback(el: HTMLElement | null): void {
	clearLongPressFeedback();
	if (!el || typeof window === "undefined") return;
	activeLongPressEl = el;
	longPressFeedbackTimer = window.setTimeout(() => {
		longPressFeedbackTimer = null;
		if (activeLongPressEl === el) {
			el.setAttribute(LONG_PRESS_ATTR, "");
		}
	}, 65);
}

export function clearLongPressFeedback(el?: HTMLElement | null): void {
	if (longPressFeedbackTimer !== null) {
		window.clearTimeout(longPressFeedbackTimer);
		longPressFeedbackTimer = null;
	}
	if (el) {
		el.removeAttribute(LONG_PRESS_ATTR);
		if (activeLongPressEl === el) activeLongPressEl = null;
		return;
	}
	if (activeLongPressEl) {
		activeLongPressEl.removeAttribute(LONG_PRESS_ATTR);
		activeLongPressEl = null;
	}
}

export function portalToChatModalLayer(node: HTMLElement): () => void {
	if (typeof document === "undefined") return () => {};
	const layer = document.getElementById("chat-modal-layer") ?? document.body;
	if (node.parentElement !== layer) {
		layer.appendChild(node);
	}
	return () => {
		node.remove();
	};
}

/**
 * 吞掉由透明遮罩在 pointerdown 立即关闭菜单后，松手瞬间产生的残留 mouseup / click，
 * 彻底杜绝“关菜单顺带点穿底层按钮/链接”的误触。
 */
function swallowTrailingClick(): void {
	if (typeof window === "undefined") return;
	const block = (ev: Event) => {
		ev.preventDefault();
		ev.stopPropagation();
		ev.stopImmediatePropagation();
	};
	const blockClickAndClean = (ev: Event) => {
		block(ev);
		cleanup();
	};
	const cleanup = () => {
		window.removeEventListener("mousedown", block, true);
		window.removeEventListener("mouseup", block, true);
		window.removeEventListener("click", blockClickAndClean, true);
		window.clearTimeout(timer);
	};
	window.addEventListener("mousedown", block, true);
	window.addEventListener("mouseup", block, true);
	window.addEventListener("click", blockClickAndClean, {
		capture: true,
		once: true,
	});
	const timer = window.setTimeout(cleanup, 400);
}

/**
 * 挂载全屏透明拦截层：
 * - 左键/触屏点击菜单外任意区域仅关闭菜单，彻底防止误触底层元素；
 * - 菜单打开期间隔绝底层悬停；
 * - 在菜单外再次右键时自动关闭旧菜单并将右键无缝转交给新目标。
 */
export function mountContextMenuBackdrop(onClose: () => void): () => void {
	if (typeof document === "undefined") return () => {};
	const layer = document.getElementById("chat-modal-layer") ?? document.body;
	const backdrop = document.createElement("div");
	backdrop.className = "chat-context-menu-backdrop";
	backdrop.setAttribute("data-chat-context-backdrop", "");
	backdrop.setAttribute("aria-hidden", "true");

	const handlePointerDown = (e: PointerEvent) => {
		e.preventDefault();
		e.stopPropagation();
		if (e.button === 2) return;
		swallowTrailingClick();
		onClose();
	};
	const swallowEvent = (e: Event) => {
		e.preventDefault();
		e.stopPropagation();
	};
	const handleContextMenu = (e: MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		const { clientX, clientY, shiftKey } = e;
		backdrop.style.pointerEvents = "none";
		onClose();
		requestAnimationFrame(() => {
			const underlying = document.elementFromPoint(clientX, clientY);
			if (!underlying) return;
			underlying.dispatchEvent(
				new MouseEvent("contextmenu", {
					bubbles: true,
					cancelable: true,
					clientX,
					clientY,
					button: 2,
					shiftKey,
				}),
			);
		});
	};
	const handleWheel = () => {
		onClose();
	};

	backdrop.addEventListener("pointerdown", handlePointerDown);
	backdrop.addEventListener("mousedown", swallowEvent);
	backdrop.addEventListener("click", swallowEvent);
	backdrop.addEventListener("contextmenu", handleContextMenu);
	backdrop.addEventListener("wheel", handleWheel, { passive: true });
	layer.appendChild(backdrop);

	return () => {
		backdrop.removeEventListener("pointerdown", handlePointerDown);
		backdrop.removeEventListener("mousedown", swallowEvent);
		backdrop.removeEventListener("click", swallowEvent);
		backdrop.removeEventListener("contextmenu", handleContextMenu);
		backdrop.removeEventListener("wheel", handleWheel);
		backdrop.remove();
	};
}

/**
 * Svelte Action：为任意非 portal 浮层/下拉菜单在同层前置一层全屏透明拦截层，
 * 确保点击菜单外任意区域仅关闭菜单，不误触底层元素。
 */
export function attachDismissBackdrop(
	node: HTMLElement,
	onClose: () => void,
): { update: (next: () => void) => void; destroy: () => void } {
	if (typeof document === "undefined" || !node.parentElement) {
		return { update() {}, destroy() {} };
	}
	let closeFn = onClose;
	const backdrop = document.createElement("div");
	backdrop.className = "chat-context-menu-backdrop";
	backdrop.setAttribute("data-chat-context-backdrop", "");
	backdrop.setAttribute("aria-hidden", "true");
	const nodeZ = Number.parseInt(getComputedStyle(node).zIndex, 10);
	backdrop.style.zIndex = String(
		Number.isFinite(nodeZ) && nodeZ > 1 ? nodeZ - 1 : 39,
	);

	const handlePointerDown = (e: PointerEvent) => {
		e.preventDefault();
		e.stopPropagation();
		if (e.button === 2) return;
		swallowTrailingClick();
		closeFn();
	};
	const swallowEvent = (e: Event) => {
		e.preventDefault();
		e.stopPropagation();
	};
	const handleContextMenu = (e: MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		const { clientX, clientY, shiftKey } = e;
		backdrop.style.pointerEvents = "none";
		closeFn();
		requestAnimationFrame(() => {
			const underlying = document.elementFromPoint(clientX, clientY);
			if (!underlying) return;
			underlying.dispatchEvent(
				new MouseEvent("contextmenu", {
					bubbles: true,
					cancelable: true,
					clientX,
					clientY,
					button: 2,
					shiftKey,
				}),
			);
		});
	};

	backdrop.addEventListener("pointerdown", handlePointerDown);
	backdrop.addEventListener("mousedown", swallowEvent);
	backdrop.addEventListener("click", swallowEvent);
	backdrop.addEventListener("contextmenu", handleContextMenu);
	node.parentElement.insertBefore(backdrop, node);

	return {
		update(next: () => void) {
			closeFn = next;
		},
		destroy() {
			backdrop.removeEventListener("pointerdown", handlePointerDown);
			backdrop.removeEventListener("mousedown", swallowEvent);
			backdrop.removeEventListener("click", swallowEvent);
			backdrop.removeEventListener("contextmenu", handleContextMenu);
			backdrop.remove();
		},
	};
}

export function isEditableContextTarget(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false;
	return Boolean(target.closest("input, textarea, [contenteditable]"));
}

export function collectContextMenuScrollTargets(
	anchorEl?: HTMLElement | null,
): Set<EventTarget> {
	const targets = new Set<EventTarget>();
	if (typeof window !== "undefined") targets.add(window);
	if (typeof document !== "undefined") {
		targets.add(document);
		if (document.documentElement) targets.add(document.documentElement);
		if (document.body) targets.add(document.body);
	}
	for (
		let el: HTMLElement | null = anchorEl ?? null;
		el;
		el = el.parentElement
	) {
		targets.add(el);
	}
	return targets;
}
