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
 * 仍对应原来的 layout viewport。键盘出现时将聊天工作台与弹窗层压缩到可见区域，
 * 收起时交还给原有 100dvh 响应式布局，避免常驻像素高度、顶栏飞出与底部大片空白。
 *
 * 仅在聊天页移动端或触控设备运行，事件与内联变量都在卸载时清理。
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
	let frame = 0;
	let firstFocusTimer = 0;
	let lastFocusTimer = 0;

	const clearKeyboardLayout = (): void => {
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
			return;
		}

		const focused = isEditingChatInput();
		const visibleHeight = viewport.height;
		// 地址栏展开通常只改变几十像素；键盘才会明显压缩可见区域。
		const threshold = Math.max(120, normalHeight * 0.16);
		const keyboardVisible =
			focused &&
			viewport.scale <= 1.01 &&
			normalHeight - visibleHeight > threshold;

		if (keyboardVisible) {
			const heightPx = `${Math.max(200, Math.round(visibleHeight * 100) / 100)}px`;
			// pageTop 同时考虑 Safari 因输入框聚焦而移动的文档视口。
			const rawTop = viewport.pageTop ?? window.scrollY + viewport.offsetTop;
			const topPx = `${Math.max(0, Math.round(rawTop * 100) / 100)}px`;
			root.style.setProperty("--chat-visual-height", heightPx);
			root.style.setProperty("--chat-visual-top", topPx);
			root.style.setProperty("--chat-vv-height", heightPx);
			root.style.setProperty("--chat-vv-top", topPx);
			root.style.setProperty("--chat-safe-bottom", "0px");
			root.setAttribute("data-chat-keyboard-open", "");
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

	const schedule = (): void => {
		if (frame) return;
		frame = window.requestAnimationFrame(() => {
			frame = 0;
			sync();
		});
	};

	const onFocusChange = (): void => {
		schedule();
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		// iOS 的 focus、键盘动画与 visualViewport.resize 并非同时发生。
		firstFocusTimer = window.setTimeout(schedule, 120);
		lastFocusTimer = window.setTimeout(schedule, 420);
	};

	viewport.addEventListener("resize", schedule, { passive: true });
	viewport.addEventListener("scroll", schedule, { passive: true });
	window.addEventListener("resize", schedule, { passive: true });
	window.addEventListener("pageshow", onFocusChange);
	document.addEventListener("focusin", onFocusChange);
	document.addEventListener("focusout", onFocusChange);
	sync();

	return () => {
		window.cancelAnimationFrame(frame);
		window.clearTimeout(firstFocusTimer);
		window.clearTimeout(lastFocusTimer);
		viewport.removeEventListener("resize", schedule);
		viewport.removeEventListener("scroll", schedule);
		window.removeEventListener("resize", schedule);
		window.removeEventListener("pageshow", onFocusChange);
		document.removeEventListener("focusin", onFocusChange);
		document.removeEventListener("focusout", onFocusChange);
		clearKeyboardLayout();
	};
}
