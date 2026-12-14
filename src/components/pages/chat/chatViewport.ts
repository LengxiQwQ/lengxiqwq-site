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
	active: Element | null = document.activeElement,
): boolean {
	return (
		active instanceof HTMLElement &&
		(active.tagName === "INPUT" ||
			active.tagName === "TEXTAREA" ||
			active.isContentEditable)
	);
}

export function clearChatKeyboardViewport(): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.removeAttribute("data-chat-keyboard-open");
	root.style.removeProperty("--chat-vv-top");
	root.style.removeProperty("--chat-vv-height");
	root.style.removeProperty("--chat-safe-bottom");
}

/**
 * 移动端 / iOS 软键盘弹出时，将聊天工作台与弹窗层压缩到 visualViewport 可见矩形内，
 * 避免 iOS Safari 向上平推布局视口导致顶栏飞出屏幕、底部与键盘之间出现大片空白。
 */
export function syncChatKeyboardViewport(
	editingInput: boolean = isEditingChatInput(),
): boolean {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return false;
	}
	const root = document.documentElement;
	const vv = window.visualViewport;
	const isMobileOrTouch = window.matchMedia(
		"(width < 768px), (pointer: coarse)",
	).matches;
	if (
		!root.hasAttribute("data-chat-page") ||
		!vv ||
		!isMobileOrTouch ||
		vv.scale > 1.01
	) {
		clearChatKeyboardViewport();
		return false;
	}

	const layoutH = window.innerHeight || root.clientHeight || 0;
	const vvHeight = Math.max(200, Math.round(vv.height));
	const shrink = layoutH - vvHeight;
	const isKeyboardOpen =
		shrink > 110 || (editingInput && (shrink > 48 || vvHeight < 520));

	if (!isKeyboardOpen) {
		clearChatKeyboardViewport();
		return false;
	}

	const rawTop = vv.pageTop ?? window.scrollY + vv.offsetTop;
	const vvTop = Math.max(0, Math.round(rawTop));
	root.setAttribute("data-chat-keyboard-open", "true");
	root.style.setProperty("--chat-vv-top", `${vvTop}px`);
	root.style.setProperty("--chat-vv-height", `${vvHeight}px`);
	root.style.setProperty("--chat-safe-bottom", "0px");
	return true;
}
