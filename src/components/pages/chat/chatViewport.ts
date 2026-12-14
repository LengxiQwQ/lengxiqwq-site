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
 * 移动端 / iOS Safari/PWA 的输入法可能只缩放 visual viewport，而 100dvh
 * 仍对应原来的 layout viewport。键盘出现时同步更新可见矩形变量，
 * 收起时交还给原有 100dvh 响应式布局，避免常驻像素高度、顶栏飞出与底部大片空白。
 *
 * 直接在 visualViewport 回调中同帧同步（并做值去重），避免 rAF 滞后一帧引起的动画抽搐。
 */
export function installChatKeyboardViewport(): () => void {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return () => {};
	}
	const root = document.documentElement;
	const viewport = window.visualViewport;
	const isMobileOrTouch =
		root.hasAttribute("data-is-iphone") ||
		window.matchMedia("(width < 768px), (pointer: coarse)").matches;
	if (!root.hasAttribute("data-chat-page") || !isMobileOrTouch || !viewport) {
		return () => {};
	}

	let normalHeight = Math.max(viewport.height, window.innerHeight);
	let keyboardOpen = false;
	let lastHeightPx = "";
	let lastTopPx = "";
	let firstFocusTimer = 0;
	let lastFocusTimer = 0;

	const clearKeyboardLayout = (): void => {
		if (!keyboardOpen && !lastHeightPx && !lastTopPx) return;
		lastHeightPx = "";
		lastTopPx = "";
		root.removeAttribute("data-chat-keyboard-open");
		root.style.removeProperty("--chat-visual-height");
		root.style.removeProperty("--chat-visual-top");
		root.style.removeProperty("--chat-vv-height");
		root.style.removeProperty("--chat-vv-top");
		root.style.removeProperty("--chat-safe-bottom");
	};

	const sync = (): void => {
		if (!root.hasAttribute("data-chat-page")) {
			clearKeyboardLayout();
			keyboardOpen = false;
			return;
		}

		const focused = isEditingChatInput();
		const visibleHeight = viewport.height;
		// 首次聚焦输入法时 Safari 可能先收起底部地址栏使 layout viewport 变高，先对齐基线。
		if (window.innerHeight > normalHeight) {
			normalHeight = window.innerHeight;
		}
		// 地址栏展开/收起通常只改变几十像素；键盘才会明显压缩可见区域。
		const threshold = Math.max(140, normalHeight * 0.18);
		const keyboardVisible =
			focused &&
			viewport.scale <= 1.01 &&
			normalHeight - visibleHeight > threshold;

		if (keyboardVisible) {
			const heightPx = `${Math.max(200, Math.round(visibleHeight * 100) / 100)}px`;
			// pageTop 同时考虑 Safari 因输入框聚焦而移动的文档视口。
			const rawTop = viewport.pageTop ?? window.scrollY + viewport.offsetTop;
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
			if (!keyboardOpen) {
				root.style.setProperty("--chat-safe-bottom", "0px");
				root.setAttribute("data-chat-keyboard-open", "");
			}
		} else {
			clearKeyboardLayout();
			if (keyboardOpen && window.scrollY !== 0) {
				// iOS 输入法关闭后偶尔遗留整页位移，使标题钻进状态栏。
				window.scrollTo({ top: 0, left: 0, behavior: "instant" });
			}
			if (!focused && visibleHeight >= normalHeight - 100) {
				normalHeight = Math.max(visibleHeight, window.innerHeight);
			} else if (visibleHeight > normalHeight) {
				normalHeight = visibleHeight;
			}
		}
		keyboardOpen = keyboardVisible;
	};

	const onFocusChange = (): void => {
		sync();
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		// iOS 的 focus、键盘动画与 visualViewport.resize 并非同时发生，兜底复核终态。
		firstFocusTimer = window.setTimeout(sync, 120);
		lastFocusTimer = window.setTimeout(sync, 420);
	};

	viewport.addEventListener("resize", sync, { passive: true });
	viewport.addEventListener("scroll", sync, { passive: true });
	window.addEventListener("resize", sync, { passive: true });
	window.addEventListener("pageshow", onFocusChange);
	document.addEventListener("focusin", onFocusChange);
	document.addEventListener("focusout", onFocusChange);
	sync();

	return () => {
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		viewport.removeEventListener("resize", sync);
		viewport.removeEventListener("scroll", sync);
		window.removeEventListener("resize", sync);
		window.removeEventListener("pageshow", onFocusChange);
		document.removeEventListener("focusin", onFocusChange);
		document.removeEventListener("focusout", onFocusChange);
		clearKeyboardLayout();
		keyboardOpen = false;
	};
}
