/**
 * 聊天室移动端单栏布局媒体查询：
 * 覆盖常规竖屏手机（< 768px）与触屏横屏手机（如 Face ID iPhone 横屏 812~956px 宽、高度 < 500px），
 * 同时排除大屏平板弹软键盘（width >= 1024px）与桌面端压扁浏览器窗口（hover: hover / pointer: fine）。
 */
export const CHAT_MOBILE_MEDIA_QUERY: string =
	"(width < 768px), (height < 500px) and (width < 1024px) and (hover: none) and (pointer: coarse)";

export const CHAT_COMPACT_ATTR: string = "data-chat-compact";
export const CHAT_KEYBOARD_OPEN_ATTR: string = "data-chat-keyboard-open";
export const CHAT_COMPACT_CHANGE_EVENT: string = "lx-chat-compact-change";

export interface ChatCompactLatchController {
	readonly compact: boolean;
	sync: (computedCompact: boolean, keyboardOpen?: boolean) => boolean;
	reset: () => void;
}

export function isChatKeyboardOpen(
	root: Element | null = typeof document !== "undefined"
		? document.documentElement
		: null,
): boolean {
	return Boolean(root?.hasAttribute(CHAT_KEYBOARD_OPEN_ATTR));
}

export function readChatCompactState(
	fallback: boolean,
	root: Element | null = typeof document !== "undefined"
		? document.documentElement
		: null,
): boolean {
	if (!root) return fallback;
	const attr = root.getAttribute(CHAT_COMPACT_ATTR);
	if (attr === "true") return true;
	if (attr === "false") return false;
	return fallback;
}

/**
 * 软键盘期间锁存 `data-chat-compact` 状态：
 * - 当 `data-chat-keyboard-open` 存在（或调用方显式标明键盘激活）时，保持当前锁存值不变，
 *   防止平板/手机 `resizes-content` 软键盘压缩可视高度触发 `< 500px` 跨断点翻转并卸载输入框；
 * - 待键盘真正关闭后再恢复实时重算并写回 `data-chat-compact`。
 */
export function createChatCompactLatch(
	root: Pick<
		Element,
		"getAttribute" | "hasAttribute" | "setAttribute" | "removeAttribute"
	>,
	initialCompact: boolean,
): ChatCompactLatchController {
	let latchedCompact = initialCompact;
	const apply = (value: boolean): void => {
		latchedCompact = value;
		root.setAttribute(CHAT_COMPACT_ATTR, value ? "true" : "false");
	};
	if (!root.hasAttribute(CHAT_KEYBOARD_OPEN_ATTR)) {
		apply(initialCompact);
	} else {
		const existing = root.getAttribute(CHAT_COMPACT_ATTR);
		if (existing === "true" || existing === "false") {
			latchedCompact = existing === "true";
		} else {
			apply(initialCompact);
		}
	}
	return {
		get compact(): boolean {
			return latchedCompact;
		},
		sync(computedCompact: boolean, keyboardOpen?: boolean): boolean {
			const isLocked =
				keyboardOpen === true || root.hasAttribute(CHAT_KEYBOARD_OPEN_ATTR);
			if (isLocked) {
				return latchedCompact;
			}
			const nextAttr = computedCompact ? "true" : "false";
			if (
				computedCompact !== latchedCompact ||
				root.getAttribute(CHAT_COMPACT_ATTR) !== nextAttr
			) {
				apply(computedCompact);
			}
			return latchedCompact;
		},
		reset(): void {
			root.removeAttribute(CHAT_COMPACT_ATTR);
		},
	};
}

/** 与面板共用系统给出的底部距离，旋转屏幕后重新读取。 */
export function chatBottomInset(): number {
	return (
		Number.parseFloat(
			getComputedStyle(document.documentElement).getPropertyValue(
				"--chat-safe-bottom",
			),
		) || 0
	);
}

export function startsInBottomInset(touch: Touch): boolean {
	const inset = chatBottomInset();
	return inset > 0 && touch.clientY >= window.innerHeight - inset;
}

const NON_TEXT_INPUT_TYPES = new Set([
	"button",
	"checkbox",
	"color",
	"file",
	"hidden",
	"image",
	"radio",
	"range",
	"reset",
	"submit",
]);

export function isEditingChatInput(
	active: Element | null = typeof document !== "undefined"
		? document.activeElement
		: null,
): boolean {
	if (!(active instanceof HTMLElement)) return false;
	if (!active.closest("#chat-page, #chat-modal-layer")) return false;
	if (active.isContentEditable) return true;
	if (
		active instanceof HTMLTextAreaElement ||
		active instanceof HTMLSelectElement
	) {
		return true;
	}
	if (active instanceof HTMLInputElement) {
		return !NON_TEXT_INPUT_TYPES.has(active.type.toLowerCase());
	}
	return false;
}

/**
 * 向上查找聚焦输入控件所在的最近内部垂直滚动容器（止于工作台/弹窗根部，绝不滚动 html/body）。
 */
function findNearestInternalScrollContainer(
	el: HTMLElement,
): HTMLElement | null {
	let cur = el.parentElement;
	while (
		cur &&
		cur !== document.body &&
		cur !== document.documentElement &&
		cur.id !== "content-panel" &&
		cur.id !== "chat-page" &&
		cur.id !== "chat-modal-layer"
	) {
		const style = getComputedStyle(cur);
		const overflowY = style.overflowY;
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			cur.scrollHeight > cur.clientHeight + 1
		) {
			return cur;
		}
		cur = cur.parentElement;
	}
	return null;
}

/**
 * 容器因软键盘变矮后，若当前聚焦的输入框被内部滚动容器的新底边或键盘截断，
 * 仅调整其最近内部滚动容器的 scrollTop，绝不触碰 window.scrollY（防止顶栏飞出）。
 * 位于底部固定输入栏（.chat-input-dock）内的主/线程输入框天然贴键盘上沿，无需滚动。
 */
function ensureFocusedInputVisible(viewport: VisualViewport): void {
	const active = document.activeElement;
	if (!(active instanceof HTMLElement) || !isEditingChatInput(active)) {
		return;
	}
	if (active.closest(".chat-input-dock")) {
		return;
	}
	const scroller = findNearestInternalScrollContainer(active);
	if (!scroller) {
		return;
	}

	const scrollerRect = scroller.getBoundingClientRect();
	const targetRect = active.getBoundingClientRect();
	if (scrollerRect.height <= 0 || targetRect.height <= 0) {
		return;
	}

	const visualTop = viewport.offsetTop;
	const visualBottom = viewport.offsetTop + viewport.height;
	const visibleTop = Math.max(scrollerRect.top, visualTop);
	const visibleBottom = Math.min(scrollerRect.bottom, visualBottom);
	if (visibleBottom <= visibleTop) {
		return;
	}

	const marginTop = 16;
	const marginBottom = 20;
	let delta = 0;

	if (targetRect.bottom + marginBottom > visibleBottom) {
		delta = targetRect.bottom + marginBottom - visibleBottom;
		// 避免单次滚过头把超长输入框顶部顶出可视区上沿
		const maxUpward = Math.max(0, targetRect.top - (visibleTop + marginTop));
		if (
			delta > maxUpward &&
			targetRect.height + marginTop + marginBottom > visibleBottom - visibleTop
		) {
			delta = maxUpward;
		}
	} else if (targetRect.top - marginTop < visibleTop) {
		delta = targetRect.top - marginTop - visibleTop;
	}

	if (Math.abs(delta) > 1) {
		const maxScrollTop = Math.max(
			0,
			scroller.scrollHeight - scroller.clientHeight,
		);
		scroller.scrollTop = Math.min(
			maxScrollTop,
			Math.max(0, scroller.scrollTop + delta),
		);
	}
}

/**
 * 移动端 / 平板软键盘视口同步：
 * 1. 遵循 MDN / Chrome / WebKit 规范：现代移动浏览器默认 resizes-visual（只缩 visualViewport，
 *    不缩 100dvh layoutViewport），同时兼容原生 resizes-content 浏览器不重复干预；
 * 2. 区分 data-chat-keyboard-open（软键盘已打开：清安全区 + 聚焦滚入内部容器）与
 *    data-chat-keyboard-overlay（浏览器未缩 layoutViewport：启用 visualViewport 几何避让）；
 * 3. 在平板多栏（>=768px）下配合 CSS :focus-within 仅让聚焦那一栏或弹窗避让键盘，
 *    并在容器收缩完成后自动把聚焦输入框滚入其内部滚动容器，杜绝遮挡与跨栏乱跳。
 */
export function installChatKeyboardViewport(): () => void {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return () => {};
	}
	const root = document.documentElement;
	if (!root.hasAttribute("data-chat-page")) {
		return () => {};
	}
	const viewport = window.visualViewport;
	const mobileQuery = window.matchMedia(CHAT_MOBILE_MEDIA_QUERY);
	// Batch C3 迁完 24 处聊天 CSS 紧凑断点媒体查询前，暂不在运行时锁存写入会与未迁 CSS 偏离的 html[data-chat-compact]，
	// 避免 JS 多栏与 CSS 单栏脑裂；保留纯函数 createChatCompactLatch 供 Batch C3 与样式原子启用。
	const mayUseVirtualKeyboard =
		root.hasAttribute("data-is-iphone") ||
		navigator.maxTouchPoints > 0 ||
		window.matchMedia("(width < 768px), (any-pointer: coarse)").matches;
	if (!mayUseVirtualKeyboard || !viewport) {
		return () => {};
	}

	let normalHeight = Math.max(viewport.height, window.innerHeight);
	let lastIdleHeight = viewport.height;
	let focusHoldUntil = 0;
	let focusCeilingHeight = 0;
	let keyboardOpen = false;
	let overlayActive = false;
	let lastHeightPx = "";
	let lastTopPx = "";
	let lastOffsetTopPx = "";
	let lastVisibleHeight = viewport.height;
	let lastFocusedEl: Element | null = null;
	let firstFocusTimer = 0;
	let lastFocusTimer = 0;
	let scrollEnsureRaf = 0;

	const scheduleEnsureFocusedVisible = (): void => {
		if (scrollEnsureRaf) window.cancelAnimationFrame(scrollEnsureRaf);
		scrollEnsureRaf = window.requestAnimationFrame(() => {
			scrollEnsureRaf = 0;
			if (!keyboardOpen || !root.hasAttribute("data-chat-page")) return;
			ensureFocusedInputVisible(viewport);
		});
	};

	const clearOverlayVariables = (): void => {
		if (!overlayActive && !lastHeightPx && !lastTopPx && !lastOffsetTopPx) {
			return;
		}
		lastHeightPx = "";
		lastTopPx = "";
		lastOffsetTopPx = "";
		overlayActive = false;
		root.removeAttribute("data-chat-keyboard-overlay");
		root.style.removeProperty("--chat-visual-height");
		root.style.removeProperty("--chat-visual-top");
		root.style.removeProperty("--chat-vv-height");
		root.style.removeProperty("--chat-vv-top");
		root.style.removeProperty("--chat-vv-offset-top");
	};

	const clearKeyboardLayout = (): void => {
		if (
			!keyboardOpen &&
			!overlayActive &&
			!lastHeightPx &&
			!lastTopPx &&
			!lastOffsetTopPx
		) {
			return;
		}
		root.removeAttribute("data-chat-keyboard-open");
		clearOverlayVariables();
	};

	const sync = (): void => {
		if (!root.hasAttribute("data-chat-page")) {
			clearKeyboardLayout();
			keyboardOpen = false;
			lastFocusedEl = null;
			return;
		}

		const activeEl = document.activeElement;
		const focused = isEditingChatInput(activeEl);
		const activeInSiteOverlay = Boolean(
			activeEl instanceof Element &&
				activeEl.closest(
					"#site-overlay-layer, #theme-chrome-top, #navbar-wrapper",
				),
		);
		const visibleHeight = viewport.height;
		const layoutHeight = window.innerHeight;
		// 移动端/触屏下 #content-panel 与弹窗层为 position: absolute（相对 body 文档原点），
		// 仅在实际为 position: fixed 时才使用相对布局视口的 offsetTop。
		const positionedEl = root.hasAttribute("data-chat-modal-open")
			? document.getElementById("chat-modal-layer")
			: document.getElementById("content-panel");
		const isFixedContainer =
			positionedEl !== null &&
			getComputedStyle(positionedEl).position === "fixed";
		const rawTop = isFixedContainer
			? viewport.offsetTop
			: (viewport.pageTop ?? window.scrollY + viewport.offsetTop);

		// 未打开键盘且无焦点时，随时以当前真实窗口高度刷新基线（适配横竖屏切换与平板分屏拖拽）。
		if (!focused && !keyboardOpen && !overlayActive) {
			normalHeight = Math.max(visibleHeight, layoutHeight);
			lastIdleHeight = visibleHeight;
			focusCeilingHeight = 0;
			focusHoldUntil = 0;
		} else if (layoutHeight > normalHeight) {
			// 首次聚焦输入法时 Safari 可能先收起底部地址栏使 layout viewport 变高，先对齐基线。
			normalHeight = layoutHeight;
		}

		// 地址栏展开/收起通常只改变 40~90px；软键盘才会明显压缩可见区域。
		const threshold = Math.max(
			130,
			Math.min(220, Math.max(layoutHeight, normalHeight) * 0.18),
		);
		const layoutOverlayGap = Math.max(0, layoutHeight - visibleHeight);
		const baselineGap = Math.max(0, normalHeight - visibleHeight);

		const hasOverlayKeyboard =
			viewport.scale <= 1.01 && layoutOverlayGap > threshold;
		const hasResizedKeyboard =
			focused &&
			viewport.scale <= 1.01 &&
			!hasOverlayKeyboard &&
			baselineGap > threshold;

		// 进入键盘态必须有输入控件聚焦；处于 overlay 键盘态时，只要键盘仍真实覆盖屏幕且焦点未切入站点外部浮层就保持稳定，
		// 避免点击清空/发送等相邻按钮导致焦点闪断 1 帧而引发跳动。
		const keyboardVisible =
			(focused && (hasOverlayKeyboard || hasResizedKeyboard)) ||
			(keyboardOpen && hasOverlayKeyboard && !activeInSiteOverlay);

		// 手机单栏冷启动弹键盘（刚进页首次聚焦或从系统附件面板返回后）：
		// Safari 会先收起底部地址栏令 100dvh 瞬时变高（底栏先往下掉一帧），或先产生 offsetTop 位移再缩 height。
		// 在 focusin 首帧即按聚焦前高度预锁定容器上限，保证键盘弹出全程单调上移、零掉帧闪烁；若为外接实体键盘则在超时后自动释放。
		if (hasOverlayKeyboard || !focused) {
			focusCeilingHeight = 0;
			focusHoldUntil = 0;
		}
		const inMobileFocusWarmup =
			focused && mobileQuery.matches && performance.now() < focusHoldUntil;
		const wasOverlayActive = overlayActive;
		const needsOverlaySync =
			viewport.scale <= 1.01 &&
			((focused &&
				(hasOverlayKeyboard ||
					inMobileFocusWarmup ||
					layoutOverlayGap > 24 ||
					rawTop > 1)) ||
				(overlayActive &&
					!activeInSiteOverlay &&
					(hasOverlayKeyboard || layoutOverlayGap > 4 || rawTop > 1)));

		if (needsOverlaySync) {
			const effectiveVisibleHeight =
				focusCeilingHeight > 0 && mobileQuery.matches
					? Math.min(visibleHeight, focusCeilingHeight)
					: visibleHeight;
			const heightPx = `${Math.max(120, Math.round(effectiveVisibleHeight * 100) / 100)}px`;
			const topPx = `${Math.max(0, Math.round(rawTop * 100) / 100)}px`;
			const offsetTopPx = `${Math.max(0, Math.round(viewport.offsetTop * 100) / 100)}px`;
			if (heightPx !== lastHeightPx) {
				lastHeightPx = heightPx;
				root.style.setProperty("--chat-visual-height", heightPx);
				root.style.setProperty("--chat-vv-height", heightPx);
			}
			if (topPx !== lastTopPx) {
				lastTopPx = topPx;
				root.style.setProperty("--chat-visual-top", topPx);
				root.style.setProperty("--chat-vv-top", topPx);
			}
			if (offsetTopPx !== lastOffsetTopPx) {
				lastOffsetTopPx = offsetTopPx;
				root.style.setProperty("--chat-vv-offset-top", offsetTopPx);
			}
			if (!overlayActive) {
				overlayActive = true;
				root.setAttribute("data-chat-keyboard-overlay", "");
			}
		} else {
			clearOverlayVariables();
		}

		const wasOpen = keyboardOpen;
		if (keyboardVisible) {
			const becameOpen = !keyboardOpen;
			const heightChanged = Math.abs(visibleHeight - lastVisibleHeight) > 8;
			const focusChanged = focused && activeEl !== lastFocusedEl;

			if (!keyboardOpen) {
				root.setAttribute(CHAT_KEYBOARD_OPEN_ATTR, "");
			}
			if (becameOpen || heightChanged || focusChanged) {
				scheduleEnsureFocusedVisible();
			}
			lastVisibleHeight = visibleHeight;
			lastFocusedEl = focused ? activeEl : null;
		} else {
			if (wasOpen) {
				root.removeAttribute(CHAT_KEYBOARD_OPEN_ATTR);
			}
			if (
				(wasOpen || wasOverlayActive) &&
				!needsOverlaySync &&
				window.scrollY !== 0
			) {
				// iOS 输入法关闭后偶尔遗留整页位移，使标题钻进状态栏。
				window.scrollTo({ top: 0, left: 0, behavior: "instant" });
			}
			if (!needsOverlaySync) {
				focusCeilingHeight = 0;
				focusHoldUntil = 0;
				if (!focused) {
					normalHeight = Math.max(visibleHeight, layoutHeight);
					lastIdleHeight = visibleHeight;
				} else if (visibleHeight > normalHeight) {
					normalHeight = visibleHeight;
				}
			}
			lastVisibleHeight = visibleHeight;
			lastFocusedEl = null;
		}
		keyboardOpen = keyboardVisible;
	};

	const onOrientationChange = (): void => {
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		focusCeilingHeight = 0;
		focusHoldUntil = 0;
		normalHeight = Math.max(viewport.height, window.innerHeight);
		lastIdleHeight = viewport.height;
		sync();
		firstFocusTimer = window.setTimeout(() => {
			if (!isEditingChatInput()) {
				normalHeight = Math.max(viewport.height, window.innerHeight);
				lastIdleHeight = viewport.height;
			}
			sync();
		}, 200);
	};

	const onFocusChange = (event?: Event): void => {
		if (
			event?.type === "focusin" &&
			!keyboardOpen &&
			!overlayActive &&
			mobileQuery.matches &&
			isEditingChatInput(document.activeElement)
		) {
			focusCeilingHeight = Math.max(
				120,
				Math.min(lastIdleHeight, viewport.height),
			);
			focusHoldUntil = performance.now() + 380;
		} else if (
			event?.type === "focusout" &&
			!isEditingChatInput(document.activeElement)
		) {
			focusHoldUntil = 0;
		}
		sync();
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		// iOS 的 focus、键盘动画与 visualViewport.resize 并非同时发生，兜底复核终态并校准滚动位置。
		firstFocusTimer = window.setTimeout(() => {
			sync();
			if (keyboardOpen) scheduleEnsureFocusedVisible();
		}, 140);
		lastFocusTimer = window.setTimeout(() => {
			sync();
			if (keyboardOpen) scheduleEnsureFocusedVisible();
		}, 420);
	};

	viewport.addEventListener("resize", sync, { passive: true });
	viewport.addEventListener("scroll", sync, { passive: true });
	window.addEventListener("resize", sync, { passive: true });
	mobileQuery.addEventListener("change", sync);
	window.addEventListener("orientationchange", onOrientationChange);
	window.addEventListener("pageshow", onFocusChange);
	document.addEventListener("focusin", onFocusChange);
	document.addEventListener("focusout", onFocusChange);
	sync();

	return () => {
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		if (scrollEnsureRaf) window.cancelAnimationFrame(scrollEnsureRaf);
		viewport.removeEventListener("resize", sync);
		viewport.removeEventListener("scroll", sync);
		window.removeEventListener("resize", sync);
		mobileQuery.removeEventListener("change", sync);
		window.removeEventListener("orientationchange", onOrientationChange);
		window.removeEventListener("pageshow", onFocusChange);
		document.removeEventListener("focusin", onFocusChange);
		document.removeEventListener("focusout", onFocusChange);
		clearKeyboardLayout();
		keyboardOpen = false;
	};
}
