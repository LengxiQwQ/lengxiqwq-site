import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
	createSelectionCoordinator,
	getSelectionCoordinator,
	isRealBrowserRuntime,
} from "../../src/core/selectionStore";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

describe("B1: Single Committed Selection Truth, Visual Switch Ref-Lock & Page-Instance Guard", () => {
	it("preserves in-memory committed theme and wallpaper selection across failed storage and tracks monotonic intents", () => {
		const coord = createSelectionCoordinator();
		assert.equal(coord.getCommittedThemeId(), null);

		const intent1 = coord.beginSelectionIntent();
		assert.equal(intent1.intentSeq, 1);
		assert.equal(intent1.pageInstanceId, 1);
		assert.equal(coord.isLatestSelectionIntent(intent1.intentSeq), true);

		// A newer intent (e.g. rapid second theme click or wallpaper click) invalidates intent1
		const intent2 = coord.beginSelectionIntent();
		assert.equal(intent2.intentSeq, 2);
		assert.equal(coord.isLatestSelectionIntent(intent1.intentSeq), false);
		assert.equal(coord.isLatestSelectionIntent(intent2.intentSeq), true);

		coord.setCommittedThemeId("theme-ocean-soda");
		coord.setCommittedWallpaperId("theme-ocean-soda", "ocean-sky");
		assert.equal(coord.getCommittedThemeId(), "theme-ocean-soda");
		assert.equal(
			coord.getCommittedWallpaperId("theme-ocean-soda"),
			"ocean-sky",
		);
	});

	it("allows theme intent to survive Swup navigation while blocking stale pre-swap scroll restoration", () => {
		const coord = createSelectionCoordinator();
		const intent = coord.beginSelectionIntent();
		assert.equal(coord.isCurrentPageInstance(intent.pageInstanceId), true);

		// Swup content:replace bumps pageInstanceId while intent is still in-flight
		const nextPageId = coord.bumpPageInstance();
		assert.equal(nextPageId, intent.pageInstanceId + 1);

		// User's theme intent is still the latest (may commit theme),
		// but old page DOM/scroll snapshot is strictly blocked from applying to the new page!
		assert.equal(coord.isLatestSelectionIntent(intent.intentSeq), true);
		assert.equal(coord.isCurrentPageInstance(intent.pageInstanceId), false);
	});

	it("releases visual is-theme-switching lock cleanly even when a same-frame second intent exits early (R26 P1-1)", () => {
		const coord = createSelectionCoordinator();
		const states: boolean[] = [];
		const onChange = (active: boolean) => states.push(active);

		// First switch commits and acquires visual switch lock
		const intent1 = coord.beginSelectionIntent();
		const release1 = coord.acquireVisualSwitchLock(onChange);
		assert.equal(coord.getVisualSwitchLockCount(), 1);
		assert.deepEqual(states, [true]);

		// Same-frame duplicate call bumps intentSeq then exits early as "unchanged" (never acquires visual lock)
		const intent2 = coord.beginSelectionIntent();
		assert.equal(coord.isLatestSelectionIntent(intent1.intentSeq), false);
		assert.equal(coord.isLatestSelectionIntent(intent2.intentSeq), true);

		// Paired rAF release of intent1 STILL clears the lock even though intent1 is no longer latest!
		release1();
		release1(); // idempotent double-release guard
		assert.equal(coord.getVisualSwitchLockCount(), 0);
		assert.deepEqual(states, [true, false]);

		// Nested locks stay active until all release or reset; stale pre-reset handles never decrement newer locks (R27 P3-1)
		const rA = coord.acquireVisualSwitchLock(onChange);
		const rB = coord.acquireVisualSwitchLock(onChange);
		assert.equal(coord.getVisualSwitchLockCount(), 2);
		rA();
		assert.equal(coord.getVisualSwitchLockCount(), 1);
		coord.resetVisualSwitchLocks(onChange);
		assert.equal(coord.getVisualSwitchLockCount(), 0);
		const rAfterReset = coord.acquireVisualSwitchLock(onChange);
		assert.equal(coord.getVisualSwitchLockCount(), 1);
		// Calling stale pre-reset handle rB() MUST NOT affect the post-reset lock rAfterReset!
		rB();
		assert.equal(coord.getVisualSwitchLockCount(), 1);
		rAfterReset();
		assert.equal(coord.getVisualSwitchLockCount(), 0);
	});

	it("never shares global selection singleton under partial SSR window shims (R27 P0-1 & P2-1)", () => {
		const g = globalThis as unknown as Record<string, unknown>;
		const hadWindow = "window" in g;
		const prevWindow = g.window;
		try {
			// Simulate Astro 7 Dev SSR partial window shim (no document / no addEventListener)
			g.window = {};
			assert.equal(isRealBrowserRuntime(), false);
			const c1 = getSelectionCoordinator();
			c1.setCommittedThemeId("theme-ocean-soda");
			const c2 = getSelectionCoordinator();
			assert.notEqual(c1, c2);
			assert.equal(c2.getCommittedThemeId(), null);
		} finally {
			if (hadWindow) {
				g.window = prevWindow;
			} else {
				delete g.window;
			}
		}
	});

	it("guarantees getStoredHomeTheme is pure read (zero localStorage writes) and setHue guards storage errors (R26 P1-2 & P2-1)", () => {
		const stateSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/home-themes/state.ts"),
			"utf8",
		);
		const getStoredMatch = stateSrc.match(
			/export function getStoredHomeTheme\(\): HomeThemeId \{[\s\S]*?\n\}/,
		);
		assert.ok(getStoredMatch, "getStoredHomeTheme function must exist");
		assert.equal(
			/localStorage\.(setItem|removeItem)/.test(getStoredMatch[0]),
			false,
			"getStoredHomeTheme must never mutate localStorage as a read side effect.",
		);
		assert.ok(
			stateSrc.includes("syncThemeSelectionFromStorageEvent"),
			"state.ts must expose explicit external storage-event boundary sync.",
		);

		const settingSrc = fs
			.readFileSync(path.join(ROOT_DIR, "src/utils/setting-utils.ts"), "utf8")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.ok(
			settingSrc.includes("export function safeSetStorageItem(") &&
				settingSrc.includes("export function safeRemoveStorageItem("),
			"setting-utils.ts must centralize localStorage writes/removals through safe storage helpers.",
		);
		// 所有写入/删除统一经 getSafeLocalStorage() 封装，严禁出现裸 localStorage.setItem/removeItem
		assert.ok(
			settingSrc.includes("function getSafeLocalStorage("),
			"setting-utils.ts must guard localStorage getter access via getSafeLocalStorage().",
		);
		assert.equal(
			settingSrc.match(/localStorage\.getItem\(/g)?.length ?? 0,
			0,
			"setting-utils.ts must not contain bare localStorage.getItem calls.",
		);
		assert.equal(
			settingSrc.match(/localStorage\.setItem\(/g)?.length ?? 0,
			0,
			"setting-utils.ts must not contain bare localStorage.setItem calls.",
		);
		assert.equal(
			settingSrc.match(/localStorage\.removeItem\(/g)?.length ?? 0,
			0,
			"setting-utils.ts must not contain bare localStorage.removeItem calls.",
		);
		assert.equal(
			settingSrc.match(/storage\.setItem\(/g)?.length ?? 0,
			1,
			"setting-utils.ts must centralize storage.setItem inside safeSetStorageItem.",
		);
		assert.equal(
			settingSrc.match(/storage\.removeItem\(/g)?.length ?? 0,
			1,
			"setting-utils.ts must centralize storage.removeItem inside safeRemoveStorageItem.",
		);

		const displaySettingsSrc = fs
			.readFileSync(
				path.join(
					ROOT_DIR,
					"src/components/controls/DisplaySettingsIntegrated.svelte",
				),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.equal(
			/localStorage\.(setItem|removeItem)\(/.test(displaySettingsSrc),
			false,
			"DisplaySettingsIntegrated.svelte must use safeSetStorageItem/safeRemoveStorageItem instead of bare localStorage writes.",
		);
	});

	it("keeps setHue / setThemeHueMode / setTheme exception-free and event-complete under QuotaExceededError", async () => {
		const origWindow = (globalThis as Record<string, unknown>).window;
		const origDocument = (globalThis as Record<string, unknown>).document;
		const origLocalStorage = (globalThis as Record<string, unknown>)
			.localStorage;
		const dispatched: Array<{ type: string; detail: unknown }> = [];
		const styleProps = new Map<string, string>();
		const classSet = new Set<string>();
		const attrs = new Map<string, string>();
		const fakeDocEl = {
			classList: {
				contains: (c: string) => classSet.has(c),
				add: (c: string) => {
					classSet.add(c);
				},
				remove: (c: string) => {
					classSet.delete(c);
				},
			},
			style: {
				colorScheme: "",
				setProperty: (k: string, v: string) => {
					styleProps.set(k, v);
				},
				getPropertyValue: (k: string) => styleProps.get(k) ?? "",
			},
			getAttribute: (k: string) => attrs.get(k) ?? null,
			setAttribute: (k: string, v: string) => {
				attrs.set(k, v);
			},
		};
		const throwingStorage = {
			getItem: () => null,
			setItem: () => {
				const err = new Error("QuotaExceededError");
				err.name = "QuotaExceededError";
				throw err;
			},
			removeItem: () => {
				const err = new Error("QuotaExceededError");
				err.name = "QuotaExceededError";
				throw err;
			},
		};
		try {
			(globalThis as Record<string, unknown>).localStorage = throwingStorage;
			(globalThis as Record<string, unknown>).document = {
				documentElement: fakeDocEl,
				querySelector: (sel: string) => (sel === ":root" ? fakeDocEl : null),
			};
			(globalThis as Record<string, unknown>).window = {
				localStorage: throwingStorage,
				matchMedia: () => ({
					matches: false,
					addEventListener: () => {},
					removeEventListener: () => {},
				}),
				dispatchEvent: (ev: Event) => {
					dispatched.push({
						type: ev.type,
						detail: (ev as CustomEvent).detail,
					});
					return true;
				},
			};

			const settingUtils = await import("../../src/utils/setting-utils");
			assert.doesNotThrow(() => settingUtils.setHue(240));
			assert.equal(styleProps.get("--hue"), "240");

			assert.doesNotThrow(() => settingUtils.setThemeHueMode("custom"));
			assert.deepEqual(
				dispatched.map((e) => e.type),
				["themeHueModeChange", "followWallpaperHueChange"],
			);

			assert.doesNotThrow(() => settingUtils.setTheme("dark"));
			assert.equal(classSet.has("dark"), true);
		} finally {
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
			if (origLocalStorage === undefined) {
				delete (globalThis as Record<string, unknown>).localStorage;
			} else {
				(globalThis as Record<string, unknown>).localStorage = origLocalStorage;
			}
		}
	});
});
