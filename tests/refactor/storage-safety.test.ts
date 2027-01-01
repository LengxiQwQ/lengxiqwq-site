import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { getSerializableChatPreferenceDefaults } from "../../src/components/pages/chat/chatPreferences";
import {
	getWallpaperHuePresets,
	resetSessionStorageFallback,
	safeGetStorageItem,
	safeRemoveStorageItem,
	safeSetStorageItem,
} from "../../src/utils/setting-utils";

const ROOT = process.cwd();

function createMockElement() {
	const attrs = new Map<string, string>();
	const classes = new Set<string>();
	const styleMap = new Map<string, string>();
	return {
		attributes: attrs,
		classList: {
			add: (...names: string[]) => {
				for (const n of names) classes.add(n);
			},
			remove: (...names: string[]) => {
				for (const n of names) classes.delete(n);
			},
			contains: (n: string) => classes.has(n),
			toggle: (n: string, force?: boolean) => {
				if (force === undefined) {
					if (classes.has(n)) classes.delete(n);
					else classes.add(n);
				} else if (force) {
					classes.add(n);
				} else {
					classes.delete(n);
				}
			},
		},
		style: {
			setProperty: (k: string, v: string) => styleMap.set(k, String(v)),
			getPropertyValue: (k: string) => styleMap.get(k) ?? "",
			removeProperty: (k: string) => styleMap.delete(k),
		},
		setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
		getAttribute: (k: string) => attrs.get(k) ?? null,
		hasAttribute: (k: string) => attrs.has(k),
		removeAttribute: (k: string) => attrs.delete(k),
	};
}

function createRealLayoutRuntimeConfig() {
	return {
		mapKey: "lengxi-theme-wallpaper-map",
		assets: {
			"sakura-slope": {
				id: "sakura-slope",
				desktopSrc: "/wallpapers/desktop/sakura.webp",
				mobileSrc: "/wallpapers/mobile/sakura.webp",
				defaultHue: 330,
			},
		},
		themes: {
			"macaron-journal": {
				defaultWallpaperId: "sakura-slope",
				wallpaperIds: ["sakura-slope"],
			},
		},
	};
}

test("P0-03: setting-utils survives throwing getter & QuotaExceededError while retaining in-session choices", () => {
	const originalDesc = Object.getOwnPropertyDescriptor(
		globalThis,
		"localStorage",
	);
	const origWindow = (globalThis as Record<string, unknown>).window;
	const origDocument = (globalThis as Record<string, unknown>).document;
	try {
		(globalThis as Record<string, unknown>).window = {};
		(globalThis as Record<string, unknown>).document = {};
		resetSessionStorageFallback();

		// 1. Throwing localStorage getter: retains in-session writes/removals
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			get() {
				throw new Error("SecurityError: storage denied");
			},
		});
		assert.equal(safeGetStorageItem("theme"), null);
		safeSetStorageItem("theme", "dark");
		assert.equal(safeGetStorageItem("theme"), "dark");
		safeRemoveStorageItem("theme");
		assert.equal(safeGetStorageItem("theme"), null);

		// 3. Literal "null" or array JSON in wallpaperHuePresets never crashes getWallpaperHuePresets()
		safeSetStorageItem("wallpaperHuePresets", "null");
		assert.deepEqual(getWallpaperHuePresets(), {});
		safeSetStorageItem("wallpaperHuePresets", "[1,2,3]");
		assert.deepEqual(getWallpaperHuePresets(), {});

		// 2. Readable storage with QuotaExceededError on write: session fallback overrides stale storage value
		resetSessionStorageFallback();
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem(k: string) {
					return k === "theme" ? "light" : null;
				},
				setItem() {
					throw new Error("QuotaExceededError");
				},
				removeItem() {
					throw new Error("SecurityError");
				},
			},
		});
		assert.equal(safeGetStorageItem("theme"), "light");
		safeSetStorageItem("theme", "dark");
		assert.equal(safeGetStorageItem("theme"), "dark");
		safeRemoveStorageItem("theme");
		assert.equal(safeGetStorageItem("theme"), null);

		// 3. Literal "null" or array JSON in wallpaperHuePresets never crashes getWallpaperHuePresets()
		safeSetStorageItem("wallpaperHuePresets", "null");
		assert.deepEqual(getWallpaperHuePresets(), {});
		safeSetStorageItem("wallpaperHuePresets", "[1,2,3]");
		assert.deepEqual(getWallpaperHuePresets(), {});
	} finally {
		resetSessionStorageFallback();
		if (originalDesc) {
			Object.defineProperty(globalThis, "localStorage", originalDesc);
		} else {
			delete (globalThis as Record<string, unknown>).localStorage;
		}
		if (origWindow === undefined) {
			delete (globalThis as Record<string, unknown>).window;
		} else {
			(globalThis as Record<string, unknown>).window = origWindow;
		}
		if (origDocument === undefined) {
			delete (globalThis as Record<string, unknown>).document;
		} else {
			(globalThis as Record<string, unknown>).document = origDocument;
		}
	}
});

test("P0-03: real Layout.astro inline scripts preserve static wallpaper hue & chat boot under throwing getter and corrupt JSON", () => {
	const layoutSrc = fs.readFileSync(
		path.join(ROOT, "src/layouts/Layout.astro"),
		"utf8",
	);

	const headScriptMatch = layoutSrc.match(
		/<script\s+is:inline\s+data-swup-ignore-script\s+define:vars=\{\{[\s\S]*?defaultMode[\s\S]*?\}\}\s*>([\s\S]*?)<\/script>/,
	);
	assert.ok(headScriptMatch, "Expected primary Layout.astro inline script");

	const cardScriptMatch = layoutSrc.match(
		/<script\s+is:inline\s+data-swup-ignore-script\s+define:vars=\{\{[\s\S]*?defaultBorder[\s\S]*?\}\}\s*>([\s\S]*?)<\/script>/,
	);
	assert.ok(cardScriptMatch, "Expected card-style Layout.astro inline script");

	const runLayoutHead = (opts: {
		pathname: string;
		storageMode: "throw-getter" | "corrupt-json";
		staticPresets?: Record<string, number>;
	}) => {
		const docEl = createMockElement();
		docEl.setAttribute("data-site-theme", "macaron-journal");
		const bodyEl = createMockElement();
		const themeMeta = createMockElement();
		const sandboxWindow: Record<string, unknown> = {
			innerWidth: 1440,
			location: { pathname: opts.pathname, search: "" },
			matchMedia: () => ({ matches: false }),
			addEventListener: () => {},
			requestAnimationFrame: () => 1,
		};
		const attachStorage = (target: Record<string, unknown>) => {
			if (opts.storageMode === "throw-getter") {
				Object.defineProperty(target, "localStorage", {
					configurable: true,
					get() {
						throw new Error("SecurityError: localStorage disabled");
					},
				});
			} else {
				Object.defineProperty(target, "localStorage", {
					configurable: true,
					value: {
						getItem(key: string) {
							if (
								key === "wallpaperHuePresets" ||
								key === "extractedWallpaperHues" ||
								key === "lengxi-theme-wallpaper-map" ||
								key === "fireflyChatAppearance"
							) {
								return "{not-valid-json";
							}
							return null;
						},
						setItem() {},
						removeItem() {},
					},
				});
			}
		};
		attachStorage(sandboxWindow);

		const sandbox: Record<string, unknown> = {
			window: sandboxWindow,
			navigator: { userAgent: "Mozilla/5.0" },
			document: {
				documentElement: docEl,
				body: bodyEl,
				readyState: "loading",
				querySelector: (sel: string) =>
					sel.includes("theme-color") ? themeMeta : null,
			},
			requestAnimationFrame: () => 1,
			getComputedStyle: () => ({ getPropertyValue: () => "" }),
			PAGE_WIDTH: 75,
			defaultMode: "light",
			defaultTheme: "light",
			darkTheme: "github-dark",
			lightTheme: "github-light",
			baseUrl: "/",
			configHue: 250,
			defaultWallpaperMode: "fullscreen",
			isWallpaperSwitchable: true,
			fullscreenLayout: "hero",
			isFullscreenLayoutSwitchable: true,
			cardTransparentOpacity: 0.85,
			siteWallpaperRuntimeConfig: createRealLayoutRuntimeConfig(),
			wallpaperSrcList: ["/wallpapers/desktop/sakura.webp"],
			wallpaperHuePresets: opts.staticPresets ?? {
				"/wallpapers/desktop/sakura.webp": 318,
			},
			chatWallpapers: null,
			isChatDevEnv: false,
			chatPrefDefaults: getSerializableChatPreferenceDefaults(),
			defaultBorder: true,
			defaultFollowTheme: true,
		};
		attachStorage(sandbox);

		vm.runInNewContext(headScriptMatch[1], sandbox);
		vm.runInNewContext(cardScriptMatch[1], sandbox);
		return { docEl, bodyEl, sandboxWindow };
	};

	// 1. Blog route + throwing getter: static wallpaperHuePresets (318) MUST survive (not skipped to configHue 250)
	const blogThrow = runLayoutHead({
		pathname: "/",
		storageMode: "throw-getter",
	});
	assert.equal(
		blogThrow.docEl.getAttribute("data-wallpaper-mode"),
		"fullscreen",
	);
	assert.equal(blogThrow.docEl.getAttribute("data-fullscreen-layout"), "hero");
	assert.equal(
		blogThrow.sandboxWindow.__initialWallpaperSrc,
		"/wallpapers/desktop/sakura.webp",
	);
	assert.equal(blogThrow.docEl.style.getPropertyValue("--hue"), "318");
	assert.equal(blogThrow.docEl.classList.contains("enable-card-border"), true);

	// 2. Blog route + corrupt JSON: static wallpaperHuePresets (318) MUST survive
	const blogCorrupt = runLayoutHead({
		pathname: "/",
		storageMode: "corrupt-json",
	});
	assert.equal(blogCorrupt.docEl.style.getPropertyValue("--hue"), "318");

	// 2b. Empty static presets + throwing getter: falls back to assetDefaultHue (330)
	const blogAssetDefault = runLayoutHead({
		pathname: "/",
		storageMode: "throw-getter",
		staticPresets: {},
	});
	assert.equal(blogAssetDefault.docEl.style.getPropertyValue("--hue"), "330");

	// 3. Chat route + throwing getter: chat boot completes cleanly with real production defaults
	const realChatDefaults = getSerializableChatPreferenceDefaults();
	const chatThrow = runLayoutHead({
		pathname: "/chat/",
		storageMode: "throw-getter",
	});
	assert.equal(chatThrow.docEl.getAttribute("data-chat-page"), "true");
	assert.equal(
		chatThrow.docEl.getAttribute("data-chat-theme"),
		realChatDefaults.defaultThemePreset,
	);
	assert.equal(
		chatThrow.docEl.getAttribute("data-chat-layout"),
		realChatDefaults.defaultLayoutPreset,
	);
});

test("P0-03: MusicManager.astro centralizes localStorage inside safe helpers with zero stray calls", () => {
	const musicSrc = fs.readFileSync(
		path.join(ROOT, "src/components/features/MusicManager.astro"),
		"utf8",
	);
	assert.equal(
		musicSrc.includes("readSafeMusicVolume("),
		true,
		"MusicManager.astro must use safe volume reader",
	);
	assert.equal(
		musicSrc.includes("writeSafeMusicVolume("),
		true,
		"MusicManager.astro must use safe volume writer",
	);
	// Exactly 2 localStorage touches total (1 read inside readSafeMusicVolume, 1 write inside writeSafeMusicVolume)
	const matches = musicSrc.match(/localStorage\./g) ?? [];
	assert.equal(matches.length, 2);
});
