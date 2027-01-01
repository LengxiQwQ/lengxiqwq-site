import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	alignViewportToPostAnchor,
	buildHomeFeedFilterSig,
	captureFirstHomePostId,
	captureVisibleHomePostAnchor,
	captureVisibleHomePostAnchorId,
	createHomeFeedStateStore,
	findPageIndexForPostId,
	MAX_HOME_FEED_HISTORY_ENTRIES,
} from "../../src/core/homeFeedState";

describe("B5: Neutral Home Feed State & Cross-Family Post ID Anchor Handoff", () => {
	it("retains filter, sort, viewMode, anchorPostId, and per-family pages independently of family components", () => {
		const store = createHomeFeedStateStore();
		store.update({
			selectedCategory: "技术",
			selectedTag: "Astro",
			sortBy: "words",
			viewMode: "grid",
			anchorPostId: "post-08",
		});
		store.setFamilyPage("macaron", 2);
		store.setFamilyPage("firefly", 1);

		const snap = store.getSnapshot();
		assert.equal(snap.selectedCategory, "技术");
		assert.equal(snap.selectedTag, "Astro");
		assert.equal(snap.sortBy, "words");
		assert.equal(snap.viewMode, "grid");
		assert.equal(snap.anchorPostId, "post-08");
		assert.equal(store.getFamilyPage("macaron"), 2);
		assert.equal(store.getFamilyPage("firefly"), 1);
		// Unknown family falls back cleanly without inheriting another family's page index
		assert.equal(store.getFamilyPage("cinema", 1), 1);

		store.reset();
		assert.equal(store.getSnapshot().selectedCategory, null);
		assert.equal(store.getSnapshot().anchorPostId, null);
	});

	it("maps a stable anchor post ID across families with different page sizes without equating raw page numbers", () => {
		const postIds = Array.from(
			{ length: 20 },
			(_, idx) => `post-${String(idx + 1).padStart(2, "0")}`,
		);
		// post-08 is index 7: on Firefly (10/page) it lives on page 1; on Macaron (6/page) it lives on page 2!
		assert.equal(findPageIndexForPostId(postIds, "post-08", 10), 1);
		assert.equal(findPageIndexForPostId(postIds, "post-08", 6), 2);
		// post-13 is index 12: Firefly page 2, Macaron page 3
		assert.equal(findPageIndexForPostId(postIds, "post-13", 10), 2);
		assert.equal(findPageIndexForPostId(postIds, "post-13", 6), 3);
		// Missing or null anchor returns null cleanly
		assert.equal(findPageIndexForPostId(postIds, "non-existent", 6), null);
		assert.equal(findPageIndexForPostId(postIds, null, 6), null);
	});

	it("preserves preferredPostId on same-row grid ties when capturing visible home post anchor", () => {
		const prevWin = (globalThis as { window?: unknown }).window;
		const prevDoc = (globalThis as { document?: unknown }).document;
		try {
			(globalThis as { window?: unknown }).window = { innerHeight: 900 };
			(globalThis as { document?: unknown }).document = {};

			const makeCard = (id: string, top: number) => ({
				getAttribute: (name: string) => (name === "data-post-id" ? id : null),
				getBoundingClientRect: () => ({
					top,
					bottom: top + 200,
					width: 320,
					height: 200,
				}),
			});

			const mockRoot = {
				querySelectorAll: () => [
					makeCard("post-left-col", 216),
					makeCard("post-right-col", 216),
				],
			} as unknown as ParentNode;

			// Without preference, picks first card in row
			assert.equal(captureVisibleHomePostAnchorId(mockRoot), "post-left-col");
			// With preferredPostId in the same row, keeps preferred anchor instead of jumping columns
			assert.equal(
				captureVisibleHomePostAnchorId(mockRoot, "post-right-col"),
				"post-right-col",
			);
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
			if (prevDoc === undefined) {
				delete (globalThis as { document?: unknown }).document;
			} else {
				(globalThis as { document?: unknown }).document = prevDoc;
			}
		}
	});
});

describe("R03 F09 & F10 (Batch 3b-Core): Bounded History Restore, Collision-Free FilterSig & Zero-Scroll Offscreen Guards", () => {
	it("produces collision-free JSON-array filter signatures even when category/tag contain pipe characters", () => {
		const sig1 = buildHomeFeedFilterSig("a|b", null, "latest");
		const sig2 = buildHomeFeedFilterSig("a", "b", "latest");
		const sig3 = buildHomeFeedFilterSig("", "", "latest");
		const sig4 = buildHomeFeedFilterSig(null, null, "latest");
		assert.notEqual(sig1, sig2);
		assert.notEqual(sig3, sig4);
		assert.equal(sig4, JSON.stringify([null, null, "latest"]));
		assert.equal(
			buildHomeFeedFilterSig(undefined, undefined, undefined),
			JSON.stringify([null, null, "latest"]),
		);
	});

	it("returns null from captureVisibleHomePostAnchor when all cards are offscreen while captureFirstHomePostId still resolves for pagination-only handoff", () => {
		const prevWin = (globalThis as { window?: unknown }).window;
		const prevDoc = (globalThis as { document?: unknown }).document;
		const scrollCalls: Array<{ top?: number; behavior?: string }> = [];
		try {
			(globalThis as { window?: unknown }).window = {
				innerHeight: 800,
				scrollY: 0,
				scrollTo: (opts: { top?: number; behavior?: string }) => {
					scrollCalls.push(opts);
				},
			};
			(globalThis as { document?: unknown }).document = {
				documentElement: { scrollHeight: 3000 },
			};

			const makeCard = (id: string, top: number) => ({
				getAttribute: (name: string) => (name === "data-post-id" ? id : null),
				getBoundingClientRect: () => ({
					top,
					bottom: top + 200,
					width: 320,
					height: 200,
				}),
			});

			// All cards sit below viewport (e.g. Hero covers initial screen)
			const offscreenRoot = {
				querySelectorAll: () => [
					makeCard("post-21", 920),
					makeCard("post-22", 1160),
				],
			} as unknown as ParentNode;

			assert.equal(captureVisibleHomePostAnchor(offscreenRoot), null);
			assert.equal(captureVisibleHomePostAnchorId(offscreenRoot), null);
			assert.equal(captureFirstHomePostId(offscreenRoot), "post-21");

			// alignViewportToPostAnchor with preferredOffsetPx=null MUST NOT scroll unless allowDefaultOffset=true
			assert.equal(
				alignViewportToPostAnchor("post-21", offscreenRoot, null),
				false,
			);
			assert.equal(
				alignViewportToPostAnchor("post-21", offscreenRoot, undefined),
				false,
			);
			assert.deepEqual(scrollCalls, []);

			// Explicit numeric offset scrolls cleanly
			assert.equal(
				alignViewportToPostAnchor("post-21", offscreenRoot, 140),
				true,
			);
			assert.equal(scrollCalls.length, 1);
			assert.equal(scrollCalls[0]?.top, 780);

			// Explicit allowDefaultOffset scrolls cleanly using default clamped offset (96)
			assert.equal(
				alignViewportToPostAnchor("post-21", offscreenRoot, null, {
					allowDefaultOffset: true,
				}),
				true,
			);
			assert.equal(scrollCalls.length, 2);
			assert.equal(scrollCalls[1]?.top, 824);
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
			if (prevDoc === undefined) {
				delete (globalThis as { document?: unknown }).document;
			} else {
				(globalThis as { document?: unknown }).document = prevDoc;
			}
		}
	});

	it("manages bounded 32-entry history snapshots with single-consume per pageInstanceId, family neutrality, anchor patching, and forward-branch truncation", () => {
		const store = createHomeFeedStateStore();

		// 1. Bounded LRU eviction at MAX_HOME_FEED_HISTORY_ENTRIES (32)
		for (let i = 0; i < MAX_HOME_FEED_HISTORY_ENTRIES + 5; i += 1) {
			store.saveHistoryEntry({
				historyIndex: i,
				pathname: "/",
				familyId: "macaron",
				page: i + 1,
				selectedCategory: null,
				selectedTag: null,
				sortBy: "latest",
				viewMode: "list",
				anchorPostId: null,
				anchorOffsetPx: null,
			});
		}
		assert.equal(store.getHistoryEntryCount(), MAX_HOME_FEED_HISTORY_ENTRIES);
		assert.equal(store.getHistoryEntry(0), null);
		assert.equal(store.getHistoryEntry(4), null);
		assert.equal(store.getHistoryEntry(5)?.page, 6);
		assert.equal(
			store.getHistoryEntry(MAX_HOME_FEED_HISTORY_ENTRIES + 4)?.page,
			MAX_HOME_FEED_HISTORY_ENTRIES + 5,
		);

		store.reset();

		// 2. /3/ -> flip to page 5 -> visit:start patches anchor -> navigate /posts/a/ -> Back consumes ONCE
		store.setCurrentNavigation({
			pageInstanceId: 2,
			entryReason: "explicit",
			historyIndex: 1,
		});
		store.saveHistoryEntry({
			historyIndex: 1,
			pathname: "/3/",
			familyId: "macaron",
			page: 5,
			selectedCategory: "随笔",
			selectedTag: null,
			sortBy: "words",
			viewMode: "grid",
			anchorPostId: null,
			anchorOffsetPx: null,
		});
		store.patchHistoryEntryAnchor({
			historyIndex: 1,
			pathname: "/3/",
			familyId: "macaron",
			anchorPostId: "post-27",
			anchorOffsetPx: 168.4,
		});
		assert.equal(store.getHistoryEntry(1)?.page, 5);
		assert.equal(store.getHistoryEntry(1)?.anchorPostId, "post-27");
		assert.equal(store.getHistoryEntry(1)?.anchorOffsetPx, 168);

		// Forward visit to /posts/a/ at index 2 preserves index 1
		store.setCurrentNavigation({
			pageInstanceId: 3,
			entryReason: "explicit",
			historyIndex: 2,
		});
		assert.equal(store.getHistoryEntry(1)?.page, 5);

		// Back to /3/ at index 1
		store.setCurrentNavigation({
			pageInstanceId: 4,
			entryReason: "history",
			historyIndex: 1,
		});
		// Wrong family or wrong pathname or wrong pageInstanceId does NOT consume
		assert.equal(store.consumeHistoryEntryForPage(4, "/3/", "firefly"), null);
		assert.equal(store.consumeHistoryEntryForPage(4, "/", "macaron"), null);
		assert.equal(store.consumeHistoryEntryForPage(99, "/3/", "macaron"), null);
		assert.equal(store.getCurrentNavigation().historyEntryConsumed, false);

		// Matching consume succeeds ONCE and blocks any second consume on same pageInstanceId
		const consumed = store.consumeHistoryEntryForPage(4, "/3/", "macaron");
		assert.ok(consumed);
		assert.equal(consumed.page, 5);
		assert.equal(consumed.selectedCategory, "随笔");
		assert.equal(consumed.sortBy, "words");
		assert.equal(consumed.viewMode, "grid");
		assert.equal(consumed.anchorPostId, "post-27");
		assert.equal(consumed.anchorOffsetPx, 168);
		assert.equal(store.getCurrentNavigation().historyEntryConsumed, true);
		assert.equal(store.consumeHistoryEntryForPage(4, "/3/", "macaron"), null);

		// 3. Same-page theme switch marks history entry consumed (C-8a) so it cannot replay
		store.setCurrentNavigation({
			pageInstanceId: 5,
			entryReason: "history",
			historyIndex: 1,
		});
		store.markHistoryEntryConsumed(5);
		assert.equal(store.consumeHistoryEntryForPage(5, "/3/", "macaron"), null);

		// 4. Forward branch reuse collision: explicit push to index 1 truncates >= 1,
		//    whereas historyAction="replace" only clears slot 1 and preserves surviving Forward entries > 1 (R-C03-B3B-CORE P2-1)
		store.saveHistoryEntry({
			historyIndex: 1,
			pathname: "/3/",
			familyId: "macaron",
			page: 5,
			selectedCategory: null,
			selectedTag: null,
			sortBy: "latest",
			viewMode: "list",
			anchorPostId: "post-27",
			anchorOffsetPx: 140,
		});
		store.saveHistoryEntry({
			historyIndex: 2,
			pathname: "/",
			familyId: "macaron",
			page: 3,
			selectedCategory: null,
			selectedTag: null,
			sortBy: "latest",
			viewMode: "list",
			anchorPostId: "post-14",
			anchorOffsetPx: 160,
		});
		store.setCurrentNavigation({
			pageInstanceId: 6,
			entryReason: "explicit",
			historyIndex: 1,
			historyAction: "replace",
		});
		assert.equal(store.getHistoryEntry(1), null);
		assert.equal(
			store.getHistoryEntry(2)?.page,
			3,
			"historyAction='replace' must preserve surviving browser Forward entries > current index",
		);
		store.setCurrentNavigation({
			pageInstanceId: 7,
			entryReason: "explicit",
			historyIndex: 1,
			historyAction: "push",
		});
		assert.equal(store.getHistoryEntry(2), null);
		assert.equal(store.consumeHistoryEntryForPage(7, "/3/", "macaron"), null);
	});

	it("R-C03-B3B-CORE P1-1, P1-2 & P2-2: aligns cold-start initial historyIndex=1 with migration, clears stale old-family zombie bucket on cross-family leave, and avoids fabricating filter-polluted/empty entries", () => {
		const store = createHomeFeedStateStore();
		// P1-1: default initial historyIndex aligns with Swup 4.9.2 index=1
		assert.equal(store.getCurrentNavigation().historyIndex, 1);

		// Simulate delayed swup:enable recalibration when browser already holds history.state.index=4
		store.saveHistoryEntry({
			historyIndex: 1,
			pathname: "/3/",
			familyId: "macaron",
			page: 4,
			selectedCategory: null,
			selectedTag: null,
			sortBy: "latest",
			viewMode: "list",
			anchorPostId: null,
			anchorOffsetPx: null,
		});
		store.syncInitialHistoryIndex(4);
		assert.equal(store.getCurrentNavigation().historyIndex, 4);
		assert.equal(store.getHistoryEntry(1), null);
		assert.equal(store.getHistoryEntry(4)?.page, 4);
		assert.equal(store.getHistoryEntry(4)?.historyIndex, 4);

		// P1-2: on / (historyIndex=4), macaron saved page 5 -> user switches same-page to firefly -> leaves with visible post-08
		store.update({
			selectedCategory: "随笔",
			selectedTag: "手账",
			sortBy: "words",
		});
		store.saveHistoryEntry({
			historyIndex: 4,
			pathname: "/",
			familyId: "macaron",
			page: 5,
			selectedCategory: "随笔",
			selectedTag: "手账",
			sortBy: "words",
			viewMode: "grid",
			anchorPostId: null,
			anchorOffsetPx: null,
		});
		store.patchHistoryEntryAnchor({
			historyIndex: 4,
			pathname: "/",
			familyId: "firefly",
			anchorPostId: "post-08",
			anchorOffsetPx: 180,
			preserveFilters: false,
		});
		const overwritten = store.getHistoryEntry(4);
		assert.ok(overwritten);
		assert.equal(overwritten.familyId, "firefly");
		assert.equal(overwritten.anchorPostId, "post-08");
		assert.equal(overwritten.anchorOffsetPx, 180);
		assert.equal(
			overwritten.selectedCategory,
			null,
			"non-custom-feed family must not inherit stale macaron filters (P2-2)",
		);
		assert.equal(overwritten.sortBy, "latest");

		// If user switches to firefly and leaves from top Hero (visibleAnchor=null), stale macaron zombie bucket is deleted!
		store.saveHistoryEntry({
			historyIndex: 5,
			pathname: "/",
			familyId: "macaron",
			page: 5,
			selectedCategory: null,
			selectedTag: null,
			sortBy: "latest",
			viewMode: "list",
			anchorPostId: null,
			anchorOffsetPx: null,
		});
		store.patchHistoryEntryAnchor({
			historyIndex: 5,
			pathname: "/",
			familyId: "firefly",
			anchorPostId: null,
			anchorOffsetPx: null,
			preserveFilters: false,
		});
		assert.equal(
			store.getHistoryEntry(5),
			null,
			"cross-family leave with null visible anchor must delete stale old-family zombie snapshot (P1-2)",
		);

		// P2-2: leaving a fresh slot with no existing snapshot and null visible anchor does NOT fabricate an empty entry
		store.patchHistoryEntryAnchor({
			historyIndex: 6,
			pathname: "/",
			familyId: "firefly",
			anchorPostId: null,
			anchorOffsetPx: null,
			preserveFilters: false,
		});
		assert.equal(store.getHistoryEntry(6), null);

		// R-C03-B3B-CORE-R3 P2-1: explicit push jumping across an aborted slot (prev=1 -> index=3) MUST truncate abandoned intermediate slot 2
		store.reset();
		store.saveHistoryEntry({
			historyIndex: 1,
			pathname: "/",
			familyId: "macaron",
			page: 1,
			selectedCategory: null,
			selectedTag: null,
			sortBy: "latest",
			viewMode: "list",
			anchorPostId: null,
			anchorOffsetPx: null,
		});
		store.saveHistoryEntry({
			historyIndex: 2,
			pathname: "/3/",
			familyId: "macaron",
			page: 5,
			selectedCategory: null,
			selectedTag: null,
			sortBy: "latest",
			viewMode: "list",
			anchorPostId: "post-27",
			anchorOffsetPx: 140,
		});
		store.setCurrentNavigation({
			pageInstanceId: 2,
			entryReason: "history",
			historyIndex: 1,
		});
		// Aborted visit pushed index 2, next visit pushed index 3
		store.setCurrentNavigation({
			pageInstanceId: 3,
			entryReason: "explicit",
			historyIndex: 3,
			historyAction: "push",
		});
		assert.equal(store.getHistoryEntry(1)?.page, 1);
		assert.equal(
			store.getHistoryEntry(2),
			null,
			"aborted cross-slot explicit push must truncate abandoned intermediate slot 2 (R-C03-B3B-CORE-R3 P2-1)",
		);
	});
});
