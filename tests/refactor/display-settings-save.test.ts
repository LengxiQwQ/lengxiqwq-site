import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { compile } from "svelte/compiler";
import {
	type GitRepoAdapter,
	syncContentWorkspace,
} from "../../scripts/content-materialization.ts";
import {
	type ChatWallpaperItemPayload,
	type ChatWallpapersConfigPayload,
	createDevContentBridge,
} from "../../scripts/dev-content-bridge.ts";
import {
	acknowledgeCommittedChatSlotSelections,
	acknowledgeCommittedChatTransformEdits,
	buildChatWallpapersSubmission,
	buildWallpaperHueDeltaPayload,
	clearChatItemTransformEdit,
	clearPendingChatUploadSlot,
	createChatSlotSelectionLedger,
	createChatTransformEditLedger,
	createPendingChatUploadState,
	type DevChatWallpapersBaseline,
	type DevHuePresetsBaseline,
	executeSaveChatWallpapers,
	executeSaveWallpaperHuePresets,
	fetchDevChatWallpapersBaseline,
	fetchDevHuePresetsBaseline,
	getChatSlotSelectionBlockingIssues,
	getChatTransformLedgerBlockingIssues,
	promotePreviewTransform,
	reconcileChatRefreshWithLocalEdits,
	reconcileChatSlotSelectionLedgerOnRefresh,
	reconcileChatTransformLedgerOnRefresh,
	reconcileSelectedWallpapersOnRefresh,
	recordChatItemTransformEdit,
	recordChatSlotSelectionEdit,
	snapshotChatSlotSelectionRevisions,
	snapshotChatTransformEditRevisions,
} from "../../src/components/controls/displaySettingsSave.ts";
import {
	type ChatPanelBgTransform,
	type ChatPanelSlot,
	type ChatWallpaperConfig,
	type ChatWallpaperItem,
	type ClearDevPanelWallpaperPreviewResult,
	clearDevPanelWallpaperPreviewChecked,
	getDevPanelWallpaperBlobChecked,
	getDevPreviewTransformKey,
	loadChatAppearanceSettings,
	loadDevPanelWallpaperPreviewEntries,
	type ReadDevPanelWallpaperBlobResult,
	saveChatAppearanceSettings,
	saveDevPanelWallpaperPreviewWithMeta,
	setRuntimeChatWallpaperCatalog,
} from "../../src/components/pages/chat/chatAppearance.ts";

function makeTransform(
	overrides: Partial<ChatPanelBgTransform> = {},
): ChatPanelBgTransform {
	return {
		mode: "wallpaper",
		fit: "cover",
		opacity: 0.25,
		scale: 1,
		offsetX: 0,
		offsetY: 0,
		blurEnabled: false,
		blur: 8,
		...overrides,
	};
}

function makeItem(
	id: string,
	slot: ChatPanelSlot = "center",
	overrides: Partial<ChatWallpaperItem> = {},
): ChatWallpaperItem {
	return {
		id,
		slot,
		name: `Item-${id}`,
		src: `/wallpapers/chat/${slot}/${id}.webp`,
		thumbSrc: `/wallpapers/chat/${slot}/thumbs/${id}.webp`,
		mode: "wallpaper",
		fit: "cover",
		opacity: 0.2,
		scale: 1,
		offsetX: 0,
		offsetY: 0,
		blurEnabled: false,
		blur: 8,
		...overrides,
	};
}

function normalizeKey(src: string): string {
	return src.replace(/^\/+/, "");
}

function okBlob(
	blob: Blob,
	name: string,
	previewId: string,
): ReadDevPanelWallpaperBlobResult {
	return { ok: true, blob, name, previewId };
}

function okClear(slot: ChatPanelSlot): ClearDevPanelWallpaperPreviewResult {
	return { ok: true, deletedSlots: [slot], skippedMismatchSlots: [] };
}

function createFakeIndexedDbEnv() {
	const storeData = new Map<string, unknown>();
	let failNextDelete = false;
	const makeReq = <T>(runner: () => T) => {
		const req: {
			result?: T;
			error?: Error;
			onsuccess: (() => void) | null;
			onerror: (() => void) | null;
		} = { onsuccess: null, onerror: null };
		queueMicrotask(() => {
			try {
				req.result = runner();
				req.onsuccess?.();
			} catch (err) {
				req.error = err instanceof Error ? err : new Error(String(err));
				req.onerror?.();
			}
		});
		return req;
	};
	const fakeDb = {
		objectStoreNames: { contains: () => true },
		createObjectStore: () => ({}),
		close: () => {},
		transaction: (_name: string, mode: string) => {
			const tx: {
				error?: Error;
				oncomplete: (() => void) | null;
				onerror: (() => void) | null;
				onabort: (() => void) | null;
				objectStore: () => Record<string, unknown>;
			} = {
				oncomplete: null,
				onerror: null,
				onabort: null,
				objectStore: () => ({
					get: (key: string) => makeReq(() => storeData.get(key)),
					put: (val: unknown, key: string) =>
						makeReq(() => {
							storeData.set(key, val);
							return key;
						}),
					delete: (key: string) =>
						makeReq(() => {
							if (failNextDelete) {
								failNextDelete = false;
								const err = new Error("simulated-delete-error");
								tx.error = err;
								throw err;
							}
							storeData.delete(key);
							return undefined;
						}),
					clear: () =>
						makeReq(() => {
							storeData.clear();
							return undefined;
						}),
				}),
			};
			if (mode === "readwrite") {
				setTimeout(() => {
					if (tx.error) {
						tx.onerror?.();
					} else {
						tx.oncomplete?.();
					}
				}, 5);
			}
			return tx;
		},
	};
	const indexedDB = {
		open: () => {
			const req: {
				result?: typeof fakeDb;
				onsuccess: (() => void) | null;
				onerror: (() => void) | null;
				onupgradeneeded: (() => void) | null;
			} = { onsuccess: null, onerror: null, onupgradeneeded: null };
			queueMicrotask(() => {
				req.result = fakeDb;
				req.onsuccess?.();
			});
			return req;
		},
	};
	return {
		storeData,
		indexedDB,
		setFailNextDelete: (v: boolean) => {
			failNextDelete = v;
		},
	};
}

function createIsolatedBridgeFixture(
	initialItems: ChatWallpaperItem[],
	initialDefaults: Record<ChatPanelSlot, string>,
) {
	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lengxi-r06-ab-"));
	const repoRoot = path.join(tmpRoot, "repo");
	const contentDir = path.join(tmpRoot, "content");
	const itemsCode = initialItems
		.map(
			(it) =>
				`\t\t\t{ id: ${JSON.stringify(it.id)}, slot: ${JSON.stringify(it.slot)}, name: ${JSON.stringify(it.name)}, src: ${JSON.stringify(it.src)}, mode: ${JSON.stringify(it.mode ?? "wallpaper")}, fit: ${JSON.stringify(it.fit ?? "cover")}, opacity: ${it.opacity ?? 0.2}, scale: ${it.scale ?? 1}, offsetX: ${it.offsetX ?? 0}, offsetY: ${it.offsetY ?? 0}, blurEnabled: ${Boolean(it.blurEnabled)}, blur: ${it.blur ?? 8} },`,
		)
		.join("\n");
	const initialChat = [
		"export const chatConfig = {",
		"\tenabled: true,",
		"\twallpapers: {",
		"\t\tdefaultOpacity: 0.2,",
		`\t\tdefaults: { left: ${JSON.stringify(initialDefaults.left)}, center: ${JSON.stringify(initialDefaults.center)}, right: ${JSON.stringify(initialDefaults.right)}, input: ${JSON.stringify(initialDefaults.input)} },`,
		"\t\titems: [",
		itemsCode,
		"\t\t],",
		"\t},",
		"};",
		"",
	].join("\n");
	fs.mkdirSync(path.join(repoRoot, "src/config"), { recursive: true });
	fs.mkdirSync(path.join(contentDir, "config"), { recursive: true });
	fs.writeFileSync(
		path.join(repoRoot, "src/config/chatConfig.ts"),
		initialChat,
		"utf8",
	);
	fs.writeFileSync(
		path.join(contentDir, "config/chatConfig.ts"),
		initialChat,
		"utf8",
	);

	const initialChatSha = crypto
		.createHash("sha256")
		.update(initialChat, "utf8")
		.digest("hex");
	const gitAdapter: GitRepoAdapter = {
		getHeadCommit: () => "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		getTrackedFiles: () => new Set(["src/config/chatConfig.ts"]),
		getStagedFiles: () => new Set(),
		getWorktreeModifiedFiles: () => new Set(),
		getUntrackedNonIgnoredFiles: () => new Set(),
		getHeadFileSha256: (rel) =>
			rel === "src/config/chatConfig.ts" ? initialChatSha : null,
		restoreWorktreeFromHead: (rels) => {
			for (const rel of rels) {
				if (rel === "src/config/chatConfig.ts") {
					fs.writeFileSync(
						path.join(repoRoot, "src/config/chatConfig.ts"),
						initialChat,
						"utf8",
					);
				}
			}
		},
	};
	assert.equal(
		syncContentWorkspace({
			repoRoot,
			contentDir,
			git: gitAdapter,
			silent: true,
		}).ok,
		true,
	);
	const bridge = createDevContentBridge({
		repoRoot,
		envContentDir: contentDir,
		git: gitAdapter,
		now: () => 1767225600000,
	});
	const encoder = {
		async encodeMain(
			_b: Buffer,
			_s: ChatPanelSlot,
			outPath: string,
		): Promise<void> {
			fs.writeFileSync(outPath, Buffer.from("MAIN-E2E"));
		},
		async encodeThumb(_b: Buffer, outPath: string): Promise<void> {
			fs.writeFileSync(outPath, Buffer.from("THUMB-E2E"));
		},
	};
	const bridgeFetch = (async (url: unknown, init?: RequestInit) => {
		const u = String(url);
		const method = init?.method ?? "GET";
		if (u.startsWith("/api/chat-wallpapers/upload")) {
			const body = JSON.parse(String(init?.body || "{}")) as {
				slot: string;
				name?: string;
				filename?: string;
				dataUrl: string;
				transform?: Record<string, unknown>;
				retryUploadId?: string;
			};
			const res = await bridge.uploadChatWallpaperToContentSource({
				slot: body.slot,
				name: body.name,
				filename: body.filename,
				dataUrl: body.dataUrl,
				transform: body.transform,
				retryUploadId: body.retryUploadId,
				encoder,
			});
			return new Response(
				JSON.stringify(
					res.ok
						? { success: true, item: res.item }
						: {
								error: res.error,
								reason: res.reason,
								retryUploadId: res.retryUploadId,
							},
				),
				{ status: res.status },
			);
		}
		if (method === "GET") {
			const res = bridge.readChatWallpapersFromContentSource();
			return new Response(
				JSON.stringify(
					res.ok
						? {
								success: true,
								version: res.version,
								wallpapers: res.wallpapers,
								source: res.source,
							}
						: { error: res.error, reason: res.reason },
				),
				{ status: res.status },
			);
		}
		const body = JSON.parse(String(init?.body || "{}")) as {
			wallpapers: ChatWallpapersConfigPayload;
			baseVersion?: string;
			baseWallpapers?: ChatWallpapersConfigPayload;
		};
		const res = await bridge.saveChatWallpapersConfigToContentSource(
			body.wallpapers,
			{
				baseVersion: body.baseVersion,
				baseWallpapers: body.baseWallpapers,
			},
		);
		return new Response(
			JSON.stringify(
				res.ok
					? {
							success: true,
							version: res.version,
							merged: res.merged,
							wallpapers: res.wallpapers,
						}
					: {
							error: res.error,
							reason: res.reason,
							currentVersion: res.currentVersion,
							currentWallpapers: res.currentWallpapers,
							conflicts: res.conflicts,
						},
			),
			{ status: res.status },
		);
	}) as unknown as typeof fetch;

	return {
		bridge,
		bridgeFetch,
		cleanup: () => fs.rmSync(tmpRoot, { recursive: true, force: true }),
	};
}

describe("R05-01 / R05-04 / R06 A & B: DisplaySettingsIntegrated versioned saves, field-level ledger & preview identity", () => {
	it("keeps a pending upload in conflict after 409 and repeated refresh", () => {
		const base = {
			defaultOpacity: 0.2,
			defaults: { center: "old", left: "", right: "", input: "" },
			items: [makeItem("old"), makeItem("remote")],
		};
		const latest = {
			...base,
			defaults: { ...base.defaults, center: "remote" },
		};
		const pending = createPendingChatUploadState();
		pending.uploadedItems.center = makeItem("upload");
		pending.uploadedPreviewIds.center = "preview";
		const prior = recordChatSlotSelectionEdit(
			createChatSlotSelectionLedger(),
			"center",
			base.defaults,
			"remote",
		);
		const unchanged = reconcileChatSlotSelectionLedgerOnRefresh(prior, base, {
			base,
			ids: { center: "preview" },
			pending,
		});
		assert.deepEqual(unchanged.ledger, prior);
		let ledger = createChatSlotSelectionLedger();
		for (const previous of [base, latest]) {
			ledger = reconcileChatSlotSelectionLedgerOnRefresh(ledger, latest, {
				base: previous,
				ids: { center: "preview" },
				pending,
			}).ledger;
			assert.deepEqual(
				getChatSlotSelectionBlockingIssues(ledger, latest, { center: "blob" }),
				["defaults.center:conflict"],
			);
		}
		ledger = recordChatSlotSelectionEdit(
			ledger,
			"center",
			latest.defaults,
			"remote",
		);
		assert.deepEqual(getChatSlotSelectionBlockingIssues(ledger, latest), []);
		assert.equal(ledger.entries.center, undefined);
	});

	it("moves edits made during registration to the saved item for the next save", () => {
		const item = makeItem("upload", "center", { scale: 1.2 });
		const key = getDevPreviewTransformKey("center");
		const latest = makeTransform({ scale: 1.21, opacity: 0.2 });
		const overrides = { [key]: latest };
		const ledger = promotePreviewTransform(
			createChatTransformEditLedger(),
			item,
			latest,
			overrides,
		);
		assert.equal(overrides[key], undefined);
		assert.equal(overrides.upload.scale, 1.21);
		assert.deepEqual(ledger.entries.upload.editedFields, { scale: 1.21 });
		const { nextConfig } = buildChatWallpapersSubmission({
			baseline: {
				version: "v2",
				wallpapers: {
					defaultOpacity: 0.2,
					defaults: { center: item.id, left: "", right: "", input: "" },
					items: [item],
				},
			},
			selectedWallpapers: {},
			transformEditLedger: ledger,
			uploadedItems: {},
			resolvePreviewTransform: () => makeTransform(),
		});
		assert.equal(nextConfig.items[0].scale, 1.21);
	});

	it("refuses hue and chat wallpaper saves fail-closed when baseline is missing (never fetches baseline lazily on save)", async () => {
		let fetchCalls = 0;
		const spyFetch = (async () => {
			fetchCalls += 1;
			return new Response("{}", { status: 200 });
		}) as unknown as typeof fetch;

		const hueOutcome = await executeSaveWallpaperHuePresets({
			targetSrc: "/wallpapers/sakura.webp",
			targetHue: 220,
			baseline: null,
			normalizeWallpaperKey: normalizeKey,
			fetchImpl: spyFetch,
		});
		assert.equal(hueOutcome.ok, false);
		if (!hueOutcome.ok) {
			assert.equal(hueOutcome.kind, "missing-baseline");
		}

		const chatOutcome = await executeSaveChatWallpapers({
			baseline: null,
			devPreviewPanels: { center: "blob:preview" },
			devPreviewIds: { center: "center-pid-1" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () =>
				okBlob(new Blob(["x"]), "x.png", "center-pid-1"),
			blobToDataUrl: async () => "data:image/png;base64,eA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => okClear(slot),
			fetchImpl: spyFetch,
		});
		assert.equal(chatOutcome.ok, false);
		if (!chatOutcome.ok) {
			assert.equal(chatOutcome.kind, "missing-baseline");
		}
		assert.equal(
			fetchCalls,
			0,
			"E-2: missing baseline MUST abort fail-closed without lazy GET or blind POST",
		);
	});

	it("builds hue delta with ONLY edited wallpaper keys + explicit null for missing aliases, rejects 409 honestly, and reports timeout honestly", async () => {
		const baseline: DevHuePresetsBaseline = {
			version: "v0-sha-hue",
			presets: {
				"wp1.webp": 100,
				"other-untouched.webp": 300,
			},
		};
		const built = buildWallpaperHueDeltaPayload({
			targetSrc: "/wallpapers/wp1.webp",
			targetHue: 240,
			baseline,
			normalizeWallpaperKey: normalizeKey,
		});
		assert.equal(built.ok, true);
		if (built.ok) {
			assert.equal(built.payload.baseVersion, "v0-sha-hue");
			assert.deepEqual(built.payload.presets, {
				wp1: 240,
				"wp1.webp": 240,
				"wallpapers/wp1.webp": 240,
			});
			assert.deepEqual(built.payload.basePresets, {
				wp1: null,
				"wp1.webp": 100,
				"wallpapers/wp1.webp": null,
			});
			assert.equal(
				Object.hasOwn(built.payload.presets, "other-untouched.webp"),
				false,
				"E-2: must never send untouched keys from old snapshots or localStorage",
			);
		}

		const sentBodies: Array<Record<string, unknown>> = [];
		const conflictRes = await executeSaveWallpaperHuePresets({
			targetSrc: "/wallpapers/wp1.webp",
			targetHue: 240,
			baseline,
			normalizeWallpaperKey: normalizeKey,
			fetchImpl: (async (_url: unknown, init?: RequestInit) => {
				sentBodies.push(JSON.parse(String(init?.body || "{}")));
				return new Response(
					JSON.stringify({
						error: "版本冲突",
						reason: "config-version-conflict",
						currentVersion: "v1-sha-hue",
						conflictingKeys: ["wp1.webp"],
					}),
					{ status: 409 },
				);
			}) as unknown as typeof fetch,
		});
		assert.equal(conflictRes.ok, false);
		if (!conflictRes.ok) {
			assert.equal(conflictRes.kind, "conflict");
			assert.equal(conflictRes.status, 409);
			assert.deepEqual(conflictRes.conflictingKeys, ["wp1.webp"]);
		}
		assert.equal(sentBodies[0]?.baseVersion, "v0-sha-hue");

		const timeoutRes = await executeSaveWallpaperHuePresets({
			targetSrc: "/wallpapers/wp1.webp",
			targetHue: 240,
			baseline,
			normalizeWallpaperKey: normalizeKey,
			timeoutMs: 20,
			fetchImpl: (async (_url: unknown, init?: RequestInit) => {
				return await new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => {
						const err = new Error("Aborted");
						err.name = "AbortError";
						reject(err);
					});
				});
			}) as unknown as typeof fetch,
		});
		assert.equal(timeoutRes.ok, false);
		if (!timeoutRes.ok) {
			assert.equal(timeoutRes.kind, "network-or-timeout");
		}
	});

	it("R05-04 + P1-5: retains uploaded chat item & preview on 409 save failure, applies post-409 slider tweaks on retry without duplicate upload, and refreshes catalog from authoritative merged 200 response", async () => {
		const w1 = makeItem("w1", "center", { opacity: 0.2 });
		const w2Remote = makeItem("w2-remote", "left", { opacity: 0.35 });
		const uploadedW3 = makeItem("center-new-1", "center", { opacity: 0.4 });
		const baseline: DevChatWallpapersBaseline = {
			version: "v0-chat",
			wallpapers: {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "w1", right: "", input: "" },
				items: [w1],
			},
		};

		let uploadCalls = 0;
		let saveCalls = 0;
		const clearedBindings: Array<{ slot: ChatPanelSlot; previewId: string }> =
			[];
		const savedPayloads: Array<{
			wallpapers: ChatWallpaperConfig;
			baseVersion: string;
		}> = [];

		const attempt1 = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:preview-center" },
			devPreviewIds: { center: "center-pid-a" },
			selectedWallpapers: { center: "w1" },
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async (_slot, pid) =>
				okBlob(new Blob(["img"]), "new.png", pid),
			blobToDataUrl: async () => "data:image/png;base64,aW1n",
			resolvePreviewTransform: () => makeTransform({ opacity: 0.4 }),
			clearPreviewSlot: async (slot, previewId) => {
				clearedBindings.push({ slot, previewId });
				return okClear(slot);
			},
			fetchImpl: (async (url: unknown, init?: RequestInit) => {
				const u = String(url);
				if (u.includes("/upload")) {
					uploadCalls += 1;
					return new Response(
						JSON.stringify({ success: true, item: uploadedW3 }),
						{ status: 200 },
					);
				}
				saveCalls += 1;
				savedPayloads.push(JSON.parse(String(init?.body || "{}")));
				return new Response(
					JSON.stringify({
						error: "配置版本冲突",
						reason: "config-version-conflict",
						currentVersion: "v1-chat",
					}),
					{ status: 409 },
				);
			}) as unknown as typeof fetch,
		});

		assert.equal(attempt1.ok, false);
		if (!attempt1.ok) {
			assert.equal(attempt1.kind, "conflict");
		}
		assert.equal(uploadCalls, 1);
		assert.equal(saveCalls, 1);
		assert.equal(clearedBindings.length, 0);
		assert.equal(
			attempt1.pendingState.uploadedItems.center?.id,
			"center-new-1",
		);
		assert.equal(
			attempt1.pendingState.uploadedPreviewIds.center,
			"center-pid-a",
		);

		const attempt2 = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:preview-center" },
			devPreviewIds: { center: "center-pid-a" },
			selectedWallpapers: { center: "w1" },
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: attempt1.pendingState,
			getPreviewBlob: async (_slot, pid) =>
				okBlob(new Blob(["img"]), "new.png", pid),
			blobToDataUrl: async () => "data:image/png;base64,aW1n",
			resolvePreviewTransform: () =>
				makeTransform({ opacity: 0.75, scale: 1.4 }),
			clearPreviewSlot: async (slot, previewId) => {
				clearedBindings.push({ slot, previewId });
				return okClear(slot);
			},
			fetchImpl: (async (url: unknown, init?: RequestInit) => {
				const u = String(url);
				if (u.includes("/upload")) {
					uploadCalls += 1;
					return new Response("should not re-upload", { status: 500 });
				}
				saveCalls += 1;
				const parsed = JSON.parse(String(init?.body || "{}"));
				savedPayloads.push(parsed);
				const mergedWallpapers: ChatWallpaperConfig = {
					defaultOpacity: 0.2,
					defaults: {
						left: "w2-remote",
						center: "center-new-1",
						right: "",
						input: "",
					},
					items: [w1, w2Remote, parsed.wallpapers.items[1]],
				};
				return new Response(
					JSON.stringify({
						success: true,
						version: "v2-chat-merged",
						merged: true,
						wallpapers: mergedWallpapers,
					}),
					{ status: 200 },
				);
			}) as unknown as typeof fetch,
		});

		assert.equal(attempt2.ok, true);
		assert.equal(uploadCalls, 1);
		assert.equal(saveCalls, 2);
		assert.deepEqual(clearedBindings, [
			{ slot: "center", previewId: "center-pid-a" },
		]);
		const retryUploadedItem = savedPayloads[1]?.wallpapers.items.find(
			(it) => it.id === "center-new-1",
		);
		assert.equal(retryUploadedItem?.opacity, 0.75);
		assert.equal(retryUploadedItem?.scale, 1.4);
		if (attempt2.ok) {
			assert.equal(attempt2.version, "v2-chat-merged");
			assert.equal(attempt2.merged, true);
			assert.deepEqual(attempt2.nextSelected, {
				left: "w2-remote",
				center: "center-new-1",
				right: "",
				input: "",
			});
			assert.deepEqual(attempt2.cleanedSlots, ["center"]);
			assert.deepEqual(attempt2.cleanupWarnings, []);
			assert.deepEqual(attempt2.pendingState.uploadedItems, {});
		}
	});

	it("R05-04 + P1-5: forwards retryUploadId only when previewId matches, deduplicates by item.id, clears pending slot, and flags remotely deleted IDs on refresh", async () => {
		const w1 = makeItem("w1", "center");
		const baseline: DevChatWallpapersBaseline = {
			version: "v0",
			wallpapers: {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "w1", right: "", input: "" },
				items: [w1],
			},
		};

		const uploadBodies: Array<Record<string, unknown>> = [];
		const partialFail = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { left: "blob:left" },
			devPreviewIds: { left: "left-pid-1" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async (_slot, pid) =>
				okBlob(new Blob(["l"]), "my_bg.png", pid),
			blobToDataUrl: async () => "data:image/png;base64,bA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => okClear(slot),
			fetchImpl: (async () => {
				return new Response(
					JSON.stringify({
						error: "缩略图同步遇锁",
						reason: "file-locked",
						retryUploadId: "left-my_bg-123",
					}),
					{ status: 409 },
				);
			}) as unknown as typeof fetch,
		});
		assert.equal(partialFail.ok, false);
		assert.equal(
			partialFail.pendingState.retryUploadIds.left,
			"left-my_bg-123",
		);
		assert.equal(partialFail.pendingState.retryPreviewIds.left, "left-pid-1");

		// Retry with same previewId forwards exact retryUploadId
		const retryRes = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { left: "blob:left" },
			devPreviewIds: { left: "left-pid-1" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: partialFail.pendingState,
			getPreviewBlob: async (_slot, pid) =>
				okBlob(new Blob(["l"]), "my_bg.png", pid),
			blobToDataUrl: async () => "data:image/png;base64,bA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => okClear(slot),
			fetchImpl: (async (url: unknown, init?: RequestInit) => {
				const u = String(url);
				if (u.includes("/upload")) {
					uploadBodies.push(JSON.parse(String(init?.body || "{}")));
					return new Response(
						JSON.stringify({
							success: true,
							item: makeItem("left-my_bg-123", "left"),
						}),
						{ status: 200 },
					);
				}
				return new Response(
					JSON.stringify({
						success: true,
						version: "v1",
						wallpapers: JSON.parse(String(init?.body || "{}")).wallpapers,
					}),
					{ status: 200 },
				);
			}) as unknown as typeof fetch,
		});
		assert.equal(retryRes.ok, true);
		assert.equal(uploadBodies[0]?.retryUploadId, "left-my_bg-123");

		// Deduplication when refreshed baseline already contains uploaded item.id
		const dedupSub = buildChatWallpapersSubmission({
			baseline: {
				version: "v1",
				wallpapers: {
					defaultOpacity: 0.2,
					defaults: {
						left: "left-my_bg-123",
						center: "w1",
						right: "",
						input: "",
					},
					items: [w1, makeItem("left-my_bg-123", "left", { opacity: 0.2 })],
				},
			},
			selectedWallpapers: { center: "w1" },
			transformEditLedger: createChatTransformEditLedger(),
			uploadedItems: { left: makeItem("left-my_bg-123", "left") },
			resolvePreviewTransform: () => makeTransform({ opacity: 0.65 }),
		});
		assert.equal(
			dedupSub.nextConfig.items.filter((it) => it.id === "left-my_bg-123")
				.length,
			1,
		);
		assert.equal(
			dedupSub.nextConfig.items.find((it) => it.id === "left-my_bg-123")
				?.opacity,
			0.65,
		);

		const multiPending = {
			uploadedItems: {
				left: makeItem("l1", "left"),
				right: makeItem("r1", "right"),
			},
			uploadedPreviewIds: { left: "lp1", right: "rp1" },
			retryUploadIds: { left: "left-1", center: "center-1" },
			retryPreviewIds: { left: "lp1", center: "cp1" },
		};
		const clearedLeft = clearPendingChatUploadSlot(multiPending, "left");
		assert.equal(clearedLeft.uploadedItems.left, undefined);
		assert.equal(clearedLeft.uploadedPreviewIds.left, undefined);
		assert.equal(clearedLeft.retryUploadIds.left, undefined);
		assert.equal(clearedLeft.retryPreviewIds.left, undefined);
		assert.equal(clearedLeft.uploadedItems.right?.id, "r1");
		assert.equal(clearedLeft.retryUploadIds.center, "center-1");

		let ledger = createChatTransformEditLedger();
		ledger = recordChatItemTransformEdit(
			ledger,
			"deleted-remote",
			makeItem("deleted-remote", "center"),
			{ opacity: 0.5 },
		);
		ledger = recordChatItemTransformEdit(
			ledger,
			"kept",
			makeItem("kept", "left"),
			{ scale: 1.2 },
		);
		const diff = reconcileChatRefreshWithLocalEdits({
			latestWallpapers: {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "", right: "", input: "" },
				items: [makeItem("kept", "left")],
			},
			selectedWallpapers: { center: "deleted-remote", left: "kept" },
			transformEditLedger: ledger,
			pendingState: createPendingChatUploadState(),
		});
		assert.deepEqual(diff.deletedSelectedSlots, ["center"]);
		assert.deepEqual(diff.deletedEditedItemIds, ["deleted-remote"]);
		assert.deepEqual(diff.fieldConflicts, []);

		const badHueGet = await fetchDevHuePresetsBaseline((async () => {
			return new Response(
				JSON.stringify({ success: true, presets: {}, version: "" }),
				{ status: 200 },
			);
		}) as unknown as typeof fetch);
		assert.equal(badHueGet.ok, false);

		const badChatGet = await fetchDevChatWallpapersBaseline((async () => {
			return new Response(
				JSON.stringify({
					success: true,
					wallpapers: baseline.wallpapers,
					version: "   ",
				}),
				{ status: 200 },
			);
		}) as unknown as typeof fetch);
		assert.equal(badChatGet.ok, false);
	});

	it("DisplaySettingsIntegrated.svelte compiles cleanly in Svelte 5 (client + server) and wires A & B safeguards", () => {
		const svelteSrc = fs.readFileSync(
			path.join(
				process.cwd(),
				"src/components/controls/DisplaySettingsIntegrated.svelte",
			),
			"utf8",
		);
		for (const generate of ["client", "server"] as const) {
			const out = compile(svelteSrc, {
				filename: "DisplaySettingsIntegrated.svelte",
				generate,
			});
			assert.equal(out.js.code.length > 0, true);
		}
		assert.match(
			svelteSrc,
			/async\s+function\s+savePresetsToProject\(\)[\s\S]*?if\s*\(\s*outcome\.ok\s*\)[\s\S]*?setHue\(targetHue\);/,
		);
		assert.equal(svelteSrc.includes("✅ 已保存至本地缓存"), false);
		assert.equal(
			svelteSrc.includes("recordChatItemTransformEdit") &&
				svelteSrc.includes("acknowledgeCommittedChatTransformEdits") &&
				svelteSrc.includes("reconcileChatTransformLedgerOnRefresh") &&
				svelteSrc.includes("recordChatSlotSelectionEdit") &&
				svelteSrc.includes("reconcileChatSlotSelectionLedgerOnRefresh") &&
				svelteSrc.includes("getDevPanelWallpaperBlobChecked") &&
				svelteSrc.includes("clearDevPanelWallpaperPreviewChecked") &&
				svelteSrc.includes("dispatchLocalDevPreviewDismissed") &&
				svelteSrc.includes("loadDevPanelWallpaperPreviewMeta") &&
				svelteSrc.includes("discardDeletedItemEdits") &&
				svelteSrc.includes("acceptRemoteConflictValues") &&
				svelteSrc.includes("isExistingItemEditLocked") &&
				svelteSrc.includes("devPreviewIds"),
			true,
			"R06 A & B: DisplaySettingsIntegrated must wire field+slot ledgers, post-save reconciliation, baseline edit lock, and incremental preview identity",
		);
		assert.equal(
			svelteSrc.includes("syncDevPreviewEntriesFromStorage"),
			false,
			"R06 B-1: DisplaySettingsIntegrated must NOT rescan shared IDB across all slots on runtime events",
		);
		assert.equal(
			svelteSrc.includes("clearDevPanelWallpaperPreview("),
			false,
			"R-C06-AB-R2 P2-R2-1: DisplaySettingsIntegrated must NOT invoke unchecked clearDevPanelWallpaperPreview()",
		);
		const chatWindowSrc = fs.readFileSync(
			path.join(process.cwd(), "src/components/pages/chat/ChatWindow.svelte"),
			"utf8",
		);
		const chatThemeSrc = fs.readFileSync(
			path.join(
				process.cwd(),
				"src/components/pages/chat/stores/chatTheme.svelte.ts",
			),
			"utf8",
		);
		const chatComposerSrc = fs.readFileSync(
			path.join(
				process.cwd(),
				"src/components/pages/chat/window/ChatComposer.svelte",
			),
			"utf8",
		);
		assert.match(
			chatWindowSrc,
			/try\s*\{\s*await\s+saveDevPanelWallpaperPreview\("center",\s*imageFile\);[\s\S]*?\}\s*catch/,
			"R06 B-2: ChatWindow center drop must catch saveDevPanelWallpaperPreview rejection and show notice",
		);
		assert.match(
			chatThemeSrc,
			/try\s*\{\s*await\s+saveDevPanelWallpaperPreview\(slot,\s*imageFile\);[\s\S]*?\}\s*catch/,
			"R06 B-2: ChatThemeStore side drop must catch saveDevPanelWallpaperPreview rejection and notify",
		);
		assert.match(
			chatComposerSrc,
			/try\s*\{\s*await\s+saveDevPanelWallpaperPreview\("input",\s*imageFile\);[\s\S]*?\}\s*catch/,
			"R06 B-2: ChatComposer input drop must catch saveDevPanelWallpaperPreview rejection and show notice",
		);
	});

	it("R06 A · P0 (real FE <-> BE bridge): 409 refresh retry preserves remote scale=1.5 while applying opacity=0.55; reload with unbased old localStorage preview preserves remote scale=1.7; same-field conflict & remote deletion fail-closed; in-flight slider edits survive save 200", async () => {
		const fixture = createIsolatedBridgeFixture(
			[makeItem("l1", "left"), makeItem("c1", "center")],
			{ left: "l1", center: "c1", right: "", input: "" },
		);
		try {
			const { bridge, bridgeFetch } = fixture;

			// ── Case A1: Tab A changes c1.scale 1 -> 1.5; Tab B only tweaks c1.opacity 0.2 -> 0.55 ──
			const tabAGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			const tabBGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(tabAGet.ok && tabBGet.ok, true);
			if (!tabAGet.ok || !tabBGet.ok) return;

			const c1BaseA = tabAGet.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			const ledgerA = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				c1BaseA,
				{ scale: 1.5 },
			);
			const saveA = await executeSaveChatWallpapers({
				baseline: tabAGet.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: ledgerA,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveA.ok, true);

			// Tab B simulates real component storing full transform in preview, while ledger records ONLY opacity=0.55
			const c1BaseB = tabBGet.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			let ledgerB = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				c1BaseB,
				{ opacity: 0.55 },
			);
			// First save on stale v1 MUST be rejected with 409 (same item modified on both sides)
			const saveB1 = await executeSaveChatWallpapers({
				baseline: tabBGet.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: ledgerB,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveB1.ok, false);
			if (!saveB1.ok) assert.equal(saveB1.kind, "conflict");

			// Tab B clicks Refresh -> reconciles ledger against v2 (c1.scale=1.5, c1.opacity=0.2)
			const refreshedB = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(refreshedB.ok, true);
			if (!refreshedB.ok) return;
			const reconciledB = reconcileChatTransformLedgerOnRefresh(
				ledgerB,
				refreshedB.baseline.wallpapers,
			);
			assert.deepEqual(reconciledB.fieldConflicts, []);
			assert.deepEqual(reconciledB.deletedEditedItemIds, []);
			assert.equal(reconciledB.previewTransformsByItemId.c1?.scale, 1.5);
			assert.equal(reconciledB.previewTransformsByItemId.c1?.opacity, 0.55);
			ledgerB = reconciledB.ledger;

			// Tab B retries save on v2 -> MUST keep A's scale=1.5 AND apply B's opacity=0.55
			const saveB2 = await executeSaveChatWallpapers({
				baseline: refreshedB.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: ledgerB,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveB2.ok, true);
			const diskAfterA1 = bridge.readChatWallpapersFromContentSource();
			assert.equal(diskAfterA1.ok, true);
			if (diskAfterA1.ok) {
				const c1 = diskAfterA1.wallpapers.items.find((i) => i.id === "c1");
				assert.equal(
					c1?.scale,
					1.5,
					"R06 A-1: 409 refresh retry MUST preserve remote c1.scale=1.5",
				);
				assert.equal(
					c1?.opacity,
					0.55,
					"R06 A-1: 409 refresh retry MUST apply explicit c1.opacity=0.55",
				);
			}

			// ── Case A2: Remote updates c1.scale -> 1.7; Tab B reloads stale localStorage full transform (scale=1) and edits another slot l1 ──
			const latestBeforeA2 = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(latestBeforeA2.ok, true);
			if (!latestBeforeA2.ok) return;
			const c1For17 = latestBeforeA2.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			const save17 = await executeSaveChatWallpapers({
				baseline: latestBeforeA2.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: latestBeforeA2.baseline.wallpapers.defaults ?? {},
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: recordChatItemTransformEdit(
					createChatTransformEditLedger(),
					"c1",
					c1For17,
					{ scale: 1.7 },
				),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(save17.ok, true);

			// Simulate page reload with stale localStorage full transform for c1 (scale=1)
			const prevWin = (globalThis as Record<string, unknown>).window;
			const memStore = new Map<string, string>();
			(globalThis as Record<string, unknown>).window = {
				localStorage: {
					getItem: (k: string) => memStore.get(k) ?? null,
					setItem: (k: string, v: string) => memStore.set(k, v),
					removeItem: (k: string) => memStore.delete(k),
				},
			};
			try {
				const reloadedGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
				assert.equal(reloadedGet.ok, true);
				if (!reloadedGet.ok) return;
				setRuntimeChatWallpaperCatalog(reloadedGet.baseline.wallpapers);
				saveChatAppearanceSettings({
					chatHue: 175,
					chatBgStyle: "wallpaper",
					selectedWallpapers: {
						left: "l1",
						center: "c1",
						right: "",
						input: "",
					},
					devItemTransforms: {
						c1: makeTransform({ scale: 1, opacity: 0.2 }),
					},
					chatDensity: "comfortable",
					chatFontSize: "md",
				});
				const loadedPref = loadChatAppearanceSettings();
				// Old preference without reliable baseline is preview-only; session ledger only records l1 edit
				const l1Base = reloadedGet.baseline.wallpapers.items.find(
					(i) => i.id === "l1",
				);
				const reloadedLedger = recordChatItemTransformEdit(
					createChatTransformEditLedger(),
					"l1",
					l1Base,
					{ opacity: 0.6 },
				);
				const saveOtherSlot = await executeSaveChatWallpapers({
					baseline: reloadedGet.baseline,
					devPreviewPanels: {},
					devPreviewIds: {},
					selectedWallpapers: loadedPref.selectedWallpapers,
					dirtySelectedSlots: new Set<ChatPanelSlot>(),
					transformEditLedger: reloadedLedger,
					pendingState: createPendingChatUploadState(),
					getPreviewBlob: async () => ({
						ok: false,
						reason: "missing",
						error: "none",
					}),
					blobToDataUrl: async () => "",
					resolvePreviewTransform: () => makeTransform(),
					clearPreviewSlot: async (slot) => okClear(slot),
					fetchImpl: bridgeFetch,
				});
				assert.equal(saveOtherSlot.ok, true);
				if (saveOtherSlot.ok) {
					assert.equal(saveOtherSlot.merged, false);
				}
				const diskAfterA2 = bridge.readChatWallpapersFromContentSource();
				assert.equal(diskAfterA2.ok, true);
				if (diskAfterA2.ok) {
					assert.equal(
						diskAfterA2.wallpapers.items.find((i) => i.id === "c1")?.scale,
						1.7,
						"R06 A-2: unbased localStorage devItemTransforms MUST be preview-only and never overwrite c1.scale=1.7 back to 1",
					);
					assert.equal(
						diskAfterA2.wallpapers.items.find((i) => i.id === "l1")?.opacity,
						0.6,
					);
				}
			} finally {
				setRuntimeChatWallpaperCatalog(null);
				if (prevWin === undefined) {
					delete (globalThis as Record<string, unknown>).window;
				} else {
					(globalThis as Record<string, unknown>).window = prevWin;
				}
			}

			// ── Case A3: Same-field conflict MUST keep local draft, block silent overwrite after refresh, and allow explicit resolution ──
			const baseBothA3 = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(baseBothA3.ok, true);
			if (!baseBothA3.ok) return;
			const c1A3 = baseBothA3.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			// Remote changes c1.opacity -> 0.8
			const remoteOpacitySave = await executeSaveChatWallpapers({
				baseline: baseBothA3.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: baseBothA3.baseline.wallpapers.defaults ?? {},
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: recordChatItemTransformEdit(
					createChatTransformEditLedger(),
					"c1",
					c1A3,
					{ opacity: 0.8 },
				),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(remoteOpacitySave.ok, true);

			// Local changes SAME field c1.opacity -> 0.35 on old base -> 409 -> Refresh flags same-field conflict
			let conflictLedger = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				c1A3,
				{ opacity: 0.35 },
			);
			const refreshedA3 = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(refreshedA3.ok, true);
			if (!refreshedA3.ok) return;
			const recA3 = reconcileChatTransformLedgerOnRefresh(
				conflictLedger,
				refreshedA3.baseline.wallpapers,
			);
			assert.equal(recA3.fieldConflicts.length, 1);
			assert.equal(recA3.fieldConflicts[0]?.itemId, "c1");
			assert.equal(recA3.fieldConflicts[0]?.field, "opacity");
			assert.equal(recA3.fieldConflicts[0]?.remoteValue, 0.8);
			assert.equal(recA3.fieldConflicts[0]?.localValue, 0.35);
			conflictLedger = recA3.ledger;
			// Draft is preserved
			assert.equal(conflictLedger.entries.c1?.editedFields.opacity, 0.35);

			// Blind retry after refresh MUST fail closed with unresolved-local-conflict
			const blockedRetry = await executeSaveChatWallpapers({
				baseline: refreshedA3.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: refreshedA3.baseline.wallpapers.defaults ?? {},
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: conflictLedger,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(blockedRetry.ok, false);
			if (!blockedRetry.ok) {
				assert.equal(blockedRetry.kind, "conflict");
				assert.equal(blockedRetry.reason, "unresolved-local-conflict");
			}
			// Explicit resolution: user adjusts c1.opacity -> 0.45 against latest baseline -> conflict cleared -> save succeeds
			const latestC1A3 = refreshedA3.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			conflictLedger = recordChatItemTransformEdit(
				conflictLedger,
				"c1",
				latestC1A3,
				{ opacity: 0.45 },
			);
			assert.equal(Object.keys(conflictLedger.conflicts).length, 0);
			const resolvedSave = await executeSaveChatWallpapers({
				baseline: refreshedA3.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: refreshedA3.baseline.wallpapers.defaults ?? {},
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: conflictLedger,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(resolvedSave.ok, true);

			// ── Case A4: Remote deletion of an edited item blocks silent save until explicitly cleared ──
			const beforeDel = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(beforeDel.ok, true);
			if (!beforeDel.ok) return;
			const l1DelBase = beforeDel.baseline.wallpapers.items.find(
				(i) => i.id === "l1",
			);
			let delLedger = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"l1",
				l1DelBase,
				{ scale: 1.3 },
			);
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.2,
					defaults: {
						left: "",
						center: "c1",
						right: "",
						input: "",
					},
					items: beforeDel.baseline.wallpapers.items.filter(
						(i) => i.id !== "l1",
					) as ChatWallpaperItemPayload[],
				},
				{ baseVersion: beforeDel.baseline.version },
			);
			const afterDel = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(afterDel.ok, true);
			if (!afterDel.ok) return;
			const recDel = reconcileChatTransformLedgerOnRefresh(
				delLedger,
				afterDel.baseline.wallpapers,
			);
			assert.deepEqual(recDel.deletedEditedItemIds, ["l1"]);
			const blockedDelSave = await executeSaveChatWallpapers({
				baseline: afterDel.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: { left: "", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: recDel.ledger,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(blockedDelSave.ok, false);
			delLedger = clearChatItemTransformEdit(recDel.ledger, "l1");
			assert.deepEqual(delLedger.deletedItemIds, []);

			// ── Case A5: In-flight slider adjustment after save starts MUST NOT be wiped by save 200 acknowledgement ──
			const c1Curr = afterDel.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			assert.ok(c1Curr);
			if (!c1Curr) return;
			let liveLedger = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				c1Curr,
				{ opacity: 0.5, blur: 12 },
			);
			const submittedRevs = snapshotChatTransformEditRevisions(liveLedger);
			// While network request is in flight, user moves opacity again to 0.9 AND starts tweaking scale to 2.0
			liveLedger = recordChatItemTransformEdit(liveLedger, "c1", c1Curr, {
				opacity: 0.9,
			});
			liveLedger = recordChatItemTransformEdit(liveLedger, "c1", c1Curr, {
				scale: 2.0,
			});
			const committedConfig: ChatWallpaperConfig = {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "c1", right: "", input: "" },
				items: [{ ...c1Curr, opacity: 0.5, blur: 12 }],
			};
			const acked = acknowledgeCommittedChatTransformEdits(
				liveLedger,
				submittedRevs,
				committedConfig,
			);
			// blur was committed and untouched during flight -> cleared
			assert.equal(acked.entries.c1?.editedFields.blur, undefined);
			// opacity was updated during flight -> preserved with updated base=0.5
			assert.equal(acked.entries.c1?.editedFields.opacity, 0.9);
			assert.equal(acked.entries.c1?.baseFields.opacity, 0.5);
			// scale was newly edited during flight -> preserved
			assert.equal(acked.entries.c1?.editedFields.scale, 2.0);
		} finally {
			fixture.cleanup();
		}
	});

	it("R06 B · P1: refuses missing/mismatched/unversioned previews without false success, preserves uploaded other slot across failure, keeps newer preview on CAS cleanup, and separates cleanup warnings from registration success", async () => {
		const baseline: DevChatWallpapersBaseline = {
			version: "v1-b",
			wallpapers: {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "", right: "", input: "" },
				items: [],
			},
		};

		// B1: Missing preview blob MUST NOT report ok=true or POST catalog or clear slot
		let postCalls = 0;
		let clearCalls = 0;
		const missingRes = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:center" },
			devPreviewIds: { center: "center-v1" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () => ({
				ok: false,
				reason: "missing",
				error: "预览文件已丢失",
			}),
			blobToDataUrl: async () => "",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => {
				clearCalls += 1;
				return okClear(slot);
			},
			fetchImpl: (async () => {
				postCalls += 1;
				return new Response("{}", { status: 200 });
			}) as unknown as typeof fetch,
		});
		assert.equal(missingRes.ok, false);
		if (!missingRes.ok) {
			assert.equal(missingRes.kind, "preview-missing");
			assert.equal(missingRes.reason, "missing");
		}
		assert.equal(postCalls, 0);
		assert.equal(clearCalls, 0);

		// B2: Cross-tab preview-id mismatch or legacy unversioned preview MUST be rejected without uploading or clearing
		const mismatchRes = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:center-tab-a" },
			devPreviewIds: { center: "center-tab-a" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () => ({
				ok: false,
				reason: "preview-id-mismatch",
				error: "已被其他标签页替换",
				actualPreviewId: "center-tab-b",
			}),
			blobToDataUrl: async () => "",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => {
				clearCalls += 1;
				return okClear(slot);
			},
			fetchImpl: (async () => {
				postCalls += 1;
				return new Response("{}", { status: 200 });
			}) as unknown as typeof fetch,
		});
		assert.equal(mismatchRes.ok, false);
		if (!mismatchRes.ok) {
			assert.equal(mismatchRes.kind, "preview-mismatch");
			assert.equal(mismatchRes.reason, "preview-id-mismatch");
		}
		assert.equal(postCalls, 0);
		assert.equal(clearCalls, 0);

		const unversionedRes = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:legacy" },
			devPreviewIds: { center: null },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () =>
				okBlob(new Blob(["x"]), "x.png", "should-not-read"),
			blobToDataUrl: async () => "",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => okClear(slot),
			fetchImpl: (async () =>
				new Response("{}", { status: 200 })) as unknown as typeof fetch,
		});
		assert.equal(unversionedRes.ok, false);
		if (!unversionedRes.ok) {
			assert.equal(unversionedRes.kind, "preview-mismatch");
			assert.equal(unversionedRes.reason, "legacy-unversioned");
		}

		// B3: Slot 1 (left) uploads ok, Slot 2 (center) fails read -> left upload is retained and reused when retrying with same previewId
		let leftUploads = 0;
		let centerUploads = 0;
		const partialTwoSlot = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { left: "blob:left", center: "blob:center" },
			devPreviewIds: { left: "left-pid-1", center: "center-pid-1" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async (slot, pid) => {
				if (slot === "left") return okBlob(new Blob(["L"]), "l.png", pid);
				return { ok: false, reason: "read-error", error: "center 读取失败" };
			},
			blobToDataUrl: async () => "data:image/png;base64,TA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => okClear(slot),
			fetchImpl: (async (url: unknown) => {
				if (String(url).includes("/upload")) {
					leftUploads += 1;
					return new Response(
						JSON.stringify({
							success: true,
							item: makeItem("left-up-1", "left"),
						}),
						{ status: 200 },
					);
				}
				return new Response("should not save", { status: 500 });
			}) as unknown as typeof fetch,
		});
		assert.equal(partialTwoSlot.ok, false);
		assert.equal(leftUploads, 1);
		assert.equal(
			partialTwoSlot.pendingState.uploadedItems.left?.id,
			"left-up-1",
		);
		assert.equal(
			partialTwoSlot.pendingState.uploadedPreviewIds.left,
			"left-pid-1",
		);

		// Retry after center is fixed: left is reused (0 extra upload), center uploads once; cleanup reports warning on left and skipped mismatch on center
		const retryTwoSlot = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { left: "blob:left", center: "blob:center" },
			devPreviewIds: { left: "left-pid-1", center: "center-pid-1" },
			selectedWallpapers: {},
			transformEditLedger: createChatTransformEditLedger(),
			pendingState: partialTwoSlot.pendingState,
			getPreviewBlob: async (slot, pid) =>
				okBlob(new Blob([slot]), `${slot}.png`, pid),
			blobToDataUrl: async () => "data:image/png;base64,Qw==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async (slot) => {
				if (slot === "left") {
					return {
						ok: false,
						reason: "delete-error",
						error: "IDB 清理失败",
						deletedSlots: [],
						skippedMismatchSlots: [],
					};
				}
				return {
					ok: true,
					deletedSlots: [],
					skippedMismatchSlots: ["center"],
				};
			},
			fetchImpl: (async (url: unknown, init?: RequestInit) => {
				if (String(url).includes("/upload")) {
					centerUploads += 1;
					return new Response(
						JSON.stringify({
							success: true,
							item: makeItem("center-up-1", "center"),
						}),
						{ status: 200 },
					);
				}
				const parsed = JSON.parse(String(init?.body || "{}"));
				return new Response(
					JSON.stringify({
						success: true,
						version: "v2-b",
						merged: false,
						wallpapers: parsed.wallpapers,
					}),
					{ status: 200 },
				);
			}) as unknown as typeof fetch,
		});
		assert.equal(retryTwoSlot.ok, true);
		assert.equal(
			leftUploads,
			1,
			"left upload MUST be reused without re-upload",
		);
		assert.equal(centerUploads, 1);
		if (retryTwoSlot.ok) {
			assert.equal(retryTwoSlot.cleanupWarnings.length, 1);
			assert.equal(retryTwoSlot.cleanupWarnings[0]?.slot, "left");
			assert.deepEqual(retryTwoSlot.skippedCleanupSlots, ["center"]);
			assert.deepEqual(retryTwoSlot.cleanedSlots, []);
		}

		// B4: IndexedDB preview record identity + same-tx CAS delete + legacy Blob handling
		const idbEnv = createFakeIndexedDbEnv();
		const prevGlobalIdb = (globalThis as Record<string, unknown>).indexedDB;
		const prevGlobalWin = (globalThis as Record<string, unknown>).window;
		const prevGlobalUrl = globalThis.URL;
		const dispatchedEvents: Array<{ type: string; detail: unknown }> = [];
		(globalThis as Record<string, unknown>).indexedDB = idbEnv.indexedDB;
		(globalThis as Record<string, unknown>).window = {
			localStorage: {
				getItem: () => null,
				setItem: () => {},
				removeItem: () => {},
			},
			dispatchEvent: (ev: { type: string; detail?: unknown }) => {
				dispatchedEvents.push({ type: ev.type, detail: ev.detail });
				return true;
			},
		};
		const origCreateObjUrl = URL.createObjectURL;
		const origRevokeObjUrl = URL.revokeObjectURL;
		let urlCounter = 0;
		URL.createObjectURL = () => `blob:test-${++urlCounter}`;
		URL.revokeObjectURL = () => {};
		try {
			// Legacy bare Blob is readable for preview (previewId=null) but rejected by getDevPanelWallpaperBlobChecked
			idbEnv.storeData.set("right", new Blob(["legacy"]));
			const entriesWithLegacy = await loadDevPanelWallpaperPreviewEntries();
			assert.equal(entriesWithLegacy.right?.previewId, null);
			const legacyRead = await getDevPanelWallpaperBlobChecked(
				"right",
				"any-id",
			);
			assert.equal(legacyRead.ok, false);
			if (!legacyRead.ok) assert.equal(legacyRead.reason, "legacy-unversioned");

			// Tab A saves File A, then Tab B overwrites slot with File B
			const fileA = new File(["AAA"], "a.png", { type: "image/png" });
			const fileB = new File(["BBB"], "b.png", { type: "image/png" });
			const metaA = await saveDevPanelWallpaperPreviewWithMeta("center", fileA);
			const metaB = await saveDevPanelWallpaperPreviewWithMeta("center", fileB);
			assert.notEqual(metaA.previewId, metaB.previewId);

			// Tab A's read with metaA.previewId MUST fail with preview-id-mismatch
			const readA = await getDevPanelWallpaperBlobChecked(
				"center",
				metaA.previewId,
			);
			assert.equal(readA.ok, false);
			if (!readA.ok) {
				assert.equal(readA.reason, "preview-id-mismatch");
				assert.equal(readA.actualPreviewId, metaB.previewId);
			}

			// Tab A's stale CAS delete with metaA.previewId MUST NOT delete Tab B's preview
			const staleClear = await clearDevPanelWallpaperPreviewChecked("center", {
				expectedPreviewIds: { center: metaA.previewId },
			});
			assert.equal(staleClear.ok, true);
			assert.deepEqual(staleClear.deletedSlots, []);
			assert.deepEqual(staleClear.skippedMismatchSlots, ["center"]);

			// Tab B's read and CAS delete with metaB.previewId MUST succeed
			const readB = await getDevPanelWallpaperBlobChecked(
				"center",
				metaB.previewId,
			);
			assert.equal(readB.ok, true);
			if (readB.ok) {
				assert.equal(readB.name, "b.png");
				assert.equal(readB.previewId, metaB.previewId);
			}
			const clearB = await clearDevPanelWallpaperPreviewChecked("center", {
				expectedPreviewIds: { center: metaB.previewId },
			});
			assert.equal(clearB.ok, true);
			assert.deepEqual(clearB.deletedSlots, ["center"]);
			assert.equal(idbEnv.storeData.has("center"), false);

			// Real failing delete tx triggers delete-error cleanly
			const metaErr = await saveDevPanelWallpaperPreviewWithMeta(
				"left",
				new File(["ERR"], "err.png", { type: "image/png" }),
			);
			idbEnv.setFailNextDelete(true);
			const errClear = await clearDevPanelWallpaperPreviewChecked("left", {
				expectedPreviewIds: { left: metaErr.previewId },
			});
			assert.equal(errClear.ok, false);
			if (!errClear.ok) assert.equal(errClear.reason, "delete-error");
		} finally {
			URL.createObjectURL = origCreateObjUrl;
			URL.revokeObjectURL = origRevokeObjUrl;
			void prevGlobalUrl;
			if (prevGlobalIdb === undefined) {
				delete (globalThis as Record<string, unknown>).indexedDB;
			} else {
				(globalThis as Record<string, unknown>).indexedDB = prevGlobalIdb;
			}
			if (prevGlobalWin === undefined) {
				delete (globalThis as Record<string, unknown>).window;
			} else {
				(globalThis as Record<string, unknown>).window = prevGlobalWin;
			}
		}
	});

	it("R-C05-B1B P0-1 regression (real FE <-> BE bridge): merged 2nd save, 409 refresh 2nd save, and stale localStorage never silently wipe remote defaults[slot]", async () => {
		const fixture = createIsolatedBridgeFixture(
			[makeItem("l1", "left"), makeItem("c1", "center")],
			{ left: "l1", center: "c1", right: "", input: "" },
		);
		try {
			const { bridge, bridgeFetch } = fixture;
			const tabAGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			const tabBGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(tabAGet.ok && tabBGet.ok, true);
			if (!tabAGet.ok || !tabBGet.ok) return;

			const tabASave = await executeSaveChatWallpapers({
				baseline: tabAGet.baseline,
				devPreviewPanels: { right: "blob:right" },
				devPreviewIds: { right: "right-pid-a" },
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async (_slot, pid) =>
					okBlob(new Blob(["r"]), "r1.png", pid),
				blobToDataUrl: async () => "data:image/png;base64,cg==",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabASave.ok, true);
			if (!tabASave.ok) return;
			const tabARightId = tabASave.nextSelected.right;

			const tabBSave1 = await executeSaveChatWallpapers({
				baseline: tabBGet.baseline,
				devPreviewPanels: { input: "blob:input" },
				devPreviewIds: { input: "input-pid-b" },
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async (_slot, pid) =>
					okBlob(new Blob(["i"]), "i1.png", pid),
				blobToDataUrl: async () => "data:image/png;base64,aQ==",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabBSave1.ok, true);
			if (!tabBSave1.ok) return;
			assert.equal(tabBSave1.merged, true);
			assert.equal(tabBSave1.nextSelected.right, tabARightId);

			const c1AfterMerge = tabBSave1.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			const tabBSave2 = await executeSaveChatWallpapers({
				baseline: {
					version: tabBSave1.version,
					wallpapers: tabBSave1.wallpapers,
				},
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: tabBSave1.nextSelected,
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: recordChatItemTransformEdit(
					createChatTransformEditLedger(),
					"c1",
					c1AfterMerge,
					{ opacity: 0.65 },
				),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabBSave2.ok, true);
			const diskAfter = bridge.readChatWallpapersFromContentSource();
			assert.equal(diskAfter.ok, true);
			if (diskAfter.ok) {
				assert.equal(diskAfter.wallpapers.defaults?.right, tabARightId);
				assert.equal(
					diskAfter.wallpapers.items.find((i) => i.id === "c1")?.opacity,
					0.65,
				);
			}

			// Path A2: 409 conflict -> user clicks Refresh -> saves again -> MUST preserve remote defaults.right
			const staleBase = tabBGet.baseline;
			const staleC1 = staleBase.wallpapers.items.find((i) => i.id === "c1");
			const staleLedger = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				staleC1,
				{ opacity: 0.55 },
			);
			const tabBConflict = await executeSaveChatWallpapers({
				baseline: staleBase,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: staleLedger,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabBConflict.ok, false);
			if (!tabBConflict.ok) assert.equal(tabBConflict.kind, "conflict");

			const refreshedGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(refreshedGet.ok, true);
			if (!refreshedGet.ok) return;
			const reconciledA2 = reconcileSelectedWallpapersOnRefresh({
				prevBaseline: staleBase,
				nextBaseline: refreshedGet.baseline,
				currentSelected: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				pendingState: createPendingChatUploadState(),
				userInitiated: true,
			});
			assert.equal(reconciledA2.selectedWallpapers.right, tabARightId);

			// Path A3: stale localStorage references deleted item "l1" -> initial refresh repairs dangling selection
			const latestBeforeDel = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(latestBeforeDel.ok, true);
			if (!latestBeforeDel.ok) return;
			const delL1 = await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.2,
					defaults: {
						left: "",
						center: "c1",
						right: tabARightId,
						input: latestBeforeDel.baseline.wallpapers.defaults?.input ?? "",
					},
					items: latestBeforeDel.baseline.wallpapers.items.filter(
						(it) => it.id !== "l1",
					) as ChatWallpaperItemPayload[],
				},
				{ baseVersion: latestBeforeDel.baseline.version },
			);
			assert.equal(delL1.ok, true);
			const freshA3 = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(freshA3.ok, true);
			if (!freshA3.ok) return;
			const repairedA3 = reconcileSelectedWallpapersOnRefresh({
				prevBaseline: null,
				nextBaseline: freshA3.baseline,
				currentSelected: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				pendingState: createPendingChatUploadState(),
				userInitiated: false,
			});
			assert.equal(repairedA3.selectedWallpapers.left, "");
			const c1ForA3 = freshA3.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			const saveA3 = await executeSaveChatWallpapers({
				baseline: freshA3.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: repairedA3.selectedWallpapers,
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				transformEditLedger: recordChatItemTransformEdit(
					createChatTransformEditLedger(),
					"c1",
					c1ForA3,
					{ opacity: 0.7 },
				),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveA3.ok, true);
		} finally {
			fixture.cleanup();
		}
	});

	it("R-C06-AB regressions (A-1 P0, A-2, B-3, P2-5): post-merge in-flight ledger reconciliation, slot selection conflict gating, blobToDataUrl exception retention, and in-flight revert-to-base preservation", async () => {
		const fixture = createIsolatedBridgeFixture(
			[
				makeItem("l1", "left"),
				makeItem("l2", "left"),
				makeItem("l3", "left"),
				makeItem("c1", "center"),
			],
			{ left: "l1", center: "c1", right: "", input: "" },
		);
		try {
			const { bridge, bridgeFetch } = fixture;

			// ── A-1 P0: Tab A saves l1.scale=1.8; Tab B submits c1.opacity=0.55 and edits l1.scale=1.5 in flight; merged 200 MUST detect conflict on l1.scale and block 2nd save ──
			const tabAGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			const tabBGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(tabAGet.ok && tabBGet.ok, true);
			if (!tabAGet.ok || !tabBGet.ok) return;

			const l1BaseA = tabAGet.baseline.wallpapers.items.find(
				(i) => i.id === "l1",
			);
			const saveA1 = await executeSaveChatWallpapers({
				baseline: tabAGet.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: tabAGet.baseline.wallpapers.defaults ?? {},
				slotSelectionLedger: createChatSlotSelectionLedger(),
				transformEditLedger: recordChatItemTransformEdit(
					createChatTransformEditLedger(),
					"l1",
					l1BaseA,
					{ scale: 1.8 },
				),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveA1.ok, true);

			const c1BaseB = tabBGet.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			const l1BaseB = tabBGet.baseline.wallpapers.items.find(
				(i) => i.id === "l1",
			);
			let ledgerB = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				c1BaseB,
				{ opacity: 0.55 },
			);
			const submittedRevsB = snapshotChatTransformEditRevisions(ledgerB);
			// In-flight edit on l1.scale against stale v1 baseline
			const liveLedgerDuringFlight = recordChatItemTransformEdit(
				ledgerB,
				"l1",
				l1BaseB,
				{ scale: 1.5 },
				{ keepEntryEvenIfEqualToBase: true },
			);
			const saveB1 = await executeSaveChatWallpapers({
				baseline: tabBGet.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: tabBGet.baseline.wallpapers.defaults ?? {},
				slotSelectionLedger: createChatSlotSelectionLedger(),
				transformEditLedger: ledgerB,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveB1.ok, true);
			if (!saveB1.ok) return;
			assert.equal(saveB1.merged, true);
			assert.equal(
				saveB1.wallpapers.items.find((i) => i.id === "l1")?.scale,
				1.8,
			);

			// Acknowledge committed c1, then reconcile remaining in-flight l1 against merged v3
			const ackedB = acknowledgeCommittedChatTransformEdits(
				liveLedgerDuringFlight,
				submittedRevsB,
				saveB1.wallpapers,
			);
			// Even before reconcile, fallback baseFields check in getChatTransformLedgerBlockingIssues MUST block
			assert.deepEqual(
				getChatTransformLedgerBlockingIssues(ackedB, saveB1.wallpapers),
				["item:l1:scale"],
			);
			const postMergeReconciled = reconcileChatTransformLedgerOnRefresh(
				ackedB,
				saveB1.wallpapers,
			);
			assert.equal(postMergeReconciled.fieldConflicts.length, 1);
			assert.equal(postMergeReconciled.fieldConflicts[0]?.itemId, "l1");
			assert.equal(postMergeReconciled.fieldConflicts[0]?.remoteValue, 1.8);
			assert.equal(postMergeReconciled.fieldConflicts[0]?.localValue, 1.5);
			ledgerB = postMergeReconciled.ledger;

			const blockedSecondSave = await executeSaveChatWallpapers({
				baseline: { version: saveB1.version, wallpapers: saveB1.wallpapers },
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: saveB1.nextSelected,
				slotSelectionLedger: createChatSlotSelectionLedger(),
				transformEditLedger: ledgerB,
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(blockedSecondSave.ok, false);
			if (!blockedSecondSave.ok) {
				assert.equal(blockedSecondSave.reason, "unresolved-local-conflict");
			}
			const diskCheckA1 = bridge.readChatWallpapersFromContentSource();
			assert.equal(diskCheckA1.ok, true);
			if (diskCheckA1.ok) {
				assert.equal(
					diskCheckA1.wallpapers.items.find((i) => i.id === "l1")?.scale,
					1.8,
					"A-1 P0: remote l1.scale=1.8 MUST NOT be silently overwritten to 1.5",
				);
			}

			// ── A-2 P1: Slot selection conflict on defaults.left (l2 vs l3) MUST NOT be silently erased by refresh ──
			const slotBaseA = await fetchDevChatWallpapersBaseline(bridgeFetch);
			const slotBaseB = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(slotBaseA.ok && slotBaseB.ok, true);
			if (!slotBaseA.ok || !slotBaseB.ok) return;

			const slotLedgerA = recordChatSlotSelectionEdit(
				createChatSlotSelectionLedger(),
				"left",
				slotBaseA.baseline.wallpapers.defaults,
				"l2",
			);
			const saveSlotA = await executeSaveChatWallpapers({
				baseline: slotBaseA.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: {
					...slotBaseA.baseline.wallpapers.defaults,
					left: "l2",
				},
				slotSelectionLedger: slotLedgerA,
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(saveSlotA.ok, true);

			let slotLedgerB = recordChatSlotSelectionEdit(
				createChatSlotSelectionLedger(),
				"left",
				slotBaseB.baseline.wallpapers.defaults,
				"l3",
			);
			const slotB1Conflict = await executeSaveChatWallpapers({
				baseline: slotBaseB.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: {
					...slotBaseB.baseline.wallpapers.defaults,
					left: "l3",
				},
				slotSelectionLedger: slotLedgerB,
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(slotB1Conflict.ok, false);
			const slotRefreshed = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(slotRefreshed.ok, true);
			if (!slotRefreshed.ok) return;
			// Fallback check even without reconcile blocks
			assert.deepEqual(
				getChatSlotSelectionBlockingIssues(
					slotLedgerB,
					slotRefreshed.baseline.wallpapers,
				),
				["defaults.left:conflict"],
			);
			const slotRec = reconcileChatSlotSelectionLedgerOnRefresh(
				slotLedgerB,
				slotRefreshed.baseline.wallpapers,
			);
			assert.equal(slotRec.slotConflicts.length, 1);
			assert.equal(slotRec.slotConflicts[0]?.remoteItemId, "l2");
			assert.equal(slotRec.slotConflicts[0]?.localItemId, "l3");
			slotLedgerB = slotRec.ledger;

			const slotB2Blocked = await executeSaveChatWallpapers({
				baseline: slotRefreshed.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: {
					...slotRefreshed.baseline.wallpapers.defaults,
					left: "l3",
				},
				slotSelectionLedger: slotLedgerB,
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(slotB2Blocked.ok, false);
			if (!slotB2Blocked.ok) {
				assert.equal(slotB2Blocked.reason, "unresolved-local-conflict");
			}
			// Explicit user re-selection of l3 against latest baseline resolves conflict and commits
			slotLedgerB = recordChatSlotSelectionEdit(
				slotLedgerB,
				"left",
				slotRefreshed.baseline.wallpapers.defaults,
				"l3",
			);
			const slotB3Resolved = await executeSaveChatWallpapers({
				baseline: slotRefreshed.baseline,
				devPreviewPanels: {},
				devPreviewIds: {},
				selectedWallpapers: {
					...slotRefreshed.baseline.wallpapers.defaults,
					left: "l3",
				},
				slotSelectionLedger: slotLedgerB,
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					ok: false,
					reason: "missing",
					error: "none",
				}),
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: bridgeFetch,
			});
			assert.equal(slotB3Resolved.ok, true);
			const ackedSlot = acknowledgeCommittedChatSlotSelections(
				slotLedgerB,
				snapshotChatSlotSelectionRevisions(slotLedgerB),
				slotB3Resolved.ok
					? slotB3Resolved.wallpapers
					: slotRefreshed.baseline.wallpapers,
			);
			assert.equal(ackedSlot.entries.left, undefined);

			// ── B-3 P1: blobToDataUrl throwing on slot 2 MUST return read-error and retain slot 1 uploaded item ──
			const latestForB3 = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(latestForB3.ok, true);
			if (!latestForB3.ok) return;
			let b3LeftUploadCount = 0;
			const b3Res = await executeSaveChatWallpapers({
				baseline: latestForB3.baseline,
				devPreviewPanels: { left: "blob:l", center: "blob:c" },
				devPreviewIds: { left: "l-pid-b3", center: "c-pid-b3" },
				selectedWallpapers: latestForB3.baseline.wallpapers.defaults ?? {},
				slotSelectionLedger: createChatSlotSelectionLedger(),
				transformEditLedger: createChatTransformEditLedger(),
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async (slot, pid) =>
					okBlob(new Blob([slot]), `${slot}.png`, pid),
				blobToDataUrl: async (blob) => {
					const text = await blob.text();
					if (text === "center") {
						throw new Error("File could not be read");
					}
					return "data:image/png;base64,bA==";
				},
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async (slot) => okClear(slot),
				fetchImpl: (async (url: unknown) => {
					if (String(url).includes("/upload")) {
						b3LeftUploadCount += 1;
						return new Response(
							JSON.stringify({
								success: true,
								item: makeItem("left-b3-kept", "left"),
							}),
							{ status: 200 },
						);
					}
					return new Response("should not save", { status: 500 });
				}) as unknown as typeof fetch,
			});
			assert.equal(b3Res.ok, false);
			if (!b3Res.ok) {
				assert.equal(b3Res.kind, "preview-missing");
				assert.equal(b3Res.reason, "read-error");
				assert.equal(
					b3Res.pendingState.uploadedItems.left?.id,
					"left-b3-kept",
					"B-3: slot 1 upload MUST be retained when slot 2 blobToDataUrl throws",
				);
			}
			assert.equal(b3LeftUploadCount, 1);

			// ── P2-5: In-flight slider revert back to original base value survives save 200 ──
			const c1P25 = latestForB3.baseline.wallpapers.items.find(
				(i) => i.id === "c1",
			);
			assert.ok(c1P25);
			if (!c1P25) return;
			const origOpacity = c1P25.opacity ?? 0.2;
			const sentLedger = recordChatItemTransformEdit(
				createChatTransformEditLedger(),
				"c1",
				c1P25,
				{ opacity: 0.9 },
			);
			const sentRevs = snapshotChatTransformEditRevisions(sentLedger);
			const revertedInFlight = recordChatItemTransformEdit(
				sentLedger,
				"c1",
				c1P25,
				{ opacity: origOpacity },
				{ keepEntryEvenIfEqualToBase: true },
			);
			const ackedP25 = acknowledgeCommittedChatTransformEdits(
				revertedInFlight,
				sentRevs,
				{
					defaultOpacity: 0.2,
					defaults: { left: "l3", center: "c1", right: "", input: "" },
					items: [{ ...c1P25, opacity: 0.9 }],
				},
			);
			assert.equal(ackedP25.entries.c1?.editedFields.opacity, origOpacity);
			assert.equal(ackedP25.entries.c1?.baseFields.opacity, 0.9);
		} finally {
			fixture.cleanup();
		}
	});
});
