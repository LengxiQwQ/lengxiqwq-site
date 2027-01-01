/**
 * 流萤壁纸键盘/触屏交互统一门控（纯函数模块，供 WallpaperSection.astro 与离线单测复用）
 */

export interface WallpaperGuardStyleLike {
	overflow?: string;
	overflowX?: string;
	overflowY?: string;
}

export interface WallpaperGuardElementLike {
	nodeType?: number;
	tagName?: string;
	isContentEditable?: boolean;
	parentElement?: WallpaperGuardElementLike | null;
	scrollWidth?: number;
	clientWidth?: number;
	style?: WallpaperGuardStyleLike;
	classList?: {
		contains(token: string): boolean;
	};
	hasAttribute?(name: string): boolean;
	getAttribute?(name: string): string | null;
	closest?(selector: string): WallpaperGuardElementLike | null;
}

export interface WallpaperGuardDocumentLike {
	documentElement?: WallpaperGuardElementLike | null;
	body?: WallpaperGuardElementLike | null;
	activeElement?: WallpaperGuardElementLike | null;
	querySelector?(selector: string): WallpaperGuardElementLike | null;
	querySelectorAll?(
		selector: string,
	): ArrayLike<WallpaperGuardElementLike> | Iterable<WallpaperGuardElementLike>;
}

export interface WallpaperKeyEventLike {
	key: string;
	defaultPrevented?: boolean;
	isComposing?: boolean;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
	target?: unknown;
}

export interface WallpaperTouchPointLike {
	identifier?: number;
	screenX?: number;
	screenY?: number;
	clientX?: number;
	clientY?: number;
}

export interface WallpaperTouchEventLike {
	defaultPrevented?: boolean;
	target?: unknown;
	touches?: ArrayLike<WallpaperTouchPointLike> | null;
	changedTouches?: ArrayLike<WallpaperTouchPointLike> | null;
}

export interface WallpaperTouchStartState {
	identifier: number | null;
	startX: number;
	startY: number;
}

export interface WallpaperHostContext {
	doc?: WallpaperGuardDocumentLike | null;
	isBannerWallpaperMode: boolean;
	isCarouselEnabled: boolean;
	hasMultipleAllowedWallpapers: boolean;
	getComputedStyleFn?: ((el: Element) => CSSStyleDeclaration) | null;
}

export type WallpaperKeyAction = "next" | "prev" | "toggle-play" | null;
export type WallpaperSwipeAction = "next" | "prev" | null;

export const WALLPAPER_SWIPE_MIN_DX: number = 50;
export const WALLPAPER_SWIPE_AXIS_RATIO: number = 1.5;

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const EDITABLE_ROLES = new Set(["textbox", "combobox", "searchbox"]);
const EDITABLE_SELECTOR =
	'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="searchbox"]';

const SPACE_INTERACTIVE_TAGS = new Set([
	"BUTTON",
	"A",
	"SUMMARY",
	"LABEL",
	"AUDIO",
	"VIDEO",
]);
const SPACE_INTERACTIVE_ROLES = new Set([
	"button",
	"link",
	"checkbox",
	"radio",
	"switch",
	"tab",
	"menuitem",
	"menuitemcheckbox",
	"menuitemradio",
	"option",
	"slider",
]);
const SPACE_INTERACTIVE_SELECTOR =
	'button, a, summary, label, audio, video, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="slider"]';

const ARROW_INTERACTIVE_SELECTOR = '[role="slider"]';

const CLOSED_OR_HIDDEN_ANCESTOR_SELECTOR =
	'.float-panel-closed, [inert], [aria-hidden="true"], [hidden]';

function toGuardElement(node: unknown): WallpaperGuardElementLike | null {
	if (!node || typeof node !== "object") return null;
	const candidate = node as WallpaperGuardElementLike;
	if (candidate.nodeType === 3) {
		return candidate.parentElement ?? null;
	}
	if (
		typeof candidate.tagName === "string" ||
		typeof candidate.closest === "function" ||
		typeof candidate.getAttribute === "function" ||
		typeof candidate.hasAttribute === "function" ||
		candidate.isContentEditable === true
	) {
		return candidate;
	}
	return candidate.parentElement ?? null;
}

function safeQuerySelector(
	doc: WallpaperGuardDocumentLike,
	selector: string,
): WallpaperGuardElementLike | null {
	if (typeof doc.querySelector !== "function") return null;
	try {
		return doc.querySelector(selector);
	} catch {
		return null;
	}
}

function toElementList(
	collection:
		| ArrayLike<WallpaperGuardElementLike>
		| Iterable<WallpaperGuardElementLike>
		| null
		| undefined,
): WallpaperGuardElementLike[] {
	if (!collection) return [];
	if (
		typeof (collection as Iterable<WallpaperGuardElementLike>)[
			Symbol.iterator
		] === "function"
	) {
		return Array.from(collection as Iterable<WallpaperGuardElementLike>);
	}
	return Array.from(collection as ArrayLike<WallpaperGuardElementLike>);
}

function hasEditableSelf(el: WallpaperGuardElementLike): boolean {
	if (el.isContentEditable === true) return true;
	const tag = el.tagName?.toUpperCase() ?? "";
	if (EDITABLE_TAGS.has(tag)) return true;
	if (el.hasAttribute?.("contenteditable")) {
		const attrVal = el.getAttribute?.("contenteditable")?.toLowerCase();
		if (attrVal !== "false") return true;
	}
	const role = el.getAttribute?.("role")?.toLowerCase() ?? "";
	return EDITABLE_ROLES.has(role);
}

function hasSpaceInteractiveSelf(el: WallpaperGuardElementLike): boolean {
	const tag = el.tagName?.toUpperCase() ?? "";
	if (SPACE_INTERACTIVE_TAGS.has(tag)) return true;
	const role = el.getAttribute?.("role")?.toLowerCase() ?? "";
	return SPACE_INTERACTIVE_ROLES.has(role);
}

function isHiddenOrInertOverlay(el: WallpaperGuardElementLike): boolean {
	if (el.hasAttribute?.("hidden") || el.hasAttribute?.("inert")) return true;
	if (el.getAttribute?.("aria-hidden") === "true") return true;
	if (el.classList?.contains("float-panel-closed")) return true;
	if (
		typeof el.closest === "function" &&
		el.closest(CLOSED_OR_HIDDEN_ANCESTOR_SELECTOR)
	) {
		return true;
	}
	let parent = el.parentElement ?? null;
	while (parent) {
		if (
			parent.hasAttribute?.("hidden") ||
			parent.hasAttribute?.("inert") ||
			parent.getAttribute?.("aria-hidden") === "true" ||
			parent.classList?.contains("float-panel-closed")
		) {
			return true;
		}
		parent = parent.parentElement ?? null;
	}
	return false;
}

/**
 * 判断宿主是否处于聊天/全屏工作区模式
 */
export function isWorkspaceHost(
	root: WallpaperGuardElementLike | null | undefined,
): boolean {
	if (!root) return false;
	return (
		root.getAttribute?.("data-scroll-owner") === "workspace" ||
		Boolean(root.hasAttribute?.("data-chat-page"))
	);
}

/**
 * 判断当前宿主是否确实处于原版流萤壁纸可见态（非手账/常驻主题外壳、非工作区/聊天页）
 */
export function isFireflyWallpaperHostVisible(
	root: WallpaperGuardElementLike | null | undefined,
): boolean {
	if (!root) return false;
	if (root.hasAttribute?.("data-home-theme-active")) return false;
	if (root.getAttribute?.("data-theme-chrome") === "persistent") return false;
	if (isWorkspaceHost(root)) return false;
	return true;
}

/**
 * 判断当前是否存在打开的全站/聊天模态框、原生 dialog:modal、灯箱或打开的浮层
 */
export function hasOpenWallpaperBlockingOverlay(
	doc: WallpaperGuardDocumentLike | null | undefined,
): boolean {
	if (!doc) return false;
	const root = doc.documentElement;
	if (root?.hasAttribute?.("data-chat-modal-open")) return true;
	if (safeQuerySelector(doc, "dialog:modal")) return true;
	if (safeQuerySelector(doc, ".fancybox__container")) return true;
	if (
		safeQuerySelector(
			doc,
			"[data-floating-panel]:not(.float-panel-closed), #site-color-mode-overlay",
		)
	) {
		return true;
	}
	if (typeof doc.querySelectorAll === "function") {
		try {
			const dialogs = toElementList(
				doc.querySelectorAll('[role="dialog"][aria-modal="true"]'),
			);
			for (const dialog of dialogs) {
				if (!isHiddenOrInertOverlay(dialog)) return true;
			}
			const switcherMenus = toElementList(
				doc.querySelectorAll('.switcher-popover[role="menu"]'),
			);
			for (const menu of switcherMenus) {
				if (!isHiddenOrInertOverlay(menu)) return true;
			}
		} catch {}
	}
	const switcherMenu = safeQuerySelector(doc, '.switcher-popover[role="menu"]');
	if (switcherMenu && !isHiddenOrInertOverlay(switcherMenu)) {
		return true;
	}
	return false;
}

/**
 * 判断目标节点（或其祖先）是否为可编辑控件
 */
export function isEditableElement(node: unknown): boolean {
	const el = toGuardElement(node);
	if (!el) return false;
	if (hasEditableSelf(el)) return true;
	if (typeof el.closest === "function" && el.closest(EDITABLE_SELECTOR)) {
		return true;
	}
	let parent = el.parentElement ?? null;
	while (parent) {
		if (hasEditableSelf(parent)) return true;
		parent = parent.parentElement ?? null;
	}
	return false;
}

/**
 * 判断目标节点（或其祖先）是否为 Space 原生激活的交互控件（按钮/链接/summary/ARIA 控件等）
 */
export function isInteractiveSpaceControl(node: unknown): boolean {
	const el = toGuardElement(node);
	if (!el) return false;
	if (hasSpaceInteractiveSelf(el)) return true;
	if (
		typeof el.closest === "function" &&
		el.closest(SPACE_INTERACTIVE_SELECTOR)
	) {
		return true;
	}
	let parent = el.parentElement ?? null;
	while (parent) {
		if (hasSpaceInteractiveSelf(parent)) return true;
		parent = parent.parentElement ?? null;
	}
	return false;
}

function isArrowInteractiveControl(node: unknown): boolean {
	const el = toGuardElement(node);
	if (!el) return false;
	if (el.getAttribute?.("role")?.toLowerCase() === "slider") return true;
	if (
		typeof el.closest === "function" &&
		el.closest(ARROW_INTERACTIVE_SELECTOR)
	) {
		return true;
	}
	let parent = el.parentElement ?? null;
	while (parent) {
		if (parent.getAttribute?.("role")?.toLowerCase() === "slider") return true;
		parent = parent.parentElement ?? null;
	}
	return false;
}

function isScrollableOverflowKeyword(value: string | undefined): boolean {
	return value === "auto" || value === "scroll" || value === "overlay";
}

/**
 * 判断触摸起点是否位于可横向滚动容器或滑块内，避免壁纸切图误抢横向滑动
 */
export function isInsideHorizontalScrollContainer(
	node: unknown,
	doc?: WallpaperGuardDocumentLike | null,
	getComputedStyleFn?: ((el: Element) => CSSStyleDeclaration) | null,
): boolean {
	const start = toGuardElement(node);
	if (!start) return false;
	const body = doc?.body ?? null;
	const root = doc?.documentElement ?? null;
	const readStyle =
		getComputedStyleFn !== undefined
			? getComputedStyleFn
			: typeof window !== "undefined" &&
					typeof window.getComputedStyle === "function"
				? window.getComputedStyle.bind(window)
				: null;

	let cur: WallpaperGuardElementLike | null = start;
	while (cur && cur !== body && cur !== root) {
		const tag = cur.tagName?.toUpperCase() ?? "";
		if (tag === "BODY" || tag === "HTML") break;
		if (cur.hasAttribute?.("data-horizontal-scroll")) return true;
		if (cur.getAttribute?.("role")?.toLowerCase() === "slider") return true;

		const hasHorizontalOverflow =
			typeof cur.scrollWidth === "number" &&
			typeof cur.clientWidth === "number" &&
			cur.scrollWidth > cur.clientWidth + 1;

		if (hasHorizontalOverflow) {
			let overflowX: string | undefined;
			if (readStyle) {
				try {
					const computed = readStyle(cur as unknown as Element);
					overflowX = computed?.overflowX || computed?.overflow;
				} catch {}
			}
			if (!overflowX) {
				overflowX = cur.style?.overflowX || cur.style?.overflow;
			}
			if (isScrollableOverflowKeyword(overflowX)) return true;
			if (
				cur.classList?.contains("overflow-x-auto") ||
				cur.classList?.contains("overflow-x-scroll")
			) {
				return true;
			}
		}

		cur = cur.parentElement ?? null;
	}
	return false;
}

function resolveDocument(
	ctx: WallpaperHostContext,
): WallpaperGuardDocumentLike | null {
	if (ctx.doc !== undefined) return ctx.doc;
	if (typeof document !== "undefined") {
		return document;
	}
	return null;
}

/**
 * 判定键盘事件是否应触发流萤壁纸切图或暂停/恢复，未通过门控一律返回 null
 */
export function resolveWallpaperKeyAction(
	event: WallpaperKeyEventLike,
	ctx: WallpaperHostContext,
): WallpaperKeyAction {
	const isRight = event.key === "ArrowRight";
	const isLeft = event.key === "ArrowLeft";
	const isSpace = event.key === " " || event.key === "Spacebar";
	if (!isRight && !isLeft && !isSpace) return null;

	if (event.defaultPrevented || event.isComposing) return null;
	if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
		return null;
	}
	if (
		!ctx.isBannerWallpaperMode ||
		!ctx.isCarouselEnabled ||
		!ctx.hasMultipleAllowedWallpapers
	) {
		return null;
	}

	const doc = resolveDocument(ctx);
	if (!doc || !isFireflyWallpaperHostVisible(doc.documentElement)) return null;
	if (hasOpenWallpaperBlockingOverlay(doc)) return null;

	if (isEditableElement(event.target) || isEditableElement(doc.activeElement)) {
		return null;
	}

	if (isSpace) {
		if (
			isInteractiveSpaceControl(event.target) ||
			isInteractiveSpaceControl(doc.activeElement)
		) {
			return null;
		}
		return "toggle-play";
	}

	if (
		isArrowInteractiveControl(event.target) ||
		isArrowInteractiveControl(doc.activeElement)
	) {
		return null;
	}
	return isRight ? "next" : "prev";
}

function readTouchCoords(
	point: WallpaperTouchPointLike | null | undefined,
): { x: number; y: number } | null {
	if (!point) return null;
	const x =
		typeof point.screenX === "number" && Number.isFinite(point.screenX)
			? point.screenX
			: typeof point.clientX === "number" && Number.isFinite(point.clientX)
				? point.clientX
				: Number.NaN;
	const y =
		typeof point.screenY === "number" && Number.isFinite(point.screenY)
			? point.screenY
			: typeof point.clientY === "number" && Number.isFinite(point.clientY)
				? point.clientY
				: Number.NaN;
	if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
	return { x, y };
}

/**
 * 校验并记录触屏滑动起点；不满足壁纸轮播门控或起点位于输入框/横向滚动容器时返回 null
 */
export function startWallpaperTouchSwipe(
	event: WallpaperTouchEventLike,
	ctx: WallpaperHostContext,
): WallpaperTouchStartState | null {
	if (event.defaultPrevented) return null;
	if (event.touches && event.touches.length > 1) return null;
	if (
		!ctx.isBannerWallpaperMode ||
		!ctx.isCarouselEnabled ||
		!ctx.hasMultipleAllowedWallpapers
	) {
		return null;
	}

	const doc = resolveDocument(ctx);
	if (!doc || !isFireflyWallpaperHostVisible(doc.documentElement)) return null;
	if (hasOpenWallpaperBlockingOverlay(doc)) return null;

	if (isEditableElement(event.target)) return null;
	if (
		isInsideHorizontalScrollContainer(event.target, doc, ctx.getComputedStyleFn)
	) {
		return null;
	}

	const point = event.changedTouches?.[0] ?? event.touches?.[0];
	const coords = readTouchCoords(point);
	if (!coords) return null;
	return {
		identifier:
			point && typeof point.identifier === "number" ? point.identifier : null,
		startX: coords.x,
		startY: coords.y,
	};
}

/**
 * 校验触屏滑动终点并计算切图方向；水平位移必须明显大于垂直位移
 * （|dx| > 50 && |dx| > |dy| * 1.5），防止误抢垂直滚动或侧滑手势
 */
export function resolveWallpaperSwipeAction(
	startState: WallpaperTouchStartState | null,
	event: WallpaperTouchEventLike,
	ctx: WallpaperHostContext,
): WallpaperSwipeAction {
	if (!startState || event.defaultPrevented) return null;
	if (event.touches && event.touches.length > 0) return null;
	if (
		!ctx.isBannerWallpaperMode ||
		!ctx.isCarouselEnabled ||
		!ctx.hasMultipleAllowedWallpapers
	) {
		return null;
	}

	const doc = resolveDocument(ctx);
	if (!doc || !isFireflyWallpaperHostVisible(doc.documentElement)) return null;
	if (hasOpenWallpaperBlockingOverlay(doc)) return null;

	let point: WallpaperTouchPointLike | null | undefined;
	const changed = event.changedTouches;
	if (changed && changed.length > 0) {
		if (startState.identifier !== null) {
			for (let i = 0; i < changed.length; i++) {
				if (changed[i]?.identifier === startState.identifier) {
					point = changed[i];
					break;
				}
			}
		}
		if (!point) {
			point = changed[0];
		}
	}

	const coords = readTouchCoords(point);
	if (!coords) return null;
	const dx = coords.x - startState.startX;
	const dy = coords.y - startState.startY;
	if (Math.abs(dx) <= WALLPAPER_SWIPE_MIN_DX) return null;
	if (Math.abs(dx) <= Math.abs(dy) * WALLPAPER_SWIPE_AXIS_RATIO) return null;
	return dx > 0 ? "prev" : "next";
}
