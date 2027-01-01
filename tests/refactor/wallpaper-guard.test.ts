import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
	clearPostSearchIndexCache,
	fetchPostSearchIndex,
} from "../../src/services/searchService";
import {
	handleWallpaperChange,
	initWallpaperHueFollower,
	invalidateWallpaperColorExtraction,
} from "../../src/utils/color-extract-utils";
import {
	hasOpenWallpaperBlockingOverlay,
	isFireflyWallpaperHostVisible,
	isInsideHorizontalScrollContainer,
	resolveWallpaperKeyAction,
	resolveWallpaperSwipeAction,
	startWallpaperTouchSwipe,
	type WallpaperGuardDocumentLike,
	type WallpaperGuardElementLike,
	type WallpaperHostContext,
} from "../../src/utils/wallpaper-input-guard";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

interface MockElementInit {
	tagName?: string;
	attrs?: Record<string, string | null>;
	classes?: string[];
	isContentEditable?: boolean;
	parentElement?: WallpaperGuardElementLike | null;
	scrollWidth?: number;
	clientWidth?: number;
	style?: { overflow?: string; overflowX?: string; overflowY?: string };
	closestMap?: Record<string, WallpaperGuardElementLike | null>;
}

function makeMockElement(
	init: MockElementInit = {},
): WallpaperGuardElementLike {
	const attrs = new Map<string, string>();
	for (const [k, v] of Object.entries(init.attrs ?? {})) {
		if (v !== null) attrs.set(k, v);
	}
	const classes = new Set(init.classes ?? []);
	const el: WallpaperGuardElementLike = {
		nodeType: 1,
		tagName: (init.tagName ?? "DIV").toUpperCase(),
		isContentEditable: init.isContentEditable ?? false,
		parentElement: init.parentElement ?? null,
		scrollWidth: init.scrollWidth,
		clientWidth: init.clientWidth,
		style: init.style,
		classList: {
			contains(token: string) {
				return classes.has(token);
			},
		},
		hasAttribute(name: string) {
			return attrs.has(name);
		},
		getAttribute(name: string) {
			return attrs.has(name) ? (attrs.get(name) ?? "") : null;
		},
		closest(selector: string) {
			if (init.closestMap && selector in init.closestMap) {
				return init.closestMap[selector] ?? null;
			}
			return null;
		},
	};
	return el;
}

interface MockDocInit {
	rootAttrs?: Record<string, string | null>;
	activeElement?: WallpaperGuardElementLike | null;
	queryMatches?: Record<string, WallpaperGuardElementLike | null>;
	modalDialogs?: WallpaperGuardElementLike[];
	switcherMenus?: WallpaperGuardElementLike[];
}

function makeMockDoc(init: MockDocInit = {}): WallpaperGuardDocumentLike {
	const root = makeMockElement({
		tagName: "HTML",
		attrs: init.rootAttrs,
	});
	const body = makeMockElement({
		tagName: "BODY",
		parentElement: root,
	});
	return {
		documentElement: root,
		body,
		activeElement: init.activeElement ?? body,
		querySelector(selector: string) {
			if (init.queryMatches && selector in init.queryMatches) {
				return init.queryMatches[selector] ?? null;
			}
			return null;
		},
		querySelectorAll(selector: string) {
			if (selector === '[role="dialog"][aria-modal="true"]') {
				return init.modalDialogs ?? [];
			}
			if (selector === '.switcher-popover[role="menu"]') {
				return init.switcherMenus ?? [];
			}
			return [];
		},
	};
}

function makeFireflyContext(
	doc: WallpaperGuardDocumentLike,
	overrides: Partial<WallpaperHostContext> = {},
): WallpaperHostContext {
	return {
		doc,
		isBannerWallpaperMode: true,
		isCarouselEnabled: true,
		hasMultipleAllowedWallpapers: true,
		getComputedStyleFn: null,
		...overrides,
	};
}

describe("P0-08: Wallpaper keyboard & touch input guard", () => {
	it("allows ArrowRight, ArrowLeft, and Space in normal Firefly multi-wallpaper carousel", () => {
		const doc = makeMockDoc();
		const ctx = makeFireflyContext(doc);

		assert.equal(isFireflyWallpaperHostVisible(doc.documentElement), true);
		assert.equal(hasOpenWallpaperBlockingOverlay(doc), false);
		assert.equal(
			resolveWallpaperKeyAction({ key: "ArrowRight", target: doc.body }, ctx),
			"next",
		);
		assert.equal(
			resolveWallpaperKeyAction({ key: "ArrowLeft", target: doc.body }, ctx),
			"prev",
		);
		assert.equal(
			resolveWallpaperKeyAction({ key: " ", target: doc.body }, ctx),
			"toggle-play",
		);
		assert.equal(
			resolveWallpaperKeyAction({ key: "Enter", target: doc.body }, ctx),
			null,
		);
	});

	it("blocks keyboard shortcuts when defaultPrevented, composing, or modifier keys are pressed", () => {
		const doc = makeMockDoc();
		const ctx = makeFireflyContext(doc);

		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", defaultPrevented: true, target: doc.body },
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowLeft", isComposing: true, target: doc.body },
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", ctrlKey: true, target: doc.body },
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowLeft", metaKey: true, target: doc.body },
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", altKey: true, target: doc.body },
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", shiftKey: true, target: doc.body },
				ctx,
			),
			null,
		);
	});

	it("blocks keyboard shortcuts in Macaron/persistent chrome, chat workspace, or single-wallpaper mode", () => {
		const macaronDoc = makeMockDoc({
			rootAttrs: { "data-home-theme-active": "true" },
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", target: macaronDoc.body },
				makeFireflyContext(macaronDoc),
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: macaronDoc.body },
				makeFireflyContext(macaronDoc),
			),
			null,
		);

		const persistentDoc = makeMockDoc({
			rootAttrs: { "data-theme-chrome": "persistent" },
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowLeft", target: persistentDoc.body },
				makeFireflyContext(persistentDoc),
			),
			null,
		);

		const workspaceDoc = makeMockDoc({
			rootAttrs: { "data-scroll-owner": "workspace" },
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: workspaceDoc.body },
				makeFireflyContext(workspaceDoc),
			),
			null,
		);

		const chatDoc = makeMockDoc({
			rootAttrs: { "data-chat-page": "true" },
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", target: chatDoc.body },
				makeFireflyContext(chatDoc),
			),
			null,
		);

		// 单图主题绝不抢占 Space 或方向键
		const normalDoc = makeMockDoc();
		const singleCtx = makeFireflyContext(normalDoc, {
			hasMultipleAllowedWallpapers: false,
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: normalDoc.body },
				singleCtx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", target: normalDoc.body },
				singleCtx,
			),
			null,
		);
	});

	it("blocks keyboard shortcuts when modals, lightbox, or open floating panels are active, without false-blocking on closed nav drawer", () => {
		const chatModalDoc = makeMockDoc({
			rootAttrs: { "data-chat-modal-open": "true" },
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: chatModalDoc.body },
				makeFireflyContext(chatModalDoc),
			),
			null,
		);

		const nativeModalDoc = makeMockDoc({
			queryMatches: { "dialog:modal": makeMockElement({ tagName: "DIALOG" }) },
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", target: nativeModalDoc.body },
				makeFireflyContext(nativeModalDoc),
			),
			null,
		);

		const fancyboxDoc = makeMockDoc({
			queryMatches: {
				".fancybox__container": makeMockElement({ tagName: "DIV" }),
			},
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowLeft", target: fancyboxDoc.body },
				makeFireflyContext(fancyboxDoc),
			),
			null,
		);

		const openPanelDoc = makeMockDoc({
			queryMatches: {
				"[data-floating-panel]:not(.float-panel-closed), #site-color-mode-overlay":
					makeMockElement({ tagName: "DIV" }),
			},
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: openPanelDoc.body },
				makeFireflyContext(openPanelDoc),
			),
			null,
		);

		const openAriaDialogDoc = makeMockDoc({
			modalDialogs: [
				makeMockElement({
					tagName: "DIV",
					attrs: { role: "dialog", "aria-modal": "true" },
				}),
			],
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: openAriaDialogDoc.body },
				makeFireflyContext(openAriaDialogDoc),
			),
			null,
		);

		// 打开状态的风格切换下拉菜单 .switcher-popover[role="menu"] 须拦截左右方向键与 Space
		const openSwitcherMenuDoc = makeMockDoc({
			switcherMenus: [
				makeMockElement({
					tagName: "DIV",
					classes: ["switcher-popover"],
					attrs: { role: "menu" },
				}),
			],
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", target: openSwitcherMenuDoc.body },
				makeFireflyContext(openSwitcherMenuDoc),
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowLeft", target: openSwitcherMenuDoc.body },
				makeFireflyContext(openSwitcherMenuDoc),
			),
			null,
		);
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: " ", target: openSwitcherMenuDoc.body },
				makeFireflyContext(openSwitcherMenuDoc),
			),
			null,
		);

		// 隐藏/关闭态的 .switcher-popover[role="menu"] 不得误杀流萤方向键
		const hiddenSwitcherMenuDoc = makeMockDoc({
			switcherMenus: [
				makeMockElement({
					tagName: "DIV",
					classes: ["switcher-popover"],
					attrs: { role: "menu", hidden: "" },
				}),
			],
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowLeft", target: hiddenSwitcherMenuDoc.body },
				makeFireflyContext(hiddenSwitcherMenuDoc),
			),
			"prev",
		);

		// 关闭状态的 #nav-menu-panel（含 .float-panel-closed + inert + aria-hidden="true"）不得误杀流萤快捷键
		const closedNavWrapper = makeMockElement({
			tagName: "DIV",
			classes: ["float-panel-closed"],
			attrs: { inert: "", "aria-hidden": "true" },
		});
		const closedNavAside = makeMockElement({
			tagName: "ASIDE",
			attrs: { role: "dialog", "aria-modal": "true" },
			parentElement: closedNavWrapper,
		});
		const closedDrawerDoc = makeMockDoc({
			modalDialogs: [closedNavAside],
		});
		assert.equal(
			resolveWallpaperKeyAction(
				{ key: "ArrowRight", target: closedDrawerDoc.body },
				makeFireflyContext(closedDrawerDoc),
			),
			"next",
		);
	});

	it("blocks editable controls for all keys and interactive controls (button/a/role=button/summary) for Space", () => {
		const editableTargets = [
			makeMockElement({ tagName: "INPUT" }),
			makeMockElement({ tagName: "TEXTAREA" }),
			makeMockElement({ tagName: "SELECT" }),
			makeMockElement({
				tagName: "DIV",
				attrs: { contenteditable: "true" },
			}),
			makeMockElement({ tagName: "DIV", isContentEditable: true }),
			makeMockElement({
				tagName: "SPAN",
				parentElement: makeMockElement({
					tagName: "DIV",
					attrs: { contenteditable: "" },
				}),
			}),
		];

		for (const target of editableTargets) {
			const doc = makeMockDoc({ activeElement: target });
			const ctx = makeFireflyContext(doc);
			assert.equal(
				resolveWallpaperKeyAction({ key: "ArrowRight", target }, ctx),
				null,
			);
			assert.equal(
				resolveWallpaperKeyAction({ key: "ArrowLeft", target }, ctx),
				null,
			);
			assert.equal(resolveWallpaperKeyAction({ key: " ", target }, ctx), null);
		}

		const buttonParent = makeMockElement({ tagName: "BUTTON" });
		const spaceInteractiveTargets = [
			buttonParent,
			makeMockElement({ tagName: "SPAN", parentElement: buttonParent }),
			makeMockElement({ tagName: "A" }),
			makeMockElement({ tagName: "DIV", attrs: { role: "button" } }),
			makeMockElement({ tagName: "SUMMARY" }),
		];

		for (const target of spaceInteractiveTargets) {
			const doc = makeMockDoc({ activeElement: target });
			const ctx = makeFireflyContext(doc);
			assert.equal(
				resolveWallpaperKeyAction({ key: " ", target }, ctx),
				null,
				`Space should not hijack interactive target ${target.tagName}`,
			);
		}
	});

	it("gates touch swipe strictly by axis dominance, start container, and host visibility", () => {
		const doc = makeMockDoc();
		const ctx = makeFireflyContext(doc);

		// 正常水平右滑 -> prev，水平左滑 -> next
		const startRight = startWallpaperTouchSwipe(
			{
				target: doc.body,
				touches: [{ identifier: 1, screenX: 100, screenY: 200 }],
				changedTouches: [{ identifier: 1, screenX: 100, screenY: 200 }],
			},
			ctx,
		);
		assert.ok(startRight);
		assert.equal(
			resolveWallpaperSwipeAction(
				startRight,
				{
					touches: [],
					changedTouches: [{ identifier: 1, screenX: 185, screenY: 215 }],
				},
				ctx,
			),
			"prev",
		);

		const startLeft = startWallpaperTouchSwipe(
			{
				target: doc.body,
				touches: [{ identifier: 2, screenX: 250, screenY: 200 }],
				changedTouches: [{ identifier: 2, screenX: 250, screenY: 200 }],
			},
			ctx,
		);
		assert.ok(startLeft);
		assert.equal(
			resolveWallpaperSwipeAction(
				startLeft,
				{
					touches: [],
					changedTouches: [{ identifier: 2, screenX: 170, screenY: 190 }],
				},
				ctx,
			),
			"next",
		);

		// 垂直滚动与斜滑不得误触切图（|dx| > 50 && |dx| > |dy| * 1.5）
		assert.equal(
			resolveWallpaperSwipeAction(
				startRight,
				{
					touches: [],
					changedTouches: [{ identifier: 1, screenX: 120, screenY: 380 }],
				},
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperSwipeAction(
				startRight,
				{
					touches: [],
					changedTouches: [{ identifier: 1, screenX: 160, screenY: 240 }],
				},
				ctx,
			),
			null,
		);
		assert.equal(
			resolveWallpaperSwipeAction(
				startRight,
				{
					touches: [],
					changedTouches: [{ identifier: 1, screenX: 150, screenY: 200 }],
				},
				ctx,
			),
			null,
		);

		// 多指缩放不启动切图
		assert.equal(
			startWallpaperTouchSwipe(
				{
					target: doc.body,
					touches: [
						{ identifier: 1, screenX: 100, screenY: 200 },
						{ identifier: 2, screenX: 200, screenY: 200 },
					],
					changedTouches: [{ identifier: 1, screenX: 100, screenY: 200 }],
				},
				ctx,
			),
			null,
		);

		// 输入框或可横向滚动容器内的触摸起点不触发壁纸切图
		const inputTarget = makeMockElement({
			tagName: "INPUT",
			parentElement: doc.body,
		});
		assert.equal(
			startWallpaperTouchSwipe(
				{
					target: inputTarget,
					changedTouches: [{ screenX: 50, screenY: 50 }],
				},
				ctx,
			),
			null,
		);

		const scrollCodeBox = makeMockElement({
			tagName: "PRE",
			parentElement: doc.body,
			scrollWidth: 960,
			clientWidth: 320,
			style: { overflowX: "auto" },
		});
		const codeLeaf = makeMockElement({
			tagName: "CODE",
			parentElement: scrollCodeBox,
		});
		assert.equal(isInsideHorizontalScrollContainer(codeLeaf, doc, null), true);
		assert.equal(
			startWallpaperTouchSwipe(
				{
					target: codeLeaf,
					changedTouches: [{ screenX: 50, screenY: 50 }],
				},
				ctx,
			),
			null,
		);

		// 未横向溢出的容器允许正常滑动
		const nonOverflowBox = makeMockElement({
			tagName: "DIV",
			parentElement: doc.body,
			scrollWidth: 320,
			clientWidth: 320,
			style: { overflowX: "auto" },
		});
		assert.equal(
			isInsideHorizontalScrollContainer(nonOverflowBox, doc, null),
			false,
		);

		// 手账/工作区/单图均禁止触摸切图
		const macaronDoc = makeMockDoc({
			rootAttrs: { "data-home-theme-active": "true" },
		});
		assert.equal(
			startWallpaperTouchSwipe(
				{
					target: macaronDoc.body,
					changedTouches: [{ screenX: 100, screenY: 100 }],
				},
				makeFireflyContext(macaronDoc),
			),
			null,
		);
		assert.equal(
			startWallpaperTouchSwipe(
				{
					target: doc.body,
					changedTouches: [{ screenX: 100, screenY: 100 }],
				},
				makeFireflyContext(doc, { hasMultipleAllowedWallpapers: false }),
			),
			null,
		);
	});
});

interface MockDomEnv {
	rootAttrs: Map<string, string>;
	rootStyleProps: Map<string, string>;
	hueEvents: number[];
	offscreenImages: MockOffscreenImage[];
	setWallpaperImgs: (imgs: MockWallpaperImgNode[]) => void;
	dispatchWindowEvent: (type: string, detail?: unknown) => void;
	restore: () => void;
}

class MockOffscreenImage {
	src = "";
	currentSrc = "";
	complete = false;
	naturalWidth = 0;
	naturalHeight = 0;
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
}

interface MockWallpaperImgNode {
	src: string;
	currentSrc: string;
	complete: boolean;
	naturalWidth: number;
	naturalHeight: number;
	isConnected: boolean;
	parentElement: MockWrapperNode | null;
	style: { display: string; visibility: string };
	attributes: Map<string, string>;
	listeners: Map<string, Set<() => void>>;
	hasAttribute(name: string): boolean;
	getAttribute(name: string): string | null;
	addEventListener(type: string, cb: () => void): void;
	removeEventListener(type: string, cb: () => void): void;
	closest(): null;
}

interface MockWrapperNode {
	isConnected: boolean;
	parentElement: MockWrapperNode | null;
	style: { display: string; visibility: string };
	attributes: Map<string, string>;
	hasAttribute(name: string): boolean;
	getAttribute(name: string): string | null;
}

function createMockWrapper(
	style: { display?: string; visibility?: string } = {},
	attrs: Record<string, string> = {},
	parentElement: MockWrapperNode | null = null,
): MockWrapperNode {
	const map = new Map<string, string>(Object.entries(attrs));
	return {
		isConnected: true,
		parentElement,
		style: {
			display: style.display ?? "block",
			visibility: style.visibility ?? "visible",
		},
		attributes: map,
		hasAttribute(name: string) {
			return map.has(name);
		},
		getAttribute(name: string) {
			return map.has(name) ? (map.get(name) ?? "") : null;
		},
	};
}

function createMockWallpaperImg(opts: {
	src: string;
	complete?: boolean;
	naturalWidth?: number;
	naturalHeight?: number;
	parentElement?: MockWrapperNode | null;
}): MockWallpaperImgNode {
	const attrs = new Map<string, string>([["data-wallpaper-src", opts.src]]);
	const listeners = new Map<string, Set<() => void>>();
	return {
		src: opts.src,
		currentSrc: opts.src,
		complete: opts.complete ?? false,
		naturalWidth: opts.naturalWidth ?? 0,
		naturalHeight: opts.naturalHeight ?? 0,
		isConnected: true,
		parentElement: opts.parentElement ?? null,
		style: { display: "block", visibility: "visible" },
		attributes: attrs,
		listeners,
		hasAttribute(name: string) {
			return attrs.has(name);
		},
		getAttribute(name: string) {
			return attrs.has(name) ? (attrs.get(name) ?? "") : null;
		},
		addEventListener(type: string, cb: () => void) {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type)?.add(cb);
		},
		removeEventListener(type: string, cb: () => void) {
			listeners.get(type)?.delete(cb);
		},
		closest() {
			return null;
		},
	};
}

function setupMockColorExtractEnv(
	pixelRgba: [number, number, number, number] = [255, 0, 0, 255],
): MockDomEnv {
	const g = globalThis as unknown as Record<string, unknown>;
	const prev = {
		window: g.window,
		document: g.document,
		localStorage: g.localStorage,
		Image: g.Image,
		CustomEvent: g.CustomEvent,
	};

	const rootAttrs = new Map<string, string>();
	const rootStyleProps = new Map<string, string>([["--hue", "210"]]);
	const storage = new Map<string, string>([
		["themeHueMode", "auto"],
		["hue", "210"],
	]);
	const hueEvents: number[] = [];
	const offscreenImages: MockOffscreenImage[] = [];
	const windowListeners = new Map<string, Set<(ev: unknown) => void>>();
	const documentListeners = new Map<string, Set<(ev: unknown) => void>>();
	let wallpaperImgs: MockWallpaperImgNode[] = [];

	const docElement = {
		isConnected: true,
		parentElement: null,
		hasAttribute(name: string) {
			return rootAttrs.has(name);
		},
		getAttribute(name: string) {
			return rootAttrs.has(name) ? (rootAttrs.get(name) ?? "") : null;
		},
		style: {
			display: "block",
			visibility: "visible",
			getPropertyValue(prop: string) {
				return rootStyleProps.get(prop) ?? "";
			},
			setProperty(prop: string, val: string) {
				rootStyleProps.set(prop, val);
			},
		},
	};

	const mockDocument = {
		documentElement: docElement,
		getElementById() {
			return null;
		},
		addEventListener(type: string, cb: (ev: unknown) => void) {
			if (!documentListeners.has(type)) documentListeners.set(type, new Set());
			documentListeners.get(type)?.add(cb);
		},
		removeEventListener(type: string, cb: (ev: unknown) => void) {
			documentListeners.get(type)?.delete(cb);
		},
		querySelector(selector: string) {
			if (selector === ":root") return docElement;
			return null;
		},
		querySelectorAll() {
			return wallpaperImgs;
		},
		createElement(tag: string) {
			if (tag !== "canvas") return {};
			return {
				width: 0,
				height: 0,
				getContext() {
					return {
						drawImage() {},
						getImageData(_x: number, _y: number, w: number, h: number) {
							const data = new Uint8ClampedArray(w * h * 4);
							for (let i = 0; i < data.length; i += 4) {
								data[i] = pixelRgba[0];
								data[i + 1] = pixelRgba[1];
								data[i + 2] = pixelRgba[2];
								data[i + 3] = pixelRgba[3];
							}
							return { data };
						},
					};
				},
			};
		},
	};

	const mockWindow = {
		addEventListener(type: string, cb: (ev: unknown) => void) {
			if (!windowListeners.has(type)) windowListeners.set(type, new Set());
			windowListeners.get(type)?.add(cb);
		},
		removeEventListener(type: string, cb: (ev: unknown) => void) {
			windowListeners.get(type)?.delete(cb);
		},
		getComputedStyle(el: {
			style?: { display?: string; visibility?: string };
		}) {
			return {
				display: el?.style?.display ?? "block",
				visibility: el?.style?.visibility ?? "visible",
			};
		},
		dispatchEvent(ev: { type?: string; detail?: { hue?: number } }) {
			if (ev?.type === "hueChange" && typeof ev.detail?.hue === "number") {
				hueEvents.push(ev.detail.hue);
			}
			if (ev?.type) {
				for (const listener of Array.from(windowListeners.get(ev.type) ?? [])) {
					listener(ev);
				}
			}
			return true;
		},
	};

	const mockStorage = {
		getItem(key: string) {
			return storage.has(key) ? (storage.get(key) ?? null) : null;
		},
		setItem(key: string, val: string) {
			storage.set(key, String(val));
		},
		removeItem(key: string) {
			storage.delete(key);
		},
	};

	class TrackedOffscreenImage extends MockOffscreenImage {
		constructor() {
			super();
			offscreenImages.push(this);
		}
	}

	g.window = mockWindow;
	g.document = mockDocument;
	g.localStorage = mockStorage;
	g.Image = TrackedOffscreenImage;
	if (typeof g.CustomEvent !== "function") {
		g.CustomEvent = class<T = unknown> {
			type: string;
			detail?: T;
			constructor(type: string, init?: { detail?: T }) {
				this.type = type;
				this.detail = init?.detail;
			}
		};
	}

	return {
		rootAttrs,
		rootStyleProps,
		hueEvents,
		offscreenImages,
		setWallpaperImgs(imgs: MockWallpaperImgNode[]) {
			wallpaperImgs = imgs;
		},
		dispatchWindowEvent(type: string, detail?: unknown) {
			const Ctor = g.CustomEvent as new (
				type: string,
				init?: { detail?: unknown },
			) => { type?: string; detail?: { hue?: number } };
			mockWindow.dispatchEvent(new Ctor(type, { detail }));
		},
		restore() {
			invalidateWallpaperColorExtraction();
			for (const [k, v] of Object.entries(prev)) {
				if (v === undefined) delete g[k];
				else g[k] = v;
			}
		},
	};
}

describe("P0-08: Stale color extraction cancellation & pre-publish guards", () => {
	it("cancels in-flight offscreen Image (src = '') and ignores stale result on invalidateWallpaperColorExtraction()", async () => {
		const env = setupMockColorExtractEnv([0, 220, 40, 255]); // 绿色 (~130°)
		try {
			const wrapper = createMockWrapper();
			const img = createMockWallpaperImg({
				src: "/wallpapers/desktop/pending-a.webp",
				complete: false,
				naturalWidth: 0,
				naturalHeight: 0,
				parentElement: wrapper,
			});

			const pending = handleWallpaperChange(
				img as unknown as HTMLImageElement,
				false,
				img.src,
			);

			assert.equal(env.offscreenImages.length, 1);
			const offscreen = env.offscreenImages[0];
			assert.equal(offscreen.src, "/wallpapers/desktop/pending-a.webp");
			assert.equal(typeof offscreen.onload, "function");

			invalidateWallpaperColorExtraction();

			// 立即释放离屏 Image 引用与 src=""（尽力取消解码/引用）
			assert.equal(offscreen.src, "");
			assert.equal(offscreen.onload, null);
			assert.equal(offscreen.onerror, null);

			await pending;
			assert.equal(env.hueEvents.length, 0);
			assert.equal(env.rootStyleProps.get("--hue"), "210");
		} finally {
			env.restore();
		}
	});

	it("aborts earlier offscreen Image when a newer handleWallpaperChange supersedes it", async () => {
		const env = setupMockColorExtractEnv([0, 220, 40, 255]); // 绿色 (~131°)
		try {
			const wrapper = createMockWrapper();
			const imgA = createMockWallpaperImg({
				src: "/wallpapers/desktop/old-a.webp",
				complete: false,
				naturalWidth: 0,
				naturalHeight: 0,
				parentElement: wrapper,
			});
			const imgB = createMockWallpaperImg({
				src: "/wallpapers/desktop/new-b.webp",
				complete: true,
				naturalWidth: 1920,
				naturalHeight: 1080,
				parentElement: wrapper,
			});

			const taskA = handleWallpaperChange(
				imgA as unknown as HTMLImageElement,
				false,
				imgA.src,
			);
			assert.equal(env.offscreenImages.length, 1);
			const offscreenA = env.offscreenImages[0];
			assert.equal(offscreenA.src, "/wallpapers/desktop/old-a.webp");

			await handleWallpaperChange(
				imgB as unknown as HTMLImageElement,
				false,
				imgB.src,
			);
			await taskA;

			// 旧任务离屏 Image 已被置空取消，最终仅发布新壁纸颜色
			assert.equal(offscreenA.src, "");
			assert.equal(env.hueEvents.length, 1);
			assert.notEqual(env.rootStyleProps.get("--hue"), "210");
		} finally {
			env.restore();
		}
	});

	it("refuses to publish color when workspace activates, ancestor becomes hidden, or img is incomplete", async () => {
		// 1. 异步等待期间进入工作区（data-scroll-owner="workspace"）
		{
			const env = setupMockColorExtractEnv([0, 220, 40, 255]);
			try {
				const wrapper = createMockWrapper();
				const img = createMockWallpaperImg({
					src: "/wallpapers/desktop/ws-race.webp",
					complete: false,
					naturalWidth: 0,
					naturalHeight: 0,
					parentElement: wrapper,
				});
				const task = handleWallpaperChange(
					img as unknown as HTMLImageElement,
					false,
					img.src,
				);
				const offscreen = env.offscreenImages[0];
				assert.ok(offscreen);
				// 进入工作区后旧图晚到
				env.rootAttrs.set("data-scroll-owner", "workspace");
				img.complete = true;
				img.naturalWidth = 1920;
				img.naturalHeight = 1080;
				offscreen.naturalWidth = 1920;
				offscreen.naturalHeight = 1080;
				offscreen.onload?.();
				await task;

				assert.equal(env.hueEvents.length, 0);
				assert.equal(env.rootStyleProps.get("--hue"), "210");
			} finally {
				env.restore();
			}
		}

		// 2. 异步等待期间壁纸祖先容器隐藏（display: none）
		{
			const env = setupMockColorExtractEnv([0, 220, 40, 255]);
			try {
				const outerWrapper = createMockWrapper({ display: "block" });
				const slideWrapper = createMockWrapper(
					{ display: "block" },
					{},
					outerWrapper,
				);
				const img = createMockWallpaperImg({
					src: "/wallpapers/desktop/hidden-ancestor.webp",
					complete: false,
					naturalWidth: 0,
					naturalHeight: 0,
					parentElement: slideWrapper,
				});
				const task = handleWallpaperChange(
					img as unknown as HTMLImageElement,
					false,
					img.src,
				);
				const offscreen = env.offscreenImages[0];
				assert.ok(offscreen);
				// 切到手账等场景隐藏外层 #wallpaper-wrapper
				outerWrapper.style.display = "none";
				img.complete = true;
				img.naturalWidth = 1920;
				img.naturalHeight = 1080;
				offscreen.naturalWidth = 1920;
				offscreen.naturalHeight = 1080;
				offscreen.onload?.();
				await task;

				assert.equal(env.hueEvents.length, 0);
				assert.equal(env.rootStyleProps.get("--hue"), "210");
			} finally {
				env.restore();
			}
		}

		// 3. 离屏图虽加载完成，但 DOM img 本身仍未 complete / naturalWidth === 0，不得发布颜色
		{
			const env = setupMockColorExtractEnv([0, 220, 40, 255]);
			try {
				const wrapper = createMockWrapper();
				const img = createMockWallpaperImg({
					src: "/wallpapers/desktop/incomplete-dom.webp",
					complete: false,
					naturalWidth: 0,
					naturalHeight: 0,
					parentElement: wrapper,
				});
				const task = handleWallpaperChange(
					img as unknown as HTMLImageElement,
					false,
					img.src,
				);
				const offscreen = env.offscreenImages[0];
				assert.ok(offscreen);
				offscreen.complete = true;
				offscreen.naturalWidth = 1920;
				offscreen.naturalHeight = 1080;
				offscreen.onload?.();
				await task;

				assert.equal(env.hueEvents.length, 0);
				assert.equal(env.rootStyleProps.get("--hue"), "210");
			} finally {
				env.restore();
			}
		}
	});

	it("re-triggers valid hue extraction when returning to Firefly after Macaron interrupted initial load (without re-firing wallpaperChange)", async () => {
		const env = setupMockColorExtractEnv([0, 220, 40, 255]); // 绿色 (~131°)
		try {
			const wrapper = createMockWrapper({ display: "block" });
			const img = createMockWallpaperImg({
				src: "/wallpapers/desktop/firefly-resume.webp",
				complete: false,
				naturalWidth: 0,
				naturalHeight: 0,
				parentElement: wrapper,
			});
			env.setWallpaperImgs([img]);

			// 1. 流萤首屏启动取色，图片尚未加载完，进入离屏加载
			initWallpaperHueFollower();
			assert.equal(env.offscreenImages.length, 1);
			const initialOffscreen = env.offscreenImages[0];
			assert.equal(
				initialOffscreen.src,
				"/wallpapers/desktop/firefly-resume.webp",
			);

			// 2. 加载中途切到手账，触发 lengxi:home-theme-change 作废在途取色
			env.rootAttrs.set("data-home-theme-active", "true");
			env.rootAttrs.set("data-theme-chrome", "persistent");
			wrapper.style.display = "none";
			env.dispatchWindowEvent("lengxi:home-theme-change", {
				chromeHost: "persistent-slots",
			});

			assert.equal(initialOffscreen.src, "");
			assert.equal(env.hueEvents.length, 0);
			assert.equal(env.rootStyleProps.get("--hue"), "210");

			// 3. 隐藏期间壁纸完成加载，期间绝不偷发主题色
			img.complete = true;
			img.naturalWidth = 1920;
			img.naturalHeight = 1080;
			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(env.hueEvents.length, 0);
			assert.equal(env.rootStyleProps.get("--hue"), "210");

			// 4. 切回流萤（WallpaperSection 命中已激活早退，不重新派发 wallpaperChange），
			//    仅通过 lengxi:home-theme-change(chromeHost: "astro-static") 恢复首次合法取色
			env.rootAttrs.delete("data-home-theme-active");
			env.rootAttrs.delete("data-theme-chrome");
			wrapper.style.display = "block";
			env.dispatchWindowEvent("lengxi:home-theme-change", {
				chromeHost: "astro-static",
			});

			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(env.hueEvents.length, 1);
			assert.notEqual(env.rootStyleProps.get("--hue"), "210");
		} finally {
			env.restore();
		}
	});
});

describe("P0-08: WallpaperSection.astro static guard verification", () => {
	it("removes all dead data-route-mode checks, guards prefetch against persistent/home themes, and wires wallpaper-input-guard", () => {
		const src = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/layout/WallpaperSection.astro"),
			"utf8",
		);
		assert.equal(
			src.includes("data-route-mode"),
			false,
			"WallpaperSection.astro must not reference dead attribute data-route-mode.",
		);
		assert.ok(
			src.includes("data-scroll-owner"),
			"WallpaperSection.astro must check canonical data-scroll-owner === 'workspace'.",
		);
		assert.ok(
			src.includes("data-theme-chrome"),
			"WallpaperSection.astro must guard against persistent theme chrome.",
		);
		assert.ok(
			src.includes("@/utils/wallpaper-input-guard"),
			"WallpaperSection.astro must delegate keyboard/touch gating to @/utils/wallpaper-input-guard.",
		);
		assert.ok(
			src.includes("previewOnly: Boolean(appState.isPreviewingWallpaper)"),
			"WallpaperSection carousel notifyWallpaperChange must forward previewOnly to wallpaperChange.",
		);
		assert.ok(
			src.includes("previewOnly: false"),
			"WallpaperSection single-wallpaper notify must emit previewOnly: false without referencing carousel appState.",
		);
		assert.ok(
			src.includes(
				"if (e.detail.restoreBlogDefault) {\n                    appState.isPreviewingWallpaper = false;\n                    if (isWallpaperBlockedByHost()) return;",
			),
			"WallpaperSection restoreBlogDefault must guard against activating slides inside blocked workspace/persistent hosts.",
		);

		const workspaceCss = fs.readFileSync(
			path.join(ROOT_DIR, "src/styles/host-workspace.css"),
			"utf8",
		);
		assert.ok(
			workspaceCss.includes("#pio-container"),
			"host-workspace.css must hide #pio-container inside /chat/ workspace.",
		);
	});

	it("short-circuits color-extract-utils on wallpaperChange({ previewOnly: true }) without persisting hue, and maps tags in searchService", async () => {
		const env = setupMockColorExtractEnv([0, 220, 40, 255]);
		try {
			globalThis.localStorage.setItem("hue", "210");
			env.rootStyleProps.set("--hue", "210");
			const wrapper = createMockWrapper();
			const img = createMockWallpaperImg({
				src: "/wallpapers/desktop/preview-a.webp",
				complete: true,
				naturalWidth: 1920,
				naturalHeight: 1080,
				parentElement: wrapper,
			});

			initWallpaperHueFollower();
			env.dispatchWindowEvent("wallpaperChange", {
				img,
				smooth: false,
				src: "/wallpapers/desktop/preview-a.webp",
				previewOnly: true,
			});
			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(
				globalThis.localStorage.getItem("hue"),
				"210",
				"previewOnly wallpaperChange must NEVER overwrite persisted localStorage hue",
			);
			assert.equal(
				env.hueEvents.length,
				0,
				"previewOnly wallpaperChange must NOT emit persisted hueChange",
			);
		} finally {
			env.restore();
		}

		// Verify searchService maps tags from /api/allPostMeta.json instead of hardcoding []
		const prevFetch = globalThis.fetch;
		clearPostSearchIndexCache();
		try {
			globalThis.fetch = (async () =>
				({
					ok: true,
					status: 200,
					json: async () => [
						{
							id: "post-1",
							title: "Astro Guide",
							description: "desc",
							publishedDate: "2026-01-01",
							published: 1767225600000,
							category: "Tech",
							tags: [" Astro ", "Svelte", "", "  "],
							url: "/posts/post-1/",
						},
					],
				}) as unknown as Response) as typeof fetch;
			const posts = await fetchPostSearchIndex(true);
			assert.equal(posts.length, 1);
			assert.deepEqual(posts[0]?.tags, ["Astro", "Svelte"]);
		} finally {
			globalThis.fetch = prevFetch;
			clearPostSearchIndexCache();
		}
	});
});
