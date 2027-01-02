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
	buildChatWallpapersSubmission,
	buildWallpaperHueDeltaPayload,
	clearPendingChatUploadSlot,
	createPendingChatUploadState,
	type DevChatWallpapersBaseline,
	type DevHuePresetsBaseline,
	executeSaveChatWallpapers,
	executeSaveWallpaperHuePresets,
	fetchDevChatWallpapersBaseline,
	fetchDevHuePresetsBaseline,
	reconcileChatRefreshWithLocalEdits,
	reconcileSelectedWallpapersOnRefresh,
} from "../../src/components/controls/displaySettingsSave.ts";
import type {
	ChatPanelBgTransform,
	ChatPanelSlot,
	ChatWallpaperConfig,
	ChatWallpaperItem,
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

describe("R05-01 & R05-04 (Batch 1B-FE): DisplaySettingsIntegrated versioned saves & pending upload retention", () => {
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
			selectedWallpapers: {},
			devItemTransforms: {},
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () => ({
				blob: new Blob(["x"]),
				name: "x.png",
			}),
			blobToDataUrl: async () => "data:image/png;base64,eA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async () => {},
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

		// 409 conflict must NOT report success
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

		// Timeout / network failure must return honest network-or-timeout (never local-cache success)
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
		const clearedSlots: ChatPanelSlot[] = [];
		const savedPayloads: Array<{
			wallpapers: ChatWallpaperConfig;
			baseVersion: string;
		}> = [];

		// Attempt 1: upload returns 200, config save returns 409
		const attempt1 = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:preview-center" },
			selectedWallpapers: { center: "w1" },
			devItemTransforms: {
				"__dev__:center": { opacity: 0.4 },
			},
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () => ({
				blob: new Blob(["img"]),
				name: "new.png",
			}),
			blobToDataUrl: async () => "data:image/png;base64,aW1n",
			resolvePreviewTransform: () => makeTransform({ opacity: 0.4 }),
			clearPreviewSlot: async (slot) => {
				clearedSlots.push(slot);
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
		assert.equal(
			clearedSlots.length,
			0,
			"R05-04: preview MUST NOT be cleared when /api/chat-wallpapers/ returns 409",
		);
		assert.equal(
			attempt1.pendingState.uploadedItems.center?.id,
			"center-new-1",
			"R05-04: uploaded item MUST be retained across 409 failure",
		);

		// Attempt 2: user adjusts preview slider from 0.4 -> 0.75 after 409, then retries; server merges with remote w2Remote and returns 200
		const attempt2 = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { center: "blob:preview-center" },
			selectedWallpapers: { center: "w1" },
			devItemTransforms: {
				"__dev__:center": { opacity: 0.75, scale: 1.4 },
			},
			pendingState: attempt1.pendingState,
			getPreviewBlob: async () => ({
				blob: new Blob(["img"]),
				name: "new.png",
			}),
			blobToDataUrl: async () => "data:image/png;base64,aW1n",
			resolvePreviewTransform: () =>
				makeTransform({ opacity: 0.75, scale: 1.4 }),
			clearPreviewSlot: async (slot) => {
				clearedSlots.push(slot);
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
		assert.equal(
			uploadCalls,
			1,
			"R05-04: retry MUST reuse pending uploaded item without duplicate upload",
		);
		assert.equal(saveCalls, 2);
		assert.deepEqual(
			clearedSlots,
			["center"],
			"R05-04: preview is cleared ONLY after /api/chat-wallpapers/ returns 200",
		);
		const retryUploadedItem = savedPayloads[1]?.wallpapers.items.find(
			(it) => it.id === "center-new-1",
		);
		assert.equal(
			retryUploadedItem?.opacity,
			0.75,
			"P1-5: post-409 preview slider adjustment must be applied on retry",
		);
		assert.equal(retryUploadedItem?.scale, 1.4);
		if (attempt2.ok) {
			assert.equal(attempt2.version, "v2-chat-merged");
			assert.equal(attempt2.merged, true);
			assert.deepEqual(
				attempt2.nextSelected,
				{
					left: "w2-remote",
					center: "center-new-1",
					right: "",
					input: "",
				},
				"R-C05-B1B P0-1: ok outcome nextSelected MUST reflect authoritative server defaults across all 4 slots",
			);
			assert.equal(
				attempt2.wallpapers.items.some((it) => it.id === "w2-remote"),
				true,
				"P1-5: authoritative server merged response must preserve remote Tab A item",
			);
			assert.deepEqual(attempt2.pendingState.uploadedItems, {});
		}
	});

	it("R05-04 + P1-5: forwards retryUploadId on partial upload 409, deduplicates by item.id, clears pending slot on preview change, and flags remotely deleted IDs on refresh", async () => {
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
			selectedWallpapers: {},
			devItemTransforms: {},
			pendingState: createPendingChatUploadState(),
			getPreviewBlob: async () => ({
				blob: new Blob(["l"]),
				name: "my_bg.png",
			}),
			blobToDataUrl: async () => "data:image/png;base64,bA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async () => {},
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

		// Retry forwards exact retryUploadId
		const retryRes = await executeSaveChatWallpapers({
			baseline,
			devPreviewPanels: { left: "blob:left" },
			selectedWallpapers: {},
			devItemTransforms: {},
			pendingState: partialFail.pendingState,
			getPreviewBlob: async () => ({
				blob: new Blob(["l"]),
				name: "my_bg.png",
			}),
			blobToDataUrl: async () => "data:image/png;base64,bA==",
			resolvePreviewTransform: () => makeTransform(),
			clearPreviewSlot: async () => {},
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

		// Deduplication when refreshed baseline already contains the uploaded item.id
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
			devItemTransforms: {},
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

		// Clearing single slot preserves other slots
		const multiPending = {
			uploadedItems: {
				left: makeItem("l1", "left"),
				right: makeItem("r1", "right"),
			},
			retryUploadIds: { left: "left-1", center: "center-1" },
		};
		const clearedLeft = clearPendingChatUploadSlot(multiPending, "left");
		assert.equal(clearedLeft.uploadedItems.left, undefined);
		assert.equal(clearedLeft.retryUploadIds.left, undefined);
		assert.equal(clearedLeft.uploadedItems.right?.id, "r1");
		assert.equal(clearedLeft.retryUploadIds.center, "center-1");

		// Reconcile refresh detects remotely deleted IDs while preserving pending items
		const diff = reconcileChatRefreshWithLocalEdits({
			latestWallpapers: {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "", right: "", input: "" },
				items: [makeItem("kept", "left")],
			},
			selectedWallpapers: { center: "deleted-remote", left: "kept" },
			devItemTransforms: {
				"deleted-remote": { opacity: 0.5 },
				"__dev__:right": { opacity: 0.6 },
				kept: { scale: 1.2 },
			},
			pendingState: createPendingChatUploadState(),
		});
		assert.deepEqual(diff.deletedSelectedSlots, ["center"]);
		assert.deepEqual(diff.deletedEditedItemIds, ["deleted-remote"]);

		// Baseline fetch rejects empty version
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

	it("DisplaySettingsIntegrated.svelte compiles cleanly in Svelte 5 (client + server) and preserves P2-2 setHue(targetHue) inside savePresetsToProject", () => {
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
			"P2-2: savePresetsToProject must call setHue(targetHue) only after server 200 confirmation",
		);
		assert.equal(
			svelteSrc.includes("✅ 已保存至本地缓存"),
			false,
			"R05-01: must never report fake local-cache success when server save rejects or times out",
		);
		assert.equal(
			svelteSrc.includes('outcome.kind === "network-or-timeout"') &&
				svelteSrc.includes("chatNeedsRefresh") &&
				svelteSrc.includes("hueNeedsRefresh") &&
				svelteSrc.includes("chatPendingEpoch"),
			true,
			"R-C05-B1B P1-2: timeout/unconfirmed state must surface refresh button and guard in-flight save with epoch",
		);
	});

	it("R-C05-B1B P0-1 (real FE <-> BE bridge): merged 2nd save, 409 refresh 2nd save, and stale localStorage never silently wipe remote defaults[slot]", async () => {
		const tmpRoot = fs.mkdtempSync(
			path.join(os.tmpdir(), "lengxi-b1b-e2e-p0-"),
		);
		const repoRoot = path.join(tmpRoot, "repo");
		const contentDir = path.join(tmpRoot, "content");
		try {
			const initialChat = [
				"export const chatConfig = {",
				"\tenabled: true,",
				"\twallpapers: {",
				"\t\tdefaultOpacity: 0.2,",
				'\t\tdefaults: { left: "l1", center: "c1", right: "", input: "" },',
				"\t\titems: [",
				'\t\t\t{ id: "l1", slot: "left", name: "L1", src: "/wallpapers/chat/left/l1.webp", mode: "wallpaper", fit: "cover", opacity: 0.2, scale: 1, offsetX: 0, offsetY: 0, blurEnabled: false, blur: 8 },',
				'\t\t\t{ id: "c1", slot: "center", name: "C1", src: "/wallpapers/chat/center/c1.webp", mode: "wallpaper", fit: "cover", opacity: 0.2, scale: 1, offsetX: 0, offsetY: 0, blurEnabled: false, blur: 8 },',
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

			// Both Tab A and Tab B open on v1
			const tabAGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			const tabBGet = await fetchDevChatWallpapersBaseline(bridgeFetch);
			assert.equal(tabAGet.ok, true);
			assert.equal(tabBGet.ok, true);
			if (!tabAGet.ok || !tabBGet.ok) return;

			// Path A1: Tab A uploads right wallpaper; Tab B (stale v1) uploads input wallpaper (merged=true) -> then Tab B tweaks c1.opacity and saves AGAIN
			const tabASave = await executeSaveChatWallpapers({
				baseline: tabAGet.baseline,
				devPreviewPanels: { right: "blob:right" },
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				devItemTransforms: {},
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					blob: new Blob(["r"]),
					name: "r1.png",
				}),
				blobToDataUrl: async () => "data:image/png;base64,cg==",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async () => {},
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabASave.ok, true);
			if (!tabASave.ok) return;
			const tabARightId = tabASave.nextSelected.right;
			assert.equal(tabARightId.startsWith("right-"), true);

			const tabBSave1 = await executeSaveChatWallpapers({
				baseline: tabBGet.baseline,
				devPreviewPanels: { input: "blob:input" },
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				devItemTransforms: {},
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => ({
					blob: new Blob(["i"]),
					name: "i1.png",
				}),
				blobToDataUrl: async () => "data:image/png;base64,aQ==",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async () => {},
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabBSave1.ok, true);
			if (!tabBSave1.ok) return;
			assert.equal(tabBSave1.merged, true);
			assert.equal(
				tabBSave1.nextSelected.right,
				tabARightId,
				"P0-1 A1: merged save outcome MUST sync untouched slot right to authoritative server default",
			);

			// Tab B second save after merge: tweaks c1.opacity -> MUST keep Tab A's defaults.right!
			const tabBSave2 = await executeSaveChatWallpapers({
				baseline: {
					version: tabBSave1.version,
					wallpapers: tabBSave1.wallpapers,
				},
				devPreviewPanels: {},
				selectedWallpapers: tabBSave1.nextSelected,
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				devItemTransforms: { c1: { opacity: 0.65 } },
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => null,
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async () => {},
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabBSave2.ok, true);
			const diskAfterA1 = bridge.readChatWallpapersFromContentSource();
			assert.equal(diskAfterA1.ok, true);
			if (diskAfterA1.ok) {
				assert.equal(
					diskAfterA1.wallpapers.defaults?.right,
					tabARightId,
					"P0-1 A1: second save after merge MUST preserve remote defaults.right",
				);
				assert.equal(
					diskAfterA1.wallpapers.items.find((i) => i.id === "c1")?.opacity,
					0.65,
				);
			}

			// Path A2: 409 conflict -> user clicks Refresh -> saves again -> MUST preserve remote defaults.right!
			const staleBase = tabBGet.baseline;
			const tabBConflict = await executeSaveChatWallpapers({
				baseline: staleBase,
				devPreviewPanels: {},
				selectedWallpapers: { left: "l1", center: "c1", right: "", input: "" },
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				devItemTransforms: { c1: { opacity: 0.55 } },
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => null,
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async () => {},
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

			const tabBSaveAfterRefresh = await executeSaveChatWallpapers({
				baseline: refreshedGet.baseline,
				devPreviewPanels: {},
				selectedWallpapers: reconciledA2.selectedWallpapers,
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				devItemTransforms: { c1: { opacity: 0.55 } },
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => null,
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async () => {},
				fetchImpl: bridgeFetch,
			});
			assert.equal(tabBSaveAfterRefresh.ok, true);
			const diskAfterA2 = bridge.readChatWallpapersFromContentSource();
			assert.equal(diskAfterA2.ok, true);
			if (diskAfterA2.ok) {
				assert.equal(
					diskAfterA2.wallpapers.defaults?.right,
					tabARightId,
					"P0-1 A2: save after 409 refresh MUST preserve remote defaults.right",
				);
				assert.equal(
					diskAfterA2.wallpapers.items.find((i) => i.id === "c1")?.opacity,
					0.55,
				);
			}

			// Path A3: stale localStorage references deleted item "l1" -> initial refresh repairs dangling selection & dirtySelectedSlots prevents 400!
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
			const saveA3 = await executeSaveChatWallpapers({
				baseline: freshA3.baseline,
				devPreviewPanels: {},
				selectedWallpapers: repairedA3.selectedWallpapers,
				dirtySelectedSlots: new Set<ChatPanelSlot>(),
				devItemTransforms: { c1: { opacity: 0.7 } },
				pendingState: createPendingChatUploadState(),
				getPreviewBlob: async () => null,
				blobToDataUrl: async () => "",
				resolvePreviewTransform: () => makeTransform(),
				clearPreviewSlot: async () => {},
				fetchImpl: bridgeFetch,
			});
			assert.equal(
				saveA3.ok,
				true,
				"P0-1 A3: stale localStorage deleted item must not cause 400 dangling failure",
			);
		} finally {
			fs.rmSync(tmpRoot, { recursive: true, force: true });
		}
	});
});
