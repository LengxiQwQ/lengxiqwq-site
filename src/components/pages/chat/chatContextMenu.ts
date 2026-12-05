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
	const vh = window.innerHeight || 800;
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

export function isCoarseOrMobileViewport(): boolean {
	if (
		typeof window === "undefined" ||
		typeof window.matchMedia !== "function"
	) {
		return false;
	}
	return window.matchMedia("(width < 768px), (pointer: coarse)").matches;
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
