import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	captureVisibleHomePostAnchorId,
	createHomeFeedStateStore,
	findPageIndexForPostId,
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
