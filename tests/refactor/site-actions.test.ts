import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pauseSiteMusic } from "../../src/core/audioCoordinator";
import { createInertRefCounter } from "../../src/core/overlayCoordinator";
import { resolvePageDescriptor } from "../../src/core/pageDescriptor";
import {
	registerSiteActionHostAdapter,
	type SiteActionHostAdapter,
	siteActions,
} from "../../src/core/siteActions";
import { PUBLIC_THEME_DECLARATIONS } from "../../src/themes/registry";

describe("Site Actions, Audio & Overlay Coordinators", () => {
	it("manages nested site-chrome inert locks with reference counting and safe reset", () => {
		const calls: boolean[] = [];
		const counter = createInertRefCounter((inert) => calls.push(inert));

		counter.acquire();
		counter.acquire();
		assert.equal(counter.count, 2);
		assert.deepEqual(calls, [true]);

		counter.release();
		assert.equal(counter.count, 1);
		assert.deepEqual(calls, [true]);

		counter.release();
		assert.equal(counter.count, 0);
		assert.deepEqual(calls, [true, false]);

		// Extra release must be a safe no-op
		counter.release();
		assert.equal(counter.count, 0);
		assert.deepEqual(calls, [true, false]);

		// Reset unlocks immediately even when nested
		counter.acquire();
		counter.acquire();
		counter.reset();
		assert.equal(counter.count, 0);
		assert.deepEqual(calls, [true, false, true, false]);
	});

	it("handles pauseSiteMusic safely without window and invokes stop/toggle fallback cleanly", () => {
		// In Node SSR environment without window, returns false cleanly
		assert.equal(pauseSiteMusic(), false);

		const g = globalThis as unknown as {
			window?: {
				__fireflyMusic?: {
					stop?: () => boolean;
					togglePlay?: () => void;
					getState?: () => { isPlaying?: boolean };
				};
			};
		};
		const prevWindow = g.window;
		try {
			let stopCalled = 0;
			g.window = {
				__fireflyMusic: {
					stop() {
						stopCalled += 1;
						return true;
					},
				},
			};
			assert.equal(pauseSiteMusic(), true);
			assert.equal(stopCalled, 1);

			let toggleCalled = 0;
			g.window = {
				__fireflyMusic: {
					getState: () => ({ isPlaying: true }),
					togglePlay() {
						toggleCalled += 1;
					},
				},
			};
			assert.equal(pauseSiteMusic(), true);
			assert.equal(toggleCalled, 1);
		} finally {
			if (prevWindow === undefined) {
				delete g.window;
			} else {
				g.window = prevWindow;
			}
		}
	});

	it("dispatches site actions through pure host adapter with rich results and scope forwarding (A4)", async () => {
		const recorded: string[] = [];
		const inertStates: boolean[] = [];
		let currentTheme = "macaron-journal";

		const mockAdapter: SiteActionHostAdapter = {
			getCurrentThemeId: () => currentTheme,
			getSelectableCatalog: () => PUBLIC_THEME_DECLARATIONS,
			switchTheme: async (themeId, options) => {
				recorded.push(
					`switchTheme:${themeId}:${options?.wallpaperId ?? "none"}`,
				);
				if (themeId === "classic-firefly") {
					currentTheme = themeId;
					return "switched";
				}
				if (themeId === "theme-cyber-vapor") {
					return "failed";
				}
				return "unchanged";
			},
			getCurrentPageDescriptor: () => resolvePageDescriptor("/chat/"),
			openSearch: () => recorded.push("openSearch"),
			closeSearch: () => recorded.push("closeSearch"),
			openSettings: (opts) =>
				recorded.push(`openSettings:${opts?.scope ?? "default"}`),
			openColorModePanel: () => recorded.push("openColorModePanel"),
			openNavigationDrawer: () => recorded.push("openNavigationDrawer"),
			closeAllOverlays: (exceptId) =>
				recorded.push(`closeAllOverlays:${exceptId ?? "all"}`),
			applyChromeInert: (inert) => inertStates.push(inert),
			navigate: (href) => recorded.push(`navigate:${href}`),
			showToast: (msg) => recorded.push(`toast:${msg}`),
		};

		const unregister = registerSiteActionHostAdapter(mockAdapter);
		try {
			const failedRes = await siteActions.selectTheme("theme-cyber-vapor");
			assert.deepEqual(failedRes, {
				ok: false,
				status: "failed",
				themeId: "theme-cyber-vapor",
			});

			const wpCrossRes =
				await siteActions.selectSiteWallpaper("firefly-breeze");
			assert.equal(wpCrossRes.ok, true);
			assert.equal(wpCrossRes.reason, "switched-theme-and-wallpaper");
			assert.equal(wpCrossRes.themeId, "classic-firefly");
			assert.equal(wpCrossRes.wallpaperId, "firefly-breeze");

			siteActions.openSettings({ scope: "chat" });
			siteActions.openSettings({ scope: "site" });
			siteActions.openSearch();
			siteActions.openColorModePanel();
			siteActions.openNavigationDrawer();
			siteActions.setSiteChromeInert(true);
			siteActions.setSiteChromeInert(false);
			siteActions.showToast("saved");
			assert.equal(siteActions.getCurrentPageDescriptor().kind, "chat");

			assert.deepEqual(recorded, [
				"switchTheme:theme-cyber-vapor:none",
				"switchTheme:classic-firefly:firefly-breeze",
				"openSettings:chat",
				"openSettings:site",
				"openSearch",
				"openColorModePanel",
				"openNavigationDrawer",
				"toast:saved",
			]);
			assert.deepEqual(inertStates, [true, false]);
		} finally {
			unregister();
		}
	});
});
