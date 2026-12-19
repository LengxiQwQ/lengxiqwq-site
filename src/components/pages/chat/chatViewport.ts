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

export function isEditingChatInput(
	active: Element | null = typeof document !== "undefined"
		? document.activeElement
		: null,
): boolean {
	return (
		active instanceof HTMLElement &&
		(active.isContentEditable || active.matches("input, textarea, select"))
	);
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
	const viewport = window.visualViewport;
	const phone = window.matchMedia("(width < 768px)");
	const mayUseVirtualKeyboard =
		root.hasAttribute("data-is-iphone") ||
		navigator.maxTouchPoints > 0 ||
		window.matchMedia("(width < 768px), (any-pointer: coarse)").matches;
	if (
		!root.hasAttribute("data-chat-page") ||
		!mayUseVirtualKeyboard ||
		!viewport
	) {
		return () => {};
	}

	let normalHeight = Math.max(viewport.height, window.innerHeight);
	let keyboardOpen = false;
	let overlayActive = false;
	let lastHeightPx = "";
	let lastTopPx = "";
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

	const clearKeyboardLayout = (): void => {
		if (!keyboardOpen && !overlayActive && !lastHeightPx && !lastTopPx) return;
		lastHeightPx = "";
		lastTopPx = "";
		overlayActive = false;
		root.removeAttribute("data-chat-keyboard-open");
		root.removeAttribute("data-chat-keyboard-overlay");
		root.style.removeProperty("--chat-visual-height");
		root.style.removeProperty("--chat-visual-top");
		root.style.removeProperty("--chat-vv-height");
		root.style.removeProperty("--chat-vv-top");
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
		const visibleHeight = viewport.height;
		const layoutHeight = window.innerHeight;
		// fixed 面板相对布局视口定位，不能把 Safari 自动滚动的页面距离再加一次。
		const rawTop = viewport.offsetTop;

		// 未打开键盘且无焦点时，随时以当前真实窗口高度刷新基线（适配横竖屏切换与平板分屏拖拽）。
		if (!focused && !keyboardOpen) {
			normalHeight = Math.max(visibleHeight, layoutHeight);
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

		// 聊天输入栏随可见区域逐帧收放，不等键盘遮住一大段后才突然缩小页面。
		const followComposer =
			phone.matches &&
			(activeEl?.closest(".chat-input-dock") || (!focused && overlayActive));
		const hasOverlayKeyboard =
			viewport.scale <= 1.01 &&
			layoutOverlayGap > (followComposer ? 2 : threshold);
		const hasResizedKeyboard =
			focused &&
			viewport.scale <= 1.01 &&
			!hasOverlayKeyboard &&
			baselineGap > threshold;

		// 进入键盘态必须有输入控件聚焦；处于 overlay 键盘态时，只要键盘仍真实覆盖屏幕就保持稳定，
		// 避免点击清空/发送等相邻按钮导致焦点闪断 1 帧而引发跳动。
		const keyboardVisible =
			(focused && (hasOverlayKeyboard || hasResizedKeyboard)) ||
			(keyboardOpen && hasOverlayKeyboard);

		const needsOverlaySync =
			keyboardVisible && (hasOverlayKeyboard || rawTop > 2);

		if (keyboardVisible) {
			const becameOpen = !keyboardOpen;
			const heightChanged = Math.abs(visibleHeight - lastVisibleHeight) > 8;
			const focusChanged = focused && activeEl !== lastFocusedEl;

			if (!keyboardOpen) {
				root.setAttribute("data-chat-keyboard-open", "");
			}

			if (needsOverlaySync) {
				const heightPx = `${Math.max(200, Math.round(visibleHeight * 100) / 100)}px`;
				const topPx = `${Math.max(0, Math.round(rawTop * 100) / 100)}px`;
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
				if (!overlayActive) {
					overlayActive = true;
					root.setAttribute("data-chat-keyboard-overlay", "");
				}
			} else if (overlayActive) {
				overlayActive = false;
				lastHeightPx = "";
				lastTopPx = "";
				root.removeAttribute("data-chat-keyboard-overlay");
				root.style.removeProperty("--chat-visual-height");
				root.style.removeProperty("--chat-visual-top");
				root.style.removeProperty("--chat-vv-height");
				root.style.removeProperty("--chat-vv-top");
			}

			if (becameOpen || heightChanged || focusChanged) {
				scheduleEnsureFocusedVisible();
			}
			lastVisibleHeight = visibleHeight;
			lastFocusedEl = focused ? activeEl : null;
		} else {
			const wasOpen = keyboardOpen;
			clearKeyboardLayout();
			const restingTop = root.hasAttribute("data-chat-native-top") ? 10 : 0;
			if (wasOpen && window.scrollY !== restingTop) {
				// 清除输入法遗留的页面位移，恢复状态栏回顶所需的滚动位置。
				window.scrollTo({ top: restingTop, left: 0, behavior: "instant" });
			}
			if (!focused) {
				normalHeight = Math.max(visibleHeight, layoutHeight);
			} else if (visibleHeight > normalHeight) {
				normalHeight = visibleHeight;
			}
			lastVisibleHeight = visibleHeight;
			lastFocusedEl = null;
		}
		keyboardOpen = keyboardVisible;
	};

	const onOrientationChange = (): void => {
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		normalHeight = Math.max(viewport.height, window.innerHeight);
		sync();
		firstFocusTimer = window.setTimeout(() => {
			if (!isEditingChatInput()) {
				normalHeight = Math.max(viewport.height, window.innerHeight);
			}
			sync();
		}, 200);
	};

	const onFocusChange = (): void => {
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

	let dragTracking = false;
	let dragDismissed = false;
	let dragStartY = 0;
	let dragLastY = 0;
	let dragDockEl: HTMLElement | null = null;

	const findPaneDock = (scrollEl: HTMLElement): HTMLElement | null => {
		const host =
			scrollEl.closest(".chat-panel-center-inner, .chat-thread-panel-body, .chat-thread-modal-body") ??
			document;
		return host.querySelector<HTMLElement>(".chat-input-dock");
	};

	const onTimelineTouchStart = (event: TouchEvent): void => {
		dragTracking = false;
		dragDismissed = false;
		dragDockEl = null;
		if (
			(!keyboardOpen && !isEditingChatInput(document.activeElement)) ||
			event.touches.length !== 1 ||
			!(event.target instanceof Element)
		) {
			return;
		}
		const scroller = event.target.closest<HTMLElement>("[data-chat-message-scroll]");
		if (!scroller) return;
		dragTracking = true;
		dragStartY = event.touches[0].clientY;
		dragLastY = dragStartY;
		dragDockEl = findPaneDock(scroller);
	};

	const onTimelineTouchMove = (event: TouchEvent): void => {
		if (!dragTracking || dragDismissed || event.touches.length !== 1) return;
		const active = document.activeElement;
		if (!(active instanceof HTMLElement) || !isEditingChatInput(active)) {
			dragTracking = false;
			return;
		}
		const curY = event.touches[0].clientY;
		const movingDown = curY - dragStartY > 24 && curY >= dragLastY - 2;
		dragLastY = curY;
		if (!movingDown) return;

		const viewportBottom = viewport.offsetTop + viewport.height;
		const dockTop = dragDockEl?.getBoundingClientRect().top;
		const dismissY =
			dockTop !== undefined
				? Math.min(dockTop + 36, viewportBottom - 18)
				: viewportBottom - 24;
		if (curY >= dismissY) {
			dragDismissed = true;
			dragTracking = false;
			active.blur();
		}
	};

	const onTimelineTouchEnd = (): void => {
		dragTracking = false;
		dragDismissed = false;
		dragDockEl = null;
	};

	viewport.addEventListener("resize", sync, { passive: true });
	viewport.addEventListener("scroll", sync, { passive: true });
	window.addEventListener("resize", sync, { passive: true });
	window.addEventListener("orientationchange", onOrientationChange);
	window.addEventListener("pageshow", onFocusChange);
	document.addEventListener("focusin", onFocusChange);
	document.addEventListener("focusout", onFocusChange);
	document.addEventListener("touchstart", onTimelineTouchStart, {
		passive: true,
		capture: true,
	});
	document.addEventListener("touchmove", onTimelineTouchMove, {
		passive: true,
		capture: true,
	});
	document.addEventListener("touchend", onTimelineTouchEnd, {
		passive: true,
		capture: true,
	});
	document.addEventListener("touchcancel", onTimelineTouchEnd, {
		passive: true,
		capture: true,
	});
	sync();

	return () => {
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		if (scrollEnsureRaf) window.cancelAnimationFrame(scrollEnsureRaf);
		viewport.removeEventListener("resize", sync);
		viewport.removeEventListener("scroll", sync);
		window.removeEventListener("resize", sync);
		window.removeEventListener("orientationchange", onOrientationChange);
		window.removeEventListener("pageshow", onFocusChange);
		document.removeEventListener("focusin", onFocusChange);
		document.removeEventListener("focusout", onFocusChange);
		document.removeEventListener("touchstart", onTimelineTouchStart, true);
		document.removeEventListener("touchmove", onTimelineTouchMove, true);
		document.removeEventListener("touchend", onTimelineTouchEnd, true);
		document.removeEventListener("touchcancel", onTimelineTouchEnd, true);
		clearKeyboardLayout();
		keyboardOpen = false;
	};
}
