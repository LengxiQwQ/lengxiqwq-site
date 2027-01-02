import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
	acquireOperationLock,
	applySinglePathWatcherEvent,
	type ContentMaterializationManifest,
	computeGitHeadCacheKeyForRepo,
	createGitRepoAdapter,
	DEFAULT_MANIFEST_REL_PATH,
	formatOperationLockDiagnosticLines,
	type GitRepoAdapter,
	hasSymlinkSegment,
	inspectContentWorkspace,
	installExclusive,
	isIgnoredSystemFile,
	type OperationLockGrant,
	readMaterializationManifest,
	recordSkippedNoSourceLifecycle,
	recoverStaleOperationLock,
	recoverStaleReclaimGate,
	recoverStaleReclaimLock,
	resetContentWorkspace,
	resolveBoundDevContentSource,
	resolveConfiguredContentSource,
	returnCapturedPreimage,
	SYNC_TEMP_PREFIX,
	sha256File,
	stageCopyWithSha256,
	syncContentWorkspace,
	validateBaselineHead,
	withOperationLock,
	writeManifestAtomic,
} from "../../scripts/content-materialization";
import {
	type ChatWallpaperItemPayload,
	createDevContentBridge,
	formatWallpapersTsBlock,
	resolveTsxCliPath,
} from "../../scripts/dev-content-bridge";

function writeText(filePath: string, content: string): void {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, content, "utf8");
}

function sha256Text(content: string): string {
	return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

interface FakeGitController {
	adapter: GitRepoAdapter;
	staged: Set<string>;
	setHeadCommit(head: string | null): void;
	getRestoreCalls(): string[][];
}

function createFakeGitFixture(
	repoRoot: string,
	headSnapshots: Record<string, string>,
	initialHead = "head-commit-aaa111",
): FakeGitController {
	for (const [rel, body] of Object.entries(headSnapshots)) {
		writeText(path.join(repoRoot, rel), body);
	}
	let currentHead: string | null = initialHead;
	const staged = new Set<string>();
	const restoreCalls: string[][] = [];

	const adapter: GitRepoAdapter = {
		getTrackedFiles() {
			return new Set(Object.keys(headSnapshots));
		},
		getHeadCommit() {
			return currentHead;
		},
		getStagedFiles() {
			return new Set(staged);
		},
		getWorktreeModifiedFiles() {
			const modified = new Set<string>();
			for (const [rel, body] of Object.entries(headSnapshots)) {
				const full = path.join(repoRoot, rel);
				if (!fs.existsSync(full) || fs.readFileSync(full, "utf8") !== body) {
					modified.add(rel);
				}
			}
			return modified;
		},
		getHeadFileSha256(relPath) {
			if (relPath in headSnapshots) {
				return sha256Text(headSnapshots[relPath]);
			}
			return null;
		},
		restoreWorktreeFromHead(relPaths) {
			restoreCalls.push([...relPaths]);
			for (const rel of relPaths) {
				if (rel in headSnapshots) {
					writeText(path.join(repoRoot, rel), headSnapshots[rel]);
				}
			}
		},
	};

	return {
		adapter,
		staged,
		setHeadCommit(head) {
			currentHead = head;
		},
		getRestoreCalls() {
			return restoreCalls;
		},
	};
}

function createDualSandbox() {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "lengxi-sync-boundary-"));
	const repoRoot = path.join(root, "main-repo");
	const contentDir = path.join(root, "content-repo");
	fs.mkdirSync(repoRoot, { recursive: true });
	fs.mkdirSync(contentDir, { recursive: true });
	return {
		root,
		repoRoot,
		contentDir,
		cleanup() {
			fs.rmSync(root, { recursive: true, force: true });
		},
	};
}

test("P0-11: manifest lives outside .astro, survives 3x sync, detects equal-size edits, and never writes back to content repo", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
			"src/content/posts/demo.md": "# Demo preset\n",
			"public/wallpapers/default.webp": "PRESET-WP",
		});

		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 250;\n",
		);
		writeText(
			path.join(box.contentDir, "config/privateExtra.ts"),
			"export const secret = 'private';\n",
		);
		writeText(
			path.join(box.contentDir, "content/posts/my-post.md"),
			"# My real post\n",
		);
		writeText(
			path.join(box.contentDir, "public/wallpapers/custom.webp"),
			"REAL-WP",
		);

		// Simulate a user-created untracked template config in main repo
		writeText(
			path.join(box.repoRoot, "src/config/userNewTemplate.ts"),
			"export const keepMe = true;\n",
		);

		// Run 1: initial sync
		const r1 = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(r1.ok, true);
		assert.equal(r1.manifestPath.includes(".astro"), false);
		assert.equal(
			r1.manifestPath.endsWith(
				DEFAULT_MANIFEST_REL_PATH.replace(/\//g, path.sep),
			),
			true,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/demo.md")),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/my-post.md")),
			true,
		);

		// Simulate safeCleanAstroCaches wiping .astro/ between runs
		fs.mkdirSync(path.join(box.repoRoot, ".astro"), { recursive: true });
		fs.rmSync(path.join(box.repoRoot, ".astro"), {
			recursive: true,
			force: true,
		});
		assert.equal(fs.existsSync(r1.manifestPath), true);

		// Equal-size near-time edit in content repo (250 -> 360, exact same byte length!)
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 360;\n",
		);
		const r2 = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(r2.ok, true);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 360;\n",
		);

		// Run 3: completely unchanged (mimics CI 3x sync: content:sync -> precheck -> prebuild)
		const r3 = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(r3.ok, true);
		assert.equal(r3.copiedCount, 0);
		assert.equal(r3.skippedIdenticalCount, 4);
		const m3 = readMaterializationManifest(r3.manifestPath);
		assert.ok(m3);
		assert.equal(m3.version, 2);
		assert.equal(m3.status, "committed");
		assert.equal(m3.baselineHead, "head-commit-aaa111");
		assert.equal(
			m3.entries["src/config/siteConfig.ts"].origin,
			"overwritten-tracked",
		);
		assert.equal(m3.entries["src/config/privateExtra.ts"].origin, "created");
		assert.equal(
			m3.entries["src/content/posts/demo.md"].origin,
			"deleted-preset",
		);
		assert.equal(m3.entries["src/content/posts/my-post.md"].origin, "created");

		// Simulate build temp artifacts (_thumbs & vndb-covers) created in main repo public/
		writeText(
			path.join(box.repoRoot, "public/_thumbs/home-1.webp"),
			"THUMB-BYTES",
		);
		writeText(
			path.join(box.repoRoot, "public/vndb-covers/v1.webp"),
			"VNDB-BYTES",
		);

		// Reset: must NOT copy anything into contentDir, must preserve userNewTemplate.ts, must clean privateExtra.ts
		const resetRes = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetRes.ok, true);
		assert.equal(
			fs.existsSync(path.join(box.contentDir, "public/_thumbs/home-1.webp")),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(box.contentDir, "public/vndb-covers/v1.webp")),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/privateExtra.ts")),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/userNewTemplate.ts")),
			true,
		);
		assert.equal(
			fs
				.readFileSync(
					path.join(box.repoRoot, "src/config/siteConfig.ts"),
					"utf8",
				)
				.replace(/\r\n/g, "\n"),
			"export const hue = 100;\n",
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/demo.md"),
				"utf8",
			),
			"# Demo preset\n",
		);
		assert.equal(fs.existsSync(r3.manifestPath), false);
	} finally {
		box.cleanup();
	}
});

test("D1: crash-safe in-progress journal handles mid-sync EBUSY & SIGKILL, and cleanly reconciles disappeared src/config vs cleanable presets", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
			"src/content/posts/demo.md": "# Demo preset\n",
		});

		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 250;\n",
		);
		writeText(
			path.join(box.contentDir, "config/extra.ts"),
			"export const extra = 1;\n",
		);
		writeText(
			path.join(box.contentDir, "content/posts/demo.md"),
			"# Overridden demo\n",
		);

		// 1. Mid-sync EBUSY on second copy after first file copied: MUST persist in-progress manifest, report completed/untouched, and allow clean reset OR resume!
		let copyCalls = 0;
		const midFail = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			copyFileImpl(src, dest, relPath) {
				copyCalls += 1;
				if (copyCalls === 2) {
					const err = Object.assign(new Error(`EBUSY on ${relPath}`), {
						code: "EBUSY",
					});
					throw err;
				}
				fs.copyFileSync(src, dest);
			},
		});
		assert.equal(midFail.ok, false);
		assert.equal(midFail.reason, "io-error");
		assert.equal(midFail.completedPaths.length, 1);
		assert.equal(midFail.untouchedPaths.length, 2);
		assert.equal(midFail.conflicts[0]?.reason, "file-locked");

		const inProgManifest = readMaterializationManifest(midFail.manifestPath);
		assert.ok(inProgManifest);
		assert.equal(inProgManifest.status, "in-progress");
		assert.ok((inProgManifest.pendingOps?.length ?? 0) >= 2);

		// Reset from interrupted in-progress manifest MUST succeed cleanly (NOT missing-manifest!)
		const resetAfterCrash = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetAfterCrash.ok, true);
		assert.equal(
			fs
				.readFileSync(
					path.join(box.repoRoot, "src/config/siteConfig.ts"),
					"utf8",
				)
				.replace(/\r\n/g, "\n"),
			"export const hue = 100;\n",
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/extra.ts")),
			false,
		);

		// 2. Simulate SIGKILL: pre-op in-progress manifest exists on disk with File A already written, entries still empty!
		const syncOk1 = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncOk1.ok, true);
		const committedM = readMaterializationManifest(syncOk1.manifestPath);
		assert.ok(committedM);

		// Now remove BOTH src/config/siteConfig.ts (non-cleanable) AND src/config/extra.ts (created) AND content/posts/demo.md (cleanable overwritten-tracked) from content repo!
		fs.unlinkSync(path.join(box.contentDir, "config/siteConfig.ts"));
		fs.unlinkSync(path.join(box.contentDir, "config/extra.ts"));
		fs.unlinkSync(path.join(box.contentDir, "content/posts/demo.md"));

		const syncAfterDelete = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncAfterDelete.ok, true);
		// Non-cleanable src/config/siteConfig.ts MUST be restored to HEAD and removed from manifest!
		assert.equal(
			fs
				.readFileSync(
					path.join(box.repoRoot, "src/config/siteConfig.ts"),
					"utf8",
				)
				.replace(/\r\n/g, "\n"),
			"export const hue = 100;\n",
		);
		// Created src/config/extra.ts MUST be removed from disk and manifest!
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/extra.ts")),
			false,
		);
		// Cleanable content/posts/demo.md MUST be deleted on disk and marked deleted-preset (NOT restored as blog sample post)!
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/demo.md")),
			false,
		);
		const mAfterDelete = readMaterializationManifest(
			syncAfterDelete.manifestPath,
		);
		assert.ok(mAfterDelete);
		assert.equal("src/config/siteConfig.ts" in mAfterDelete.entries, false);
		assert.equal("src/config/extra.ts" in mAfterDelete.entries, false);
		assert.equal(
			mAfterDelete.entries["src/content/posts/demo.md"]?.origin,
			"deleted-preset",
		);

		// 3. SIGKILL recovery simulation: force an in-progress manifest where extra.ts was created on disk before SIGKILL (not yet in entries)
		writeText(
			path.join(box.repoRoot, "src/config/sigkill-created.ts"),
			"export const killed = true;\n",
		);
		writeText(
			syncAfterDelete.manifestPath,
			JSON.stringify(
				{
					version: 2,
					status: "in-progress",
					updatedAt: new Date().toISOString(),
					baselineHead: "head-commit-aaa111",
					contentDir: box.contentDir,
					mappingTargets: ["src/content", "src/config", "public"],
					entries: mAfterDelete.entries,
					pendingOps: [
						{
							relPath: "src/config/sigkill-created.ts",
							op: "copy",
							origin: "created",
							priorSha256: null,
							targetSha256: sha256Text("export const killed = true;\n"),
						},
					],
					createdDirs: [],
				},
				null,
				2,
			),
		);
		const resetSigkill = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetSigkill.ok, true);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/sigkill-created.ts")),
			false,
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/demo.md"),
				"utf8",
			),
			"# Demo preset\n",
		);
	} finally {
		box.cleanup();
	}
});

test("D1: real temporary Git repo proves worktree-only restore never clobbers staged index, detects HEAD drift & source switch, and supports skipped-no-source + --inspect + single-path watcher", () => {
	const box = createDualSandbox();
	try {
		// Initialize a REAL isolated git repo in os.tmpdir() (never touches workspace!)
		const gitExec = (args: string[]) =>
			execFileSync("git", args, { cwd: box.repoRoot, encoding: "utf8" });
		gitExec(["init"]);
		gitExec(["config", "user.email", "test@example.com"]);
		gitExec(["config", "user.name", "Test User"]);

		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 100;\n",
		);
		writeText(
			path.join(box.repoRoot, "src/content/posts/nested/demo.md"),
			"# Nested Demo\n",
		);
		writeText(path.join(box.repoRoot, "README.md"), "# Temp Repo\n");
		gitExec(["add", "."]);
		gitExec(["commit", "-m", "init"]);
		// Ensure worktree bytes match a fresh Git checkout through smudge/checkout filters (e.g., CRLF under core.autocrlf=true on Windows)
		fs.rmSync(path.join(box.repoRoot, "src"), { recursive: true, force: true });
		gitExec(["checkout", "--", "."]);

		const realGit = createGitRepoAdapter(box.repoRoot);

		// 1. Empty-source lifecycle: recordSkippedNoSourceLifecycle -> reset succeeds cleanly, whereas real missing manifest fails closed!
		const missingBeforeSkip = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(missingBeforeSkip.ok, false);
		assert.equal(missingBeforeSkip.reason, "missing-manifest");

		const skipRes = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: realGit,
		});
		assert.equal(skipRes.ok, true);
		const resetSkipped = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(resetSkipped.ok, true);
		assert.equal(resetSkipped.skippedNoSource, true);

		// Transition skipped-no-source -> real content sync works cleanly
		recordSkippedNoSourceLifecycle({ repoRoot: box.repoRoot, git: realGit });
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 333;\n",
		);
		writeText(
			path.join(box.contentDir, "content/posts/real.md"),
			"# Real Post\n",
		);
		const rSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: realGit,
			silent: true,
		});
		assert.equal(rSync.ok, true);
		assert.equal(
			fs.existsSync(
				path.join(box.repoRoot, "src/content/posts/nested/demo.md"),
			),
			false,
		);

		// While active manifest exists, recordSkippedNoSourceLifecycle MUST fail-closed!
		const blockedSkip = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: realGit,
		});
		assert.equal(blockedSkip.ok, false);
		assert.equal(blockedSkip.reason, "active-manifest-exists");

		// 2. Single-path watcher: rejects traversal, syncs new config, and restores tracked config on unlink without unlinking it!
		const traversalRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(box.contentDir, "../outside.txt"),
			git: realGit,
			silent: true,
		});
		assert.equal(traversalRes.ok, false);
		assert.equal(traversalRes.action, "rejected");

		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 444;\n",
		);
		const watchChange = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: realGit,
			silent: true,
		});
		assert.equal(watchChange.ok, true);
		assert.equal(watchChange.action, "copied");
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 444;\n",
		);

		// Unlink tracked src/config/siteConfig.ts via watcher -> restores HEAD worktree cleanly & removes from manifest
		fs.unlinkSync(path.join(box.contentDir, "config/siteConfig.ts"));
		const watchUnlink = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: realGit,
			silent: true,
		});
		assert.equal(watchUnlink.ok, true);
		assert.equal(watchUnlink.action, "restored-tracked");
		assert.equal(
			fs
				.readFileSync(
					path.join(box.repoRoot, "src/config/siteConfig.ts"),
					"utf8",
				)
				.replace(/\r\n/g, "\n"),
			"export const hue = 100;\n",
		);
		assert.equal(
			gitExec([
				"diff",
				"--name-only",
				"HEAD",
				"--",
				"src/config/siteConfig.ts",
			]).trim(),
			"",
			"git cat-file --filters restore must produce zero line-ending diff against HEAD",
		);

		// Re-add config (distinct byte length to avoid same-second racy-git index stat cache) and sync, then stage it in Git index
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 55555;\n",
		);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: realGit,
				silent: true,
			}).ok,
			true,
		);
		gitExec(["add", "src/config/siteConfig.ts"]);

		const inspectRes = inspectContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: realGit,
		});
		assert.equal(inspectRes.hasManifest, true);
		assert.equal(
			inspectRes.stagedConflicts.includes("src/config/siteConfig.ts"),
			true,
		);

		const stagedReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(stagedReset.ok, false);
		assert.equal(
			stagedReset.conflicts.some(
				(c) =>
					c.relPath === "src/config/siteConfig.ts" &&
					c.reason === "staged-index-changed",
			),
			true,
		);
		// Verify staged index was NOT clobbered!
		const stagedStillPresent = gitExec([
			"diff",
			"--cached",
			"--name-only",
			"HEAD",
		]);
		assert.equal(stagedStillPresent.includes("src/config/siteConfig.ts"), true);

		// Unstage, then verify HEAD commit movement blocks reset!
		gitExec(["reset", "HEAD", "--", "src/config/siteConfig.ts"]);
		writeText(path.join(box.repoRoot, "README.md"), "# Updated Repo\n");
		gitExec(["add", "README.md"]);
		gitExec(["commit", "-m", "move head"]);
		const headMovedReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(headMovedReset.ok, false);
		assert.equal(headMovedReset.reason, "baseline-head-moved");

		// Reset HEAD back to original baseline -> full reset restores nested deleted preset cleanly using cat-file --filters!
		gitExec(["reset", "--hard", "HEAD~1"]);
		// Re-sync cleanly on baseline then reset
		const reSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: realGit,
			silent: true,
		});
		// Wait: after reset --hard, disk files reverted to HEAD so prior manifest conflicts with disk (expected fail-closed); clear manifest and run clean sync -> reset round-trip
		assert.equal(reSync.ok, false);
		fs.unlinkSync(reSync.manifestPath);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: realGit,
				silent: true,
			}).ok,
			true,
		);
		const cleanReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(cleanReset.ok, true);
		assert.equal(
			fs
				.readFileSync(
					path.join(box.repoRoot, "src/content/posts/nested/demo.md"),
					"utf8",
				)
				.replace(/\r\n/g, "\n"),
			"# Nested Demo\n",
		);
		assert.equal(
			gitExec(["diff", "--name-only", "HEAD"]).trim(),
			"",
			"full reset must restore clean worktree with zero false CRLF diff",
		);
	} finally {
		box.cleanup();
	}
});

test("P0-11: fail-closed on missing manifest, modified shadows, unknown untracked files, deleted-preset collision, content source switch, and corrupt manifest", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
			"src/content/posts/demo.md": "# Demo preset\n",
		});

		// 1. Unknown untracked file collision + read-only inspect reports without auto-claiming
		writeText(
			path.join(box.repoRoot, "src/config/localUntracked.ts"),
			"export const x = 1;\n",
		);
		writeText(
			path.join(box.contentDir, "config/localUntracked.ts"),
			"export const x = 1;\n",
		);
		const inspectBefore = inspectContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
		});
		assert.equal(inspectBefore.hasManifest, false);
		assert.equal(inspectBefore.untrackedShadowFiles.length, 1);
		assert.equal(
			inspectBefore.untrackedShadowFiles[0]?.matchesContentSourceSha256,
			true,
		);

		// Even with identical content, sync MUST fail-closed (never auto-claim unknown untracked file!)
		const conflictSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(conflictSync.ok, false);
		assert.equal(conflictSync.conflicts[0]?.reason, "unknown-untracked-file");

		// 2. Clean sync, then switching contentDir without reset MUST fail-closed content-source-changed
		fs.unlinkSync(path.join(box.repoRoot, "src/config/localUntracked.ts"));
		const okSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(okSync.ok, true);

		const altContentDir = path.join(box.root, "content-repo-2");
		fs.mkdirSync(altContentDir, { recursive: true });
		const switchedSource = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: altContentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(switchedSource.ok, false);
		assert.equal(switchedSource.conflicts[0]?.reason, "content-source-changed");

		// 3. User modifies shadow -> reset preserves user edit and retains unresolved entry
		writeText(
			path.join(box.repoRoot, "src/config/localUntracked.ts"),
			"export const x = 999;\n",
		);
		const beforeHash = sha256File(
			path.join(box.repoRoot, "src/config/localUntracked.ts"),
		);
		const conflictReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(conflictReset.ok, false);
		assert.equal(conflictReset.reason, "conflicts");
		assert.equal(
			sha256File(path.join(box.repoRoot, "src/config/localUntracked.ts")),
			beforeHash,
		);

		// 4. Corrupt manifest (array entries) throws fail-closed
		writeText(
			okSync.manifestPath,
			JSON.stringify({
				version: 2,
				status: "committed",
				entries: [],
				createdDirs: [],
			}),
		);
		assert.throws(() => readMaterializationManifest(okSync.manifestPath));
	} finally {
		box.cleanup();
	}
});

test("D1 (R-C02-B1 regression): incremental EBUSY on existing created file resumes & resets cleanly; repeated reset on in-progress-mismatch never deletes manifest; watcher & baselineHead null stay fail-closed", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});

		// D1-1: Run 1 creates two content files (a.md, b.md)
		writeText(path.join(box.contentDir, "content/posts/a.md"), "A1\n");
		writeText(path.join(box.contentDir, "content/posts/b.md"), "B1\n");
		const r1 = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(r1.ok, true);

		// Run 2 updates both a.md and b.md; b.md hits EBUSY after a.md is copied (disk b.md still equals priorSha256 B1!)
		writeText(path.join(box.contentDir, "content/posts/a.md"), "A2\n");
		writeText(path.join(box.contentDir, "content/posts/b.md"), "B2\n");
		let run2Copies = 0;
		const r2Fail = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			copyFileImpl(src, dest, relPath) {
				run2Copies += 1;
				if (relPath === "src/content/posts/b.md") {
					throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
				}
				fs.copyFileSync(src, dest);
			},
		});
		assert.equal(run2Copies, 2);
		assert.equal(r2Fail.ok, false);
		assert.equal(r2Fail.reason, "io-error");

		// Resume sync MUST succeed (NOT deadlock with in-progress-mismatch on untouched created b.md!)
		const r2Resume = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(r2Resume.ok, true);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/b.md"),
				"utf8",
			),
			"B2\n",
		);

		// Same D1-1 scenario followed by reset MUST also succeed cleanly
		writeText(path.join(box.contentDir, "content/posts/a.md"), "A3\n");
		writeText(path.join(box.contentDir, "content/posts/b.md"), "B3\n");
		const r3Fail = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			copyFileImpl(src, dest, relPath) {
				if (relPath === "src/content/posts/b.md") {
					throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
				}
				fs.copyFileSync(src, dest);
			},
		});
		assert.equal(r3Fail.ok, false);
		const r3Reset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(r3Reset.ok, true);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/a.md")),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/b.md")),
			false,
		);

		// D1-2: First-run in-progress partial corrupt file -> calling reset TWICE MUST keep status="in-progress" & pendingOps, NEVER delete manifest or return skippedNoSource!
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		writeText(
			path.join(box.repoRoot, "src/config/newPrivate.ts"),
			"HALF_CORRUPT_BYTES",
		);
		writeText(
			manifestPath,
			JSON.stringify(
				{
					version: 2,
					status: "in-progress",
					updatedAt: new Date().toISOString(),
					baselineHead: "head-commit-aaa111",
					contentDir: box.contentDir,
					mappingTargets: ["src/content", "src/config", "public"],
					entries: {},
					pendingOps: [
						{
							relPath: "src/config/newPrivate.ts",
							op: "copy",
							origin: "created",
							priorSha256: null,
							targetSha256: sha256Text("FULL_PRIVATE_CONTENT"),
						},
					],
					createdDirs: [],
				},
				null,
				2,
			),
		);

		const resetCorrupt1 = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetCorrupt1.ok, false);
		assert.equal(resetCorrupt1.reason, "conflicts");
		assert.equal(
			resetCorrupt1.untouchedPaths.includes("src/config/newPrivate.ts"),
			true,
		);
		const afterReset1 = readMaterializationManifest(manifestPath);
		assert.ok(afterReset1);
		assert.equal(afterReset1.status, "in-progress");
		assert.equal(afterReset1.pendingOps?.length, 1);

		const resetCorrupt2 = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetCorrupt2.ok, false);
		assert.equal(resetCorrupt2.skippedNoSource, undefined);
		assert.equal(fs.existsSync(manifestPath), true);
		fs.unlinkSync(manifestPath);
		fs.unlinkSync(path.join(box.repoRoot, "src/config/newPrivate.ts"));

		// D1-3a: Watcher deleting the ONLY managed config does NOT lock out subsequent add; also supports double-dot filename note..v2.md
		fs.rmSync(path.join(box.contentDir, "content"), {
			recursive: true,
			force: true,
		});
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 222;\n",
		);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		fs.unlinkSync(path.join(box.contentDir, "config/siteConfig.ts"));
		const unlinkOnly = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(unlinkOnly.ok, true);
		assert.equal(unlinkOnly.action, "restored-tracked");

		// Re-adding config immediately after entries became {} MUST succeed!
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 333;\n",
		);
		const reAdd = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(reAdd.ok, true);
		assert.equal(reAdd.action, "copied");

		// Double-dot filename note..v2.md is allowed (not falsely rejected as path traversal)
		writeText(
			path.join(box.contentDir, "content/posts/note..v2.md"),
			"# Valid double-dot filename\n",
		);
		const doubleDotRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "content/posts/note..v2.md"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(doubleDotRes.ok, true);
		assert.equal(doubleDotRes.action, "copied");

		// D1-3b: baselineHead fail-closed when currentHead === null across inspect, sync, reset, and watcher
		fake.setHeadCommit(null);
		const nullHeadInspect = inspectContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
		});
		assert.equal(nullHeadInspect.baselineDrift, true);
		const nullHeadSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(nullHeadSync.ok, false);
		assert.equal(
			nullHeadSync.conflicts.some((c) => c.reason === "baseline-head-moved"),
			true,
		);
		const nullHeadReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(nullHeadReset.ok, false);
		assert.equal(nullHeadReset.reason, "baseline-head-moved");
		const nullHeadWatch = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(nullHeadWatch.ok, false);
		assert.equal(nullHeadWatch.reason, "baseline-head-moved");

		// D1-3d: Watcher rejects mappingTargets change with structured mapping-targets-changed
		fake.setHeadCommit("head-commit-aaa111");
		const mappingMismatchWatch = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			mappings: [{ srcSubdir: "config", destSubdir: "src/config" }],
			git: fake.adapter,
			silent: true,
		});
		assert.equal(mappingMismatchWatch.ok, false);
		assert.equal(mappingMismatchWatch.action, "rejected");
		assert.equal(mappingMismatchWatch.reason, "mapping-targets-changed");

		// System ignored file (.DS_Store) returns ok: true, action: "ignored"
		const dsStoreWatch = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "content/posts/.DS_Store"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(dsStoreWatch.ok, true);
		assert.equal(dsStoreWatch.action, "ignored");

		// D1-3c: Watcher add on worktree-deleted tracked file MUST fail-closed dirty-tracked-file
		const cleanReset2 = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(cleanReset2.ok, true);

		// Re-sync with only posts/note..v2.md so siteConfig.ts is NOT in manifest, then delete tracked siteConfig.ts in worktree
		fs.unlinkSync(path.join(box.contentDir, "config/siteConfig.ts"));
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		fs.unlinkSync(path.join(box.repoRoot, "src/config/siteConfig.ts"));
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 777;\n",
		);
		const dirtyDeletedWatch = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(dirtyDeletedWatch.ok, false);
		assert.equal(dirtyDeletedWatch.reason, "dirty-tracked-file");

		// R-C02-B1-R2: resetContentWorkspace must intercept managed path replaced by directory (no uncaught EISDIR)
		fs.rmSync(path.join(box.repoRoot, "src/content/posts/note..v2.md"));
		fs.mkdirSync(path.join(box.repoRoot, "src/content/posts/note..v2.md"), {
			recursive: true,
		});
		const dirCollisionReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(dirCollisionReset.ok, false);
		assert.equal(dirCollisionReset.reason, "conflicts");
		assert.equal(
			dirCollisionReset.conflicts.some(
				(c) =>
					c.relPath === "src/content/posts/note..v2.md" &&
					c.reason === "modified-since-sync",
			),
			true,
		);
		const manifestAfterDirReset = readMaterializationManifest(
			path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH),
		);
		assert.ok(
			manifestAfterDirReset?.entries["src/content/posts/note..v2.md"],
			"unresolved directory-collision entry must remain retained in manifest",
		);

		// R-C02-B1-R3 (cross-platform): watcher pre-write WAL fails closed on manifest lock with ZERO disk leak
		writeText(
			path.join(box.contentDir, "content/posts/watcher-io-test.md"),
			"# IO test\n",
		);
		const manifestFailWatch = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(
				box.contentDir,
				"content/posts/watcher-io-test.md",
			),
			git: fake.adapter,
			silent: true,
			writeManifestImpl: () => {
				const err = new Error(
					"EBUSY: manifest locked",
				) as NodeJS.ErrnoException;
				err.code = "EBUSY";
				throw err;
			},
		});
		assert.equal(manifestFailWatch.ok, false);
		assert.equal(manifestFailWatch.action, "rejected");
		assert.equal(manifestFailWatch.reason, "file-locked");
		assert.equal(
			fs.existsSync(
				path.join(box.repoRoot, "src/content/posts/watcher-io-test.md"),
			),
			false,
			"pre-write WAL failure must not leak untracked private file onto disk",
		);

		// Cross-platform writeManifestAtomic .tmp.* cleanup on genuine fs.renameSync failure (non-empty target dir fails rename on both Windows & POSIX)
		const tmpCleanupDir = path.join(
			box.repoRoot,
			".temp-content-sync/tmp-check",
		);
		const dirAsManifestAbs = path.join(tmpCleanupDir, "target-is-dir.json");
		fs.mkdirSync(dirAsManifestAbs, { recursive: true });
		writeText(path.join(dirAsManifestAbs, "keep.txt"), "non-empty\n");
		let renameErr: NodeJS.ErrnoException | null = null;
		try {
			writeManifestAtomic(dirAsManifestAbs, {
				version: 2,
				status: "skipped-no-source",
				updatedAt: new Date().toISOString(),
				baselineHead: "head-commit-aaa111",
				contentDir: "",
				mappingTargets: ["src/content", "src/config", "public"],
				entries: {},
				createdDirs: [],
			});
		} catch (err) {
			renameErr = err as NodeJS.ErrnoException;
		}
		assert.ok(renameErr, "writeManifestAtomic onto non-empty dir must throw");
		assert.equal(
			renameErr.syscall,
			"rename",
			`expected fs.renameSync failure (syscall=rename), got syscall=${renameErr.syscall}`,
		);
		assert.deepEqual(
			fs.readdirSync(tmpCleanupDir).filter((f) => f.includes(".tmp.")),
			[],
			"writeManifestAtomic must clean up .tmp.* files after renameSync failure",
		);

		// R-C02-B1-R4: watcher unlink WAL failure leaves managed file untouched on disk,
		// and add WAL followed by mid-copy EBUSY reconciles cleanly via resetContentWorkspace
		const walBox = createDualSandbox();
		try {
			const walFake = createFakeGitFixture(walBox.repoRoot, {});
			writeText(
				path.join(walBox.contentDir, "content/posts/wal-file.md"),
				"# WAL test\n",
			);
			assert.equal(
				syncContentWorkspace({
					repoRoot: walBox.repoRoot,
					contentDir: walBox.contentDir,
					git: walFake.adapter,
					silent: true,
				}).ok,
				true,
			);
			// Align fixture to genuinely remove source file before testing unlink pre-write WAL failure
			// (F04 re-verifies source lstat so stale unlink while source still exists now converts to update/skipped-identical)
			fs.unlinkSync(path.join(walBox.contentDir, "content/posts/wal-file.md"));
			const unlinkWalFail = applySinglePathWatcherEvent({
				repoRoot: walBox.repoRoot,
				contentDir: walBox.contentDir,
				eventKind: "unlink",
				sourceFilePath: path.join(
					walBox.contentDir,
					"content/posts/wal-file.md",
				),
				git: walFake.adapter,
				silent: true,
				writeManifestImpl: () => {
					const err = new Error("EBUSY: unlink wal") as NodeJS.ErrnoException;
					err.code = "EBUSY";
					throw err;
				},
			});
			assert.equal(unlinkWalFail.ok, false);
			assert.equal(unlinkWalFail.reason, "file-locked");
			assert.equal(
				fs.existsSync(
					path.join(walBox.repoRoot, "src/content/posts/wal-file.md"),
				),
				true,
				"unlink pre-write WAL failure must not delete managed file on disk",
			);

			writeText(
				path.join(walBox.contentDir, "content/posts/wal-copy-fail.md"),
				"# WAL mid-copy fail\n",
			);
			let observedWalInProgressDuringCopy = false;
			const copyFailWatch = applySinglePathWatcherEvent({
				repoRoot: walBox.repoRoot,
				contentDir: walBox.contentDir,
				eventKind: "add",
				sourceFilePath: path.join(
					walBox.contentDir,
					"content/posts/wal-copy-fail.md",
				),
				git: walFake.adapter,
				silent: true,
				copyFileImpl: () => {
					const midManifest = readMaterializationManifest(
						path.join(walBox.repoRoot, DEFAULT_MANIFEST_REL_PATH),
					);
					observedWalInProgressDuringCopy =
						midManifest?.status === "in-progress" &&
						midManifest?.pendingOps?.length === 1;
					const err = new Error("EBUSY: copy fail") as NodeJS.ErrnoException;
					err.code = "EBUSY";
					throw err;
				},
			});
			assert.equal(copyFailWatch.ok, false);
			assert.equal(copyFailWatch.reason, "file-locked");
			assert.equal(
				observedWalInProgressDuringCopy,
				true,
				"pre-write in-progress WAL must still be written before copyFileImpl runs",
			);
			// P2-C: zero-disk-change failure safely rolls manifest back to committed
			const walAfterRollback = readMaterializationManifest(
				path.join(walBox.repoRoot, DEFAULT_MANIFEST_REL_PATH),
			);
			assert.equal(walAfterRollback?.status, "committed");
			assert.equal(walAfterRollback?.pendingOps, undefined);

			const reconciledReset = resetContentWorkspace({
				repoRoot: walBox.repoRoot,
				git: walFake.adapter,
				silent: true,
			});
			assert.equal(reconciledReset.ok, true);
			assert.equal(
				fs.existsSync(
					path.join(walBox.repoRoot, "src/content/posts/wal-file.md"),
				),
				false,
			);
		} finally {
			walBox.cleanup();
		}

		// Empty committed manifest early-return still cleans empty createdDirs
		const emptyDirRel = "src/content/posts/empty-watcher-subdir";
		fs.mkdirSync(path.join(box.repoRoot, emptyDirRel), { recursive: true });
		const emptyCommittedRel = ".temp-content-sync/empty-committed.json";
		writeText(
			path.join(box.repoRoot, emptyCommittedRel),
			JSON.stringify({
				version: 2,
				status: "committed",
				updatedAt: new Date().toISOString(),
				baselineHead: "head-commit-aaa111",
				contentDir: box.contentDir,
				mappingTargets: ["src/content", "src/config", "public"],
				entries: {},
				createdDirs: [emptyDirRel],
			}),
		);
		const emptyReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			manifestRelPath: emptyCommittedRel,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(emptyReset.ok, true);
		assert.equal(emptyReset.removedEmptyDirsCount, 1);
		assert.equal(fs.existsSync(path.join(box.repoRoot, emptyDirRel)), false);
	} finally {
		box.cleanup();
	}
});

test("F01 (R03): mid-execution target drift during sync and reset preserves user edits; streaming sha256 & installExclusive never clobber", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/a.ts": "export const a = 1;\n",
			"src/config/b.ts": "export const b = 1;\n",
		});

		writeText(
			path.join(box.contentDir, "config/a.ts"),
			"export const a = 10;\n",
		);
		writeText(
			path.join(box.contentDir, "config/b.ts"),
			"export const b = 10;\n",
		);

		// 1. Precheck passes for A & B; while copying A, user saves new edit to target B -> sync MUST preserve B and report conflict!
		const syncTargetDrift = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			copyFileImpl(src, dest, relPath) {
				if (relPath === "src/config/a.ts") {
					writeText(
						path.join(box.repoRoot, "src/config/b.ts"),
						"export const b = 999; // user edit\n",
					);
				}
				fs.copyFileSync(src, dest);
			},
		});
		assert.equal(syncTargetDrift.ok, false);
		assert.equal(syncTargetDrift.reason, "conflicts");
		assert.equal(
			syncTargetDrift.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" && c.reason === "dirty-tracked-file",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 999; // user edit\n",
			"sync must never overwrite user edit saved to target B after precheck",
		);

		// Clean up and do a fresh clean sync to test reset target drift
		writeText(
			path.join(box.repoRoot, "src/config/a.ts"),
			"export const a = 1;\n",
		);
		writeText(
			path.join(box.repoRoot, "src/config/b.ts"),
			"export const b = 1;\n",
		);
		fs.unlinkSync(syncTargetDrift.manifestPath);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// 2. Precheck passes for reset of A & B; while restoring A, user edits target B -> reset MUST preserve B and report modified-since-sync!
		const driftGit: GitRepoAdapter = {
			...fake.adapter,
			restoreWorktreeFromHead(relPaths) {
				for (const rel of relPaths) {
					if (rel === "src/config/a.ts") {
						writeText(
							path.join(box.repoRoot, "src/config/b.ts"),
							"export const b = 777; // edit during reset\n",
						);
					}
				}
				fake.adapter.restoreWorktreeFromHead(relPaths);
			},
		};
		const resetTargetDrift = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: driftGit,
			silent: true,
		});
		assert.equal(resetTargetDrift.ok, false);
		assert.equal(resetTargetDrift.reason, "conflicts");
		assert.equal(
			resetTargetDrift.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" && c.reason === "modified-since-sync",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 777; // edit during reset\n",
			"reset must never overwrite user edit saved to target B during restore of A",
		);
		const manifestAfterResetDrift = readMaterializationManifest(
			resetTargetDrift.manifestPath,
		);
		assert.ok(manifestAfterResetDrift?.entries["src/config/b.ts"]);
		assert.equal(
			"src/config/a.ts" in (manifestAfterResetDrift?.entries ?? {}),
			false,
		);

		// 3. Direct installExclusive rejects EEXIST without overwriting, and streaming sha256File + stageCopyWithSha256 handle >64KB and 0B files
		const largeSrc = path.join(box.root, "large.bin");
		const largeBuf = crypto.randomBytes(150 * 1024 + 37);
		fs.writeFileSync(largeSrc, largeBuf);
		const expectedLargeHash = crypto
			.createHash("sha256")
			.update(largeBuf)
			.digest("hex");
		assert.equal(sha256File(largeSrc), expectedLargeHash);

		const stageOut = path.join(box.root, "stage-large.bin");
		const stagedRes = stageCopyWithSha256(largeSrc, stageOut);
		assert.equal(stagedRes.stagedSha256, expectedLargeHash);

		const existingDest = path.join(box.root, "already-exists.bin");
		writeText(existingDest, "KEEP_ME_SAFE");
		assert.throws(
			() => installExclusive(stageOut, existingDest, expectedLargeHash),
			(err: NodeJS.ErrnoException) => err.code === "EEXIST",
		);
		assert.equal(fs.readFileSync(existingDest, "utf8"), "KEEP_ME_SAFE");

		const emptyFile = path.join(box.root, "empty.bin");
		fs.writeFileSync(emptyFile, Buffer.alloc(0));
		assert.equal(
			sha256File(emptyFile),
			crypto.createHash("sha256").update(Buffer.alloc(0)).digest("hex"),
		);
	} finally {
		box.cleanup();
	}
});

test("F01 + C-3 (R03): source drift during sync (including previously identical target) fails closed with source-changed-during-sync and never touches target", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/a.ts": "export const a = 1;\n",
			"src/config/b.ts": "export const b = 1;\n",
		});

		writeText(
			path.join(box.contentDir, "config/a.ts"),
			"export const a = 2;\n",
		);
		writeText(
			path.join(box.contentDir, "config/b.ts"),
			"export const b = 2;\n",
		);

		// 1. While copying A, source B changes -> sync MUST fail closed source-changed-during-sync and NOT touch target B!
		const driftRes = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			copyFileImpl(src, dest, relPath) {
				if (relPath === "src/config/a.ts") {
					writeText(
						path.join(box.contentDir, "config/b.ts"),
						"export const b = 999_drifted;\n",
					);
				}
				fs.copyFileSync(src, dest);
			},
		});
		assert.equal(driftRes.ok, false);
		assert.equal(driftRes.reason, "conflicts");
		assert.equal(
			driftRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "source-changed-during-sync",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 1;\n",
			"target B must remain untouched when source B drifts mid-sync",
		);

		// Retry sync cleanly now that source B stabilized -> MUST succeed!
		const retryOk = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(retryOk.ok, true);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 999_drifted;\n",
		);

		// 2. C-3: Target B ALREADY matches source B at precheck (would previously hit unverified identical shortcut!),
		//    and while copying updated A, source B changes -> MUST still detect source-changed-during-sync and NOT touch target B!
		writeText(
			path.join(box.contentDir, "config/a.ts"),
			"export const a = 3;\n",
		);
		const identicalShortcutDrift = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			copyFileImpl(src, dest, relPath) {
				if (relPath === "src/config/a.ts") {
					writeText(
						path.join(box.contentDir, "config/b.ts"),
						"export const b = 1000_changed_after_precheck;\n",
					);
				}
				fs.copyFileSync(src, dest);
			},
		});
		assert.equal(identicalShortcutDrift.ok, false);
		assert.equal(identicalShortcutDrift.reason, "conflicts");
		assert.equal(
			identicalShortcutDrift.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "source-changed-during-sync",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 999_drifted;\n",
		);
	} finally {
		box.cleanup();
	}
});

test("F01 + C-3 (R03): preimage hard-crash reconciliation recovers clean pre-state, preserves external preimage edits, cleans leftover preimages, and preserves deleted-preset origin", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/a.ts": "export const a = 1;\n",
			"src/config/b.ts": "export const b = 1;\n",
			"src/content/posts/preset.md": "# Preset\n",
		});
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);

		// 1. Clean preimage interrupt on copy (dest missing, preimage matches priorSha256) + remove-created interrupt
		const preA = ".temp-content-sync/preimages/crash-a.pre";
		const preDel = ".temp-content-sync/preimages/crash-del.pre";
		const preLeftover = ".temp-content-sync/preimages/leftover-b.pre";
		fs.unlinkSync(path.join(box.repoRoot, "src/config/a.ts"));
		writeText(path.join(box.repoRoot, preA), "export const a = 1;\n");
		writeText(path.join(box.repoRoot, preDel), "export const created = 1;\n");
		// B already reached targetSha256, with leftover clean preimage still present
		writeText(
			path.join(box.repoRoot, "src/config/b.ts"),
			"export const b = 2;\n",
		);
		writeText(path.join(box.repoRoot, preLeftover), "export const b = 1;\n");

		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 3,
			operation: "sync",
			updatedAt: new Date().toISOString(),
			baselineHead: "head-commit-aaa111",
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {
				"src/config/created.ts": {
					relPath: "src/config/created.ts",
					origin: "created",
					materializedSha256: sha256Text("export const created = 1;\n"),
				},
			},
			pendingOps: [
				{
					relPath: "src/config/a.ts",
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const a = 1;\n"),
					targetSha256: sha256Text("export const a = 2;\n"),
					preimageRelPath: preA,
				},
				{
					relPath: "src/config/created.ts",
					op: "remove-created",
					origin: "created",
					priorSha256: sha256Text("export const created = 1;\n"),
					targetSha256: null,
					preimageRelPath: preDel,
				},
				{
					relPath: "src/config/b.ts",
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const b = 1;\n"),
					targetSha256: sha256Text("export const b = 2;\n"),
					preimageRelPath: preLeftover,
				},
			],
			createdDirs: [],
		});

		const resetRecovered = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetRecovered.ok, true);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/a.ts"), "utf8"),
			"export const a = 1;\n",
			"clean preimage for copy must be restored exclusively to dest",
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 1;\n",
			"completed copy target must be cleanly reset to HEAD",
		);
		assert.equal(fs.existsSync(path.join(box.repoRoot, preA)), false);
		assert.equal(fs.existsSync(path.join(box.repoRoot, preDel)), false);
		assert.equal(fs.existsSync(path.join(box.repoRoot, preLeftover)), false);

		// 2. External modification captured in preimage (preHash !== priorSha256) -> restored exclusively & reported as mismatch!
		const preModified = ".temp-content-sync/preimages/external-edit.pre";
		fs.unlinkSync(path.join(box.repoRoot, "src/config/a.ts"));
		writeText(
			path.join(box.repoRoot, preModified),
			"export const a = 42; // captured user edit\n",
		);
		// Also test hidden bug fix: unexecuted restore-worktree-tracked with origin="deleted-preset" MUST keep origin="deleted-preset"
		fs.unlinkSync(path.join(box.repoRoot, "src/content/posts/preset.md"));
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 1,
			operation: "reset",
			updatedAt: new Date().toISOString(),
			baselineHead: "head-commit-aaa111",
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {
				"src/config/a.ts": {
					relPath: "src/config/a.ts",
					origin: "overwritten-tracked",
					materializedSha256: sha256Text("export const a = 2;\n"),
				},
				"src/content/posts/preset.md": {
					relPath: "src/content/posts/preset.md",
					origin: "deleted-preset",
					materializedSha256: null,
				},
			},
			pendingOps: [
				{
					relPath: "src/config/a.ts",
					op: "restore-worktree-tracked",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const a = 2;\n"),
					targetSha256: sha256Text("export const a = 1;\n"),
					preimageRelPath: preModified,
				},
				{
					relPath: "src/content/posts/preset.md",
					op: "restore-worktree-tracked",
					origin: "deleted-preset",
					priorSha256: null,
					targetSha256: sha256Text("# Preset\n"),
				},
			],
			createdDirs: [],
		});

		// Stage preset.md so reset leaves it unresolved and we can inspect its reconciled origin in manifest
		fake.staged.add("src/content/posts/preset.md");
		const resetMismatch = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetMismatch.ok, false);
		assert.equal(
			resetMismatch.conflicts.some(
				(c) =>
					c.relPath === "src/config/a.ts" &&
					c.reason === "in-progress-mismatch",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/a.ts"), "utf8"),
			"export const a = 42; // captured user edit\n",
			"external modification captured in preimage must be exclusively returned to dest",
		);
		const afterManifest = readMaterializationManifest(manifestPath);
		assert.equal(
			afterManifest?.entries["src/content/posts/preset.md"]?.origin,
			"deleted-preset",
			"restore-worktree-tracked reconciliation must preserve op.origin=deleted-preset",
		);

		// 3. Double-retention: target reached targetSha256 while leftover preimage was externally modified -> preserve preimage into conflicts/ and report mismatch!
		fake.staged.clear();
		const preDouble = ".temp-content-sync/preimages/double-conflict.pre";
		writeText(
			path.join(box.repoRoot, "src/config/b.ts"),
			"export const b = 2;\n",
		);
		writeText(
			path.join(box.repoRoot, preDouble),
			"export const b = 888; // unexpected preimage edit\n",
		);
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 2,
			operation: "sync",
			updatedAt: new Date().toISOString(),
			baselineHead: "head-commit-aaa111",
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {},
			pendingOps: [
				{
					relPath: "src/config/b.ts",
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const b = 1;\n"),
					targetSha256: sha256Text("export const b = 2;\n"),
					preimageRelPath: preDouble,
				},
			],
			createdDirs: [],
		});
		const doubleConflictReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(doubleConflictReset.ok, false);
		assert.equal(
			doubleConflictReset.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "in-progress-mismatch",
			),
			true,
		);
		const conflictsDir = path.join(
			box.repoRoot,
			".temp-content-sync/conflicts",
		);
		assert.equal(fs.existsSync(conflictsDir), true);
		const conflictFiles = fs.readdirSync(conflictsDir);
		assert.ok(conflictFiles.length >= 1);
		assert.equal(
			fs.readFileSync(path.join(conflictsDir, conflictFiles[0]), "utf8"),
			"export const b = 888; // unexpected preimage edit\n",
		);
		// P2-2: conflictBackupRelPath MUST be persisted in manifest so a second reset or sync never falls through to Case C and overwrites b.ts!
		const manifestAfterDouble1 = readMaterializationManifest(manifestPath);
		assert.equal(manifestAfterDouble1?.status, "in-progress");
		assert.ok(
			manifestAfterDouble1?.pendingOps?.[0]?.conflictBackupRelPath?.includes(
				"conflicts/",
			),
		);
		const doubleConflictReset2 = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(doubleConflictReset2.ok, false);
		assert.equal(doubleConflictReset2.reason, "conflicts");
		assert.equal(
			doubleConflictReset2.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "in-progress-mismatch",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 2;\n",
			"second reset after Case B conflict must never silently overwrite target",
		);
		assert.equal(fs.existsSync(manifestPath), true);
		const doubleConflictSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(doubleConflictSync.ok, false);
		assert.equal(
			doubleConflictSync.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "in-progress-mismatch",
			),
			true,
		);
	} finally {
		box.cleanup();
	}
});

test("F01 (R03) + K02: cross-process op.lock blocks live PID, corrupt payload, and dead PID fail-closed until explicit recoverStaleOperationLock", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 200;\n",
		);
		const lockPath = path.join(box.repoRoot, ".temp-content-sync/op.lock");

		// 1. Live PID lock blocks sync, reset, recordSkippedNoSourceLifecycle, and watcher without deleting op.lock
		writeText(
			lockPath,
			JSON.stringify({
				pid: process.pid,
				token: "other-holder-token",
				startedAt: new Date().toISOString(),
			}),
		);
		const liveSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(liveSync.ok, false);
		assert.equal(liveSync.conflicts[0]?.reason, "file-locked");
		assert.equal(fs.existsSync(lockPath), true);

		const liveSkip = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: fake.adapter,
		});
		assert.equal(liveSkip.ok, false);
		assert.equal(liveSkip.reason, "file-locked");
		assert.equal(fs.existsSync(lockPath), true);

		const liveReset = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(liveReset.ok, false);
		assert.equal(liveReset.conflicts[0]?.reason, "file-locked");
		assert.equal(fs.existsSync(lockPath), true);

		// 2. Truncated / corrupt lock JSON is treated as active lock (NEVER deleted!)
		writeText(lockPath, '{ "pid": ');
		const corruptLockSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(corruptLockSync.ok, false);
		assert.equal(corruptLockSync.conflicts[0]?.reason, "file-locked");
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), '{ "pid": ');

		// 3. K02: Dead PID (real exited child process) is NEVER auto-reclaimed by sync; must fail closed with staleLock and recover explicitly via recoverStaleOperationLock
		const exitedChild = spawnSync(process.execPath, ["-e", ""]);
		assert.ok(exitedChild.pid && exitedChild.pid > 0);
		const deadLockRaw = JSON.stringify({
			pid: exitedChild.pid,
			token: "dead-process-token",
			startedAt: new Date(0).toISOString(),
		});
		writeText(lockPath, deadLockRaw);
		const deadBlockedSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(deadBlockedSync.ok, false);
		assert.equal(deadBlockedSync.conflicts[0]?.reason, "file-locked");
		assert.equal(deadBlockedSync.conflicts[0]?.lockState, "stale");
		assert.equal(deadBlockedSync.conflicts[0]?.staleLock?.pid, exitedChild.pid);
		assert.equal(
			deadBlockedSync.conflicts[0]?.staleLock?.token,
			"dead-process-token",
		);
		const diagLines = formatOperationLockDiagnosticLines(
			deadBlockedSync.conflicts[0],
		);
		assert.equal(
			diagLines.some((l) => l.includes("dead-process-token")),
			true,
		);
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), deadLockRaw);

		// Explicit exclusive recovery clears the verified dead-PID lock, after which sync succeeds cleanly
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const recoverRes = recoverStaleOperationLock(box.repoRoot, manifestPath, {
			mode: "dead-pid",
			expectedPid: exitedChild.pid,
			expectedToken: "dead-process-token",
		});
		assert.equal(recoverRes.ok, true);
		assert.equal(fs.existsSync(lockPath), false);
		assert.equal(
			fs.existsSync(
				path.join(box.repoRoot, ".temp-content-sync/op.lock.reclaim"),
			),
			false,
		);

		const syncAfterRecover = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncAfterRecover.ok, true);
		assert.equal(
			fs.existsSync(lockPath),
			false,
			"op.lock must be released in finally after sync",
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 200;\n",
		);
	} finally {
		box.cleanup();
	}
});

test("F03 (R03): no-source gating blocks unmanifested shadows (incl. Chinese paths), ignores build artifacts & temp prefix, and rejects null baselineHead", () => {
	const box = createDualSandbox();
	try {
		// 1. Real temp Git repo + worktree + Chinese untracked path + build artifacts
		const gitExec = (cwd: string, args: string[]) =>
			execFileSync("git", args, { cwd, encoding: "utf8" });
		gitExec(box.repoRoot, ["init"]);
		gitExec(box.repoRoot, ["config", "user.email", "test@example.com"]);
		gitExec(box.repoRoot, ["config", "user.name", "Test User"]);
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 100;\n",
		);
		writeText(
			path.join(box.repoRoot, ".gitignore"),
			"public/_thumbs/\npublic/vndb-covers/\n.temp-*/\n",
		);
		gitExec(box.repoRoot, ["add", "."]);
		gitExec(box.repoRoot, ["commit", "-m", "init"]);

		const realGit = createGitRepoAdapter(box.repoRoot);

		// Clean template WITH public/_thumbs/, public/vndb-covers/, and .lengxi-sync-tmp-* MUST NOT be blocked!
		writeText(
			path.join(box.repoRoot, "public/_thumbs/home-1.webp"),
			"THUMB_DATA",
		);
		writeText(
			path.join(box.repoRoot, "public/vndb-covers/v1.webp"),
			"VNDB_DATA",
		);
		writeText(
			path.join(box.repoRoot, `src/config/${SYNC_TEMP_PREFIX}stage-123`),
			"TEMP_DATA",
		);
		assert.equal(isIgnoredSystemFile(`src/config/${SYNC_TEMP_PREFIX}x`), true);

		const cleanInspect = inspectContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: null,
			git: realGit,
		});
		assert.equal(cleanInspect.untrackedShadowFiles.length, 0);
		assert.equal(cleanInspect.trackedShadowDiffs.length, 0);

		const cleanSkip = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: realGit,
		});
		assert.equal(cleanSkip.ok, true);
		fs.unlinkSync(cleanSkip.manifestPath);

		// Missing manifest + untracked Chinese shadow file MUST fail closed unmanifested-mapping-changes without octal escaping!
		writeText(
			path.join(box.repoRoot, "src/content/posts/测试文章.md"),
			"# 中文未跟踪影子\n",
		);
		const chineseSkipBlocked = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: realGit,
		});
		assert.equal(chineseSkipBlocked.ok, false);
		assert.equal(chineseSkipBlocked.reason, "unmanifested-mapping-changes");
		assert.equal(
			chineseSkipBlocked.conflicts?.some(
				(c) =>
					c.relPath === "src/content/posts/测试文章.md" &&
					c.reason === "unknown-untracked-file",
			),
			true,
		);
		assert.equal(fs.existsSync(chineseSkipBlocked.manifestPath), false);
		fs.unlinkSync(path.join(box.repoRoot, "src/content/posts/测试文章.md"));

		// Missing manifest + modified tracked shadow MUST fail closed unmanifested-mapping-changes!
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 999;\n",
		);
		const dirtySkipBlocked = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: realGit,
		});
		assert.equal(dirtySkipBlocked.ok, false);
		assert.equal(dirtySkipBlocked.reason, "unmanifested-mapping-changes");
		assert.equal(
			dirtySkipBlocked.conflicts?.some(
				(c) =>
					c.relPath === "src/config/siteConfig.ts" &&
					c.reason === "dirty-tracked-file",
			),
			true,
		);
		// Restore tracked file cleanly
		realGit.restoreWorktreeFromHead(["src/config/siteConfig.ts"]);

		// Verify Git real-path lightweight cache in a real git worktree invalidates immediately on commit & stage
		const worktreeDir = path.join(box.root, "wt-repo");
		gitExec(box.repoRoot, ["worktree", "add", "-b", "wt-test", worktreeDir]);
		const wtGit = createGitRepoAdapter(worktreeDir);
		const wtHead1 = wtGit.getHeadCommit();
		assert.ok(wtHead1);
		writeText(path.join(worktreeDir, "README.md"), "# WT\n");
		gitExec(worktreeDir, ["add", "README.md"]);
		assert.equal(wtGit.getStagedFiles().has("README.md"), true);
		gitExec(worktreeDir, ["commit", "-m", "wt commit"]);
		const wtHead2 = wtGit.getHeadCommit();
		assert.ok(wtHead2 && wtHead2 !== wtHead1);
		assert.equal(wtGit.getStagedFiles().size, 0);

		// Pack refs and commit again -> cache must invalidate across packed-refs transitions too
		gitExec(worktreeDir, ["pack-refs", "--all"]);
		assert.equal(wtGit.getHeadCommit(), wtHead2);
		writeText(path.join(worktreeDir, "README.md"), "# WT 2\n");
		gitExec(worktreeDir, ["add", "README.md"]);
		gitExec(worktreeDir, ["commit", "-m", "wt commit 2"]);
		const wtHead3 = wtGit.getHeadCommit();
		assert.ok(wtHead3 && wtHead3 !== wtHead2);

		// 2. Fake adapter checks: public/_thumbs/ & public/vndb-covers/ filtered without getUntrackedNonIgnoredFiles,
		//    and null currentHead / historic baselineHead: null explicitly fail closed with missing-baseline-head!
		const nullBox = createDualSandbox();
		try {
			const fakeNull = createFakeGitFixture(
				nullBox.repoRoot,
				{ "src/config/siteConfig.ts": "export const hue = 1;\n" },
				"head-valid-1",
			);
			writeText(path.join(nullBox.repoRoot, "public/_thumbs/a.webp"), "THUMB");
			writeText(
				path.join(nullBox.repoRoot, "public/vndb-covers/b.webp"),
				"VNDB",
			);
			assert.equal(
				recordSkippedNoSourceLifecycle({
					repoRoot: nullBox.repoRoot,
					git: fakeNull.adapter,
				}).ok,
				true,
			);
			fs.unlinkSync(path.join(nullBox.repoRoot, DEFAULT_MANIFEST_REL_PATH));

			// First sync & skip with currentHead === null -> missing-baseline-head
			fakeNull.setHeadCommit(null);
			writeText(
				path.join(nullBox.contentDir, "config/siteConfig.ts"),
				"export const hue = 2;\n",
			);
			const firstNullSync = syncContentWorkspace({
				repoRoot: nullBox.repoRoot,
				contentDir: nullBox.contentDir,
				git: fakeNull.adapter,
				silent: true,
			});
			assert.equal(firstNullSync.ok, false);
			assert.equal(
				firstNullSync.conflicts.some(
					(c) => c.reason === "missing-baseline-head",
				),
				true,
			);
			const firstNullSkip = recordSkippedNoSourceLifecycle({
				repoRoot: nullBox.repoRoot,
				git: fakeNull.adapter,
			});
			assert.equal(firstNullSkip.ok, false);
			assert.equal(firstNullSkip.reason, "missing-baseline-head");

			// Historic manifest with baselineHead: null while HEAD is now valid -> MUST reject missing-baseline-head (never silently pass!)
			fakeNull.setHeadCommit("head-valid-1");
			const manifestPath = path.join(
				nullBox.repoRoot,
				DEFAULT_MANIFEST_REL_PATH,
			);
			writeManifestAtomic(manifestPath, {
				version: 2,
				status: "committed",
				updatedAt: new Date().toISOString(),
				baselineHead: null,
				contentDir: nullBox.contentDir,
				mappingTargets: ["src/content", "src/config", "public"],
				entries: {
					"src/config/siteConfig.ts": {
						relPath: "src/config/siteConfig.ts",
						origin: "overwritten-tracked",
						materializedSha256: sha256Text("export const hue = 1;\n"),
					},
				},
				createdDirs: [],
			});

			assert.equal(validateBaselineHead(null, "head-valid-1", false).ok, false);
			assert.equal(
				inspectContentWorkspace({
					repoRoot: nullBox.repoRoot,
					git: fakeNull.adapter,
				}).baselineDrift,
				true,
			);
			const historicSync = syncContentWorkspace({
				repoRoot: nullBox.repoRoot,
				contentDir: nullBox.contentDir,
				git: fakeNull.adapter,
				silent: true,
			});
			assert.equal(historicSync.ok, false);
			assert.equal(
				historicSync.conflicts.some(
					(c) => c.reason === "missing-baseline-head",
				),
				true,
			);
			const historicReset = resetContentWorkspace({
				repoRoot: nullBox.repoRoot,
				git: fakeNull.adapter,
				silent: true,
			});
			assert.equal(historicReset.ok, false);
			assert.equal(historicReset.reason, "missing-baseline-head");
			const historicWatch = applySinglePathWatcherEvent({
				repoRoot: nullBox.repoRoot,
				contentDir: nullBox.contentDir,
				eventKind: "change",
				sourceFilePath: path.join(nullBox.contentDir, "config/siteConfig.ts"),
				git: fakeNull.adapter,
				silent: true,
			});
			assert.equal(historicWatch.ok, false);
			assert.equal(historicWatch.reason, "missing-baseline-head");
		} finally {
			nullBox.cleanup();
		}
	} finally {
		box.cleanup();
	}
});

test("F04 (R03): re-entrant reset WAL self-heals after crash before manifest unlink; stale watcher unlink re-verifies source lstat; unified source resolvers work", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
			"src/config/navConfig.ts": "export const nav = 1;\n",
			"src/content/posts/demo.md": "# Demo\n",
		});

		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 250;\n",
		);
		writeText(
			path.join(box.contentDir, "config/navConfig.ts"),
			"export const nav = 2;\n",
		);
		writeText(
			path.join(box.contentDir, "content/posts/custom.md"),
			"# Custom\n",
		);

		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// 1. Stale unlink event when source STILL exists with identical content -> skipped-identical with ZERO WAL writes and target preserved!
		let walWrites = 0;
		const staleUnlinkIdentical = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(box.contentDir, "content/posts/custom.md"),
			git: fake.adapter,
			silent: true,
			writeManifestImpl(mp, m) {
				walWrites += 1;
				writeManifestAtomic(mp, m);
			},
		});
		assert.equal(staleUnlinkIdentical.ok, true);
		assert.equal(staleUnlinkIdentical.action, "skipped-identical");
		assert.equal(walWrites, 0);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/custom.md"),
				"utf8",
			),
			"# Custom\n",
		);

		// 2. Stale unlink event when source was recreated with NEW content -> updates target (NEVER deletes)!
		writeText(
			path.join(box.contentDir, "content/posts/custom.md"),
			"# Custom Recreated V2\n",
		);
		const staleUnlinkRecreated = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(box.contentDir, "content/posts/custom.md"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(staleUnlinkRecreated.ok, true);
		assert.equal(staleUnlinkRecreated.action, "copied");
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/custom.md"),
				"utf8",
			),
			"# Custom Recreated V2\n",
		);

		// Directory source ignored when dest absent, rejected with directory-collision when dest file exists
		fs.mkdirSync(path.join(box.contentDir, "content/posts/dir-only"), {
			recursive: true,
		});
		const dirIgnored = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "content/posts/dir-only"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(dirIgnored.ok, true);
		assert.equal(dirIgnored.action, "ignored");

		writeText(
			path.join(box.repoRoot, "src/content/posts/dir-only"),
			"existing file",
		);
		const dirCollision = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "content/posts/dir-only"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(dirCollision.ok, false);
		assert.equal(dirCollision.reason, "directory-collision");
		fs.unlinkSync(path.join(box.repoRoot, "src/content/posts/dir-only"));

		// Temp prefix file in content repo is ignored by watcher
		const tempWatch = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(
				box.contentDir,
				`config/${SYNC_TEMP_PREFIX}tmp.ts`,
			),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(tempWatch.ok, true);
		assert.equal(tempWatch.action, "ignored");

		// 3. Unified source resolution helpers for Batch 1b (dev-content-bridge.ts)
		const envSource = resolveConfiguredContentSource(
			box.repoRoot,
			box.contentDir,
		);
		assert.equal(envSource.status, "env");
		assert.equal(envSource.contentDir, path.resolve(box.contentDir));

		const noneSource = resolveConfiguredContentSource(box.repoRoot);
		assert.equal(noneSource.status, "none");
		assert.equal(noneSource.contentDir, null);

		const siblingDir = path.join(box.root, "lengxiqwq-site-content");
		fs.mkdirSync(siblingDir, { recursive: true });
		const siblingSource = resolveConfiguredContentSource(box.repoRoot);
		assert.equal(siblingSource.status, "sibling");
		assert.equal(siblingSource.contentDir, path.resolve(siblingDir));
		fs.rmSync(siblingDir, { recursive: true, force: true });

		const missingEnvSource = resolveConfiguredContentSource(
			box.repoRoot,
			path.join(box.root, "does-not-exist"),
		);
		assert.equal(missingEnvSource.status, "missing-env");
		assert.equal(missingEnvSource.contentDir, null);

		const boundOk = resolveBoundDevContentSource(
			box.repoRoot,
			box.contentDir,
			undefined,
			undefined,
			fake.adapter,
		);
		assert.equal(boundOk.ok, true);
		if (boundOk.ok) {
			assert.equal(boundOk.contentDir, path.resolve(box.contentDir));
			assert.equal(boundOk.baselineHead, "head-commit-aaa111");
		}

		const boundWrongSource = resolveBoundDevContentSource(
			box.repoRoot,
			box.root,
			undefined,
			undefined,
			fake.adapter,
		);
		assert.equal(boundWrongSource.ok, false);
		if (!boundWrongSource.ok) {
			assert.equal(boundWrongSource.reason, "content-source-changed");
		}

		// 4. Reset restores all tracked templates + deletes created shadow, then hits EBUSY on final manifest unlink ->
		//    manifest remains status="in-progress", operation="reset"; second reset MUST self-heal cleanly (ZERO modified-since-sync)!
		const resetInterruptedAtUnlink = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
			unlinkManifestImpl() {
				const err = new Error(
					"EBUSY: manifest locked during unlink",
				) as NodeJS.ErrnoException;
				err.code = "EBUSY";
				throw err;
			},
		});
		assert.equal(resetInterruptedAtUnlink.ok, false);
		assert.equal(resetInterruptedAtUnlink.reason, "io-error");
		assert.equal(resetInterruptedAtUnlink.conflicts[0]?.reason, "file-locked");

		const stuckResetManifest = readMaterializationManifest(
			resetInterruptedAtUnlink.manifestPath,
		);
		assert.ok(stuckResetManifest);
		assert.equal(stuckResetManifest.status, "in-progress");
		assert.equal(stuckResetManifest.operation, "reset");
		assert.ok((stuckResetManifest.pendingOps?.length ?? 0) >= 3);

		// Retry reset cleanly -> reconciles all already-restored tracked files & deleted created shadow, removes manifest!
		const resetSelfHealed = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetSelfHealed.ok, true);
		assert.equal(resetSelfHealed.conflicts.length, 0);
		assert.equal(fs.existsSync(resetInterruptedAtUnlink.manifestPath), false);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 100;\n",
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/demo.md"),
				"utf8",
			),
			"# Demo\n",
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/custom.md")),
			false,
		);

		// 5. Half-restored reset crash (A already restored to HEAD, B still at synced shadow) -> second reset reconciles A and restores B!
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 100;\n",
		);
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 10,
			operation: "reset",
			updatedAt: new Date().toISOString(),
			baselineHead: "head-commit-aaa111",
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {
				"src/config/siteConfig.ts": {
					relPath: "src/config/siteConfig.ts",
					origin: "overwritten-tracked",
					materializedSha256: sha256Text("export const hue = 250;\n"),
				},
				"src/config/navConfig.ts": {
					relPath: "src/config/navConfig.ts",
					origin: "overwritten-tracked",
					materializedSha256: sha256Text("export const nav = 2;\n"),
				},
				"src/content/posts/demo.md": {
					relPath: "src/content/posts/demo.md",
					origin: "deleted-preset",
					materializedSha256: null,
				},
				"src/content/posts/custom.md": {
					relPath: "src/content/posts/custom.md",
					origin: "created",
					materializedSha256: sha256Text("# Custom Recreated V2\n"),
				},
			},
			pendingOps: [
				{
					relPath: "src/config/siteConfig.ts",
					op: "restore-worktree-tracked",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const hue = 250;\n"),
					targetSha256: sha256Text("export const hue = 100;\n"),
				},
				{
					relPath: "src/config/navConfig.ts",
					op: "restore-worktree-tracked",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const nav = 2;\n"),
					targetSha256: sha256Text("export const nav = 1;\n"),
				},
				{
					relPath: "src/content/posts/demo.md",
					op: "restore-worktree-tracked",
					origin: "deleted-preset",
					priorSha256: null,
					targetSha256: sha256Text("# Demo\n"),
				},
				{
					relPath: "src/content/posts/custom.md",
					op: "remove-created",
					origin: "created",
					priorSha256: sha256Text("# Custom Recreated V2\n"),
					targetSha256: null,
				},
			],
			createdDirs: [],
		});
		const halfResetResume = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(halfResetResume.ok, true);
		assert.equal(halfResetResume.restoredTrackedCount, 2);
		assert.equal(halfResetResume.deletedCreatedCount, 1);
		assert.equal(fs.existsSync(manifestPath), false);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/navConfig.ts"),
				"utf8",
			),
			"export const nav = 1;\n",
		);
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A P1-1: installExclusive openSync(wx) fallback preserves external post-close edits and only unlinks untouched write corruption", () => {
	const box = createDualSandbox();
	try {
		const forceFallbackLink = () => {
			throw Object.assign(new Error("EPERM: hardlink disabled"), {
				code: "EPERM",
			});
		};

		// (b) Write succeeds (writtenHash === targetHash), then external process modifies destFile right after outFd closes ->
		//     MUST NOT delete destFile, MUST preserve external modification AND keep srcPath intact!
		const src1 = path.join(box.root, "stage-1.bin");
		const dest1 = path.join(box.repoRoot, "src/config/fallback-drift.ts");
		writeText(src1, "export const v = 'staged';\n");
		const expectedHash1 = sha256File(src1);
		let thrownErr: NodeJS.ErrnoException | null = null;
		try {
			installExclusive(src1, dest1, expectedHash1, {
				linkSyncImpl: forceFallbackLink,
				afterFallbackCloseImpl(d) {
					writeText(d, "export const v = 'EXTERNAL_CONCURRENT_EDIT';\n");
				},
			});
		} catch (err) {
			thrownErr = err as NodeJS.ErrnoException;
		}
		assert.ok(thrownErr);
		assert.equal(thrownErr.code, "ECONCURRENT_MODIFIED");
		assert.equal(fs.existsSync(dest1), true);
		assert.equal(
			fs.readFileSync(dest1, "utf8"),
			"export const v = 'EXTERNAL_CONCURRENT_EDIT';\n",
			"fallback post-close disk drift must NEVER unlink concurrent external modification",
		);
		assert.equal(
			fs.existsSync(src1),
			true,
			"source stage file must remain intact on concurrent modification error",
		);

		// (a1) Genuine write corruption (writtenHash !== expectedSha256) and destFile untouched -> cleans up corrupted destFile
		const src2 = path.join(box.root, "stage-2.bin");
		const dest2 = path.join(box.repoRoot, "src/config/fallback-corrupt.ts");
		writeText(src2, "export const v = 'actual';\n");
		assert.throws(() =>
			installExclusive(src2, dest2, sha256Text("export const v = 'wrong';\n"), {
				linkSyncImpl: forceFallbackLink,
			}),
		);
		assert.equal(fs.existsSync(dest2), false);
		assert.equal(fs.existsSync(src2), true);

		// (a2) Write mismatch AND external process overwrote destFile before cleanup -> MUST NOT unlink external file!
		const src3 = path.join(box.root, "stage-3.bin");
		const dest3 = path.join(
			box.repoRoot,
			"src/config/fallback-corrupt-replaced.ts",
		);
		writeText(src3, "export const v = 'actual';\n");
		assert.throws(() =>
			installExclusive(src3, dest3, sha256Text("export const v = 'wrong';\n"), {
				linkSyncImpl: forceFallbackLink,
				afterFallbackCloseImpl(d) {
					writeText(d, "export const v = 'EXTERNAL_REPLACED';\n");
				},
			}),
		);
		assert.equal(fs.existsSync(dest3), true);
		assert.equal(
			fs.readFileSync(dest3, "utf8"),
			"export const v = 'EXTERNAL_REPLACED';\n",
		);
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A P1-2 + P2-4: real 0-commit unborn HEAD repo & non-Git dir fail closed cleanly without throwing; chained symbolic ref & reftable bypass cache", () => {
	const box = createDualSandbox();
	try {
		// 1. Real 0-commit unborn HEAD Git repo with real createGitRepoAdapter (NOT mock!)
		const gitExec = (cwd: string, args: string[]) =>
			execFileSync("git", args, { cwd, encoding: "utf8" });
		gitExec(box.repoRoot, ["init"]);
		gitExec(box.repoRoot, ["config", "user.email", "test@example.com"]);
		gitExec(box.repoRoot, ["config", "user.name", "Test User"]);
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 1;\n",
		);
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 2;\n",
		);

		const unbornGit = createGitRepoAdapter(box.repoRoot);
		assert.equal(unbornGit.getHeadCommit(), null);

		const unbornInspect = inspectContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: unbornGit,
		});
		assert.equal(unbornInspect.currentHead, null);
		assert.equal(unbornInspect.hasManifest, false);

		const unbornSkip = recordSkippedNoSourceLifecycle({
			repoRoot: box.repoRoot,
			git: unbornGit,
		});
		assert.equal(unbornSkip.ok, false);
		assert.equal(unbornSkip.reason, "missing-baseline-head");

		const unbornSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: unbornGit,
			silent: true,
		});
		assert.equal(unbornSync.ok, false);
		assert.equal(
			unbornSync.conflicts.some((c) => c.reason === "missing-baseline-head"),
			true,
		);

		// 2. Completely non-Git directory with real createGitRepoAdapter
		const nonGitDir = path.join(box.root, "non-git-repo");
		fs.mkdirSync(nonGitDir, { recursive: true });
		const nonGitAdapter = createGitRepoAdapter(nonGitDir);
		assert.equal(nonGitAdapter.getHeadCommit(), null);
		assert.equal(
			inspectContentWorkspace({ repoRoot: nonGitDir, git: nonGitAdapter })
				.currentHead,
			null,
		);
		const nonGitSkip = recordSkippedNoSourceLifecycle({
			repoRoot: nonGitDir,
			git: nonGitAdapter,
		});
		assert.equal(nonGitSkip.ok, false);
		assert.equal(nonGitSkip.reason, "missing-baseline-head");
		const nonGitSync = syncContentWorkspace({
			repoRoot: nonGitDir,
			contentDir: box.contentDir,
			git: nonGitAdapter,
			silent: true,
		});
		assert.equal(nonGitSync.ok, false);
		assert.equal(
			nonGitSync.conflicts.some((c) => c.reason === "missing-baseline-head"),
			true,
		);

		// 3. P2-4: chained symbolic ref (HEAD -> refs/heads/alias -> refs/heads/<main>) & reftable bypass cache accurately
		gitExec(box.repoRoot, ["add", "."]);
		gitExec(box.repoRoot, ["commit", "-m", "initial"]);
		const baseBranch = gitExec(box.repoRoot, ["symbolic-ref", "HEAD"]).trim();
		gitExec(box.repoRoot, [
			"symbolic-ref",
			"refs/heads/alias-chain",
			baseBranch,
		]);
		gitExec(box.repoRoot, ["symbolic-ref", "HEAD", "refs/heads/alias-chain"]);

		const chainedGit = createGitRepoAdapter(box.repoRoot);
		const headBefore = chainedGit.getHeadCommit();
		assert.ok(headBefore);
		// Commit advances underlying branch while HEAD and alias-chain symbolic ref files stay unchanged
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 3;\n",
		);
		gitExec(box.repoRoot, ["add", "src/config/siteConfig.ts"]);
		gitExec(box.repoRoot, ["commit", "-m", "advance target branch"]);
		const headAfter = chainedGit.getHeadCommit();
		assert.ok(headAfter && headAfter !== headBefore);

		// Falsifiable P2-4: cache key is active before .git/reftable, becomes null once .git/reftable exists, and new commits still read live!
		const cacheKeyBeforeReftable = computeGitHeadCacheKeyForRepo(box.repoRoot);
		assert.ok(
			cacheKeyBeforeReftable?.includes("alias-chain"),
			"fingerprint cache must be active for chained symbolic ref prior to reftable",
		);
		fs.mkdirSync(path.join(box.repoRoot, ".git/reftable"), { recursive: true });
		assert.equal(
			computeGitHeadCacheKeyForRepo(box.repoRoot),
			null,
			"presence of .git/reftable MUST return null to bypass fingerprint cache",
		);
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 4;\n",
		);
		gitExec(box.repoRoot, ["add", "src/config/siteConfig.ts"]);
		gitExec(box.repoRoot, ["commit", "-m", "commit under reftable bypass"]);
		const headUnderReftable = chainedGit.getHeadCommit();
		assert.ok(headUnderReftable && headUnderReftable !== headAfter);

		// Cyclic symbolic ref MUST return null without hanging
		fs.rmSync(path.join(box.repoRoot, ".git/reftable"), {
			recursive: true,
			force: true,
		});
		writeText(
			path.join(box.repoRoot, ".git/refs/heads/cyc-a"),
			"ref: refs/heads/cyc-b\n",
		);
		writeText(
			path.join(box.repoRoot, ".git/refs/heads/cyc-b"),
			"ref: refs/heads/cyc-a\n",
		);
		writeText(path.join(box.repoRoot, ".git/HEAD"), "ref: refs/heads/cyc-a\n");
		assert.equal(computeGitHeadCacheKeyForRepo(box.repoRoot), null);
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A P1-3 + K02: acquireOperationLock never moves/deletes existing locks; recoverStaleOperationLock enforces exclusive verified reclaim and atomic publish", () => {
	const box = createDualSandbox();
	try {
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const lockPath = path.join(box.repoRoot, ".temp-content-sync/op.lock");

		// 1. 0-byte lock file -> strict fail-closed with lockState="corrupt" & exact corruptSha256 without deleting op.lock
		writeText(lockPath, "");
		const emptyLockRes = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(emptyLockRes.ok, false);
		if (!emptyLockRes.ok) {
			assert.equal(emptyLockRes.reason, "operation-locked");
			assert.equal(emptyLockRes.lockState, "corrupt");
			assert.equal(emptyLockRes.corruptSha256, sha256Text(""));
		}
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), "");

		// 2. Half-written JSON lock file -> strict fail-closed with lockState="corrupt" without deleting op.lock
		writeText(lockPath, '{"pid": 123, "tok');
		const halfLockRes = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(halfLockRes.ok, false);
		if (!halfLockRes.ok) {
			assert.equal(halfLockRes.lockState, "corrupt");
			assert.equal(halfLockRes.corruptSha256, sha256Text('{"pid": 123, "tok'));
		}
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), '{"pid": 123, "tok');

		// 3. Dead lock -> acquireOperationLock NEVER renames or deletes op.lock; returns lockState="stale" + staleLock
		const deadChild = spawnSync(process.execPath, ["-e", ""]);
		assert.ok(deadChild.pid && deadChild.pid > 0);
		const deadPayload1 = JSON.stringify({
			pid: deadChild.pid,
			token: "dead-tok-1",
			startedAt: new Date(0).toISOString(),
		});
		writeText(lockPath, deadPayload1);
		const staleAcquireRes = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(staleAcquireRes.ok, false);
		if (!staleAcquireRes.ok) {
			assert.equal(staleAcquireRes.reason, "operation-locked");
			assert.equal(staleAcquireRes.lockState, "stale");
			assert.equal(staleAcquireRes.staleLock?.pid, deadChild.pid);
			assert.equal(staleAcquireRes.staleLock?.token, "dead-tok-1");
		}
		assert.equal(
			fs.readFileSync(lockPath, "utf8"),
			deadPayload1,
			"acquireOperationLock must never move or delete stale op.lock",
		);

		// 4. Reclaim race: if op.lock is replaced out-of-band by 0-byte or live PID before unlink -> recoverStaleOperationLock fails closed and preserves op.lock!
		const raceEmptyRecover = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadChild.pid,
				expectedToken: "dead-tok-1",
			},
			{
				beforeUnlinkTargetLockImpl() {
					fs.writeFileSync(lockPath, "", "utf8");
				},
			},
		);
		assert.equal(raceEmptyRecover.ok, false);
		if (!raceEmptyRecover.ok) {
			assert.equal(raceEmptyRecover.reason, "lock-mismatch");
			assert.equal(raceEmptyRecover.currentLockState, "corrupt");
		}
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), "");

		const livePayload = JSON.stringify({
			pid: process.pid,
			token: "live-contender-token",
			startedAt: new Date().toISOString(),
		});
		writeText(
			lockPath,
			JSON.stringify({
				pid: deadChild.pid,
				token: "dead-tok-2",
				startedAt: new Date(0).toISOString(),
			}),
		);
		const raceLiveRecover = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadChild.pid,
				expectedToken: "dead-tok-2",
			},
			{
				beforeUnlinkTargetLockImpl() {
					fs.writeFileSync(lockPath, livePayload, "utf8");
				},
			},
		);
		assert.equal(raceLiveRecover.ok, false);
		if (!raceLiveRecover.ok) {
			assert.equal(raceLiveRecover.reason, "lock-active");
		}
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), livePayload);

		// 5. Atomic lock publish fallback (linkSync throws EPERM -> openSync("wx")) acquires and releases cleanly
		fs.unlinkSync(lockPath);
		const fallbackAcquire = acquireOperationLock(box.repoRoot, manifestPath, {
			linkSyncImpl() {
				throw Object.assign(new Error("EPERM"), { code: "EPERM" });
			},
		});
		assert.equal(fallbackAcquire.ok, true);
		if (fallbackAcquire.ok) {
			const onDisk = JSON.parse(fs.readFileSync(lockPath, "utf8")) as {
				pid: number;
				token: string;
			};
			assert.equal(onDisk.pid, process.pid);
			assert.ok(onDisk.token.length >= 16);
			fallbackAcquire.release();
			assert.equal(fs.existsSync(lockPath), false);
		}
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A P1-4 + P2-1 + P2-3: zero-disk-write unchanged sync re-verifies source (detects mid-sync drift), accepts symlink/junction content root, and returns structured file-locked on manifest EBUSY", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/a.ts": "export const a = 1;\n",
			"src/config/b.ts": "export const b = 1;\n",
		});
		writeText(
			path.join(box.contentDir, "config/a.ts"),
			"export const a = 10;\n",
		);
		writeText(
			path.join(box.contentDir, "config/b.ts"),
			"export const b = 10;\n",
		);

		// Run 1: initial sync
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// Remove .temp-content-sync/stage/ so we can prove Run 2 creates ZERO stage writes for unchanged files!
		const stageDir = path.join(box.repoRoot, ".temp-content-sync/stage");
		fs.rmSync(stageDir, { recursive: true, force: true });
		assert.equal(fs.existsSync(stageDir), false);

		// P1-4 (a): Run 2 with unchanged files -> zero .stage writes & skippedIdenticalCount === 2
		const run2 = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(run2.ok, true);
		assert.equal(run2.copiedCount, 0);
		assert.equal(run2.skippedIdenticalCount, 2);
		assert.equal(
			fs.existsSync(stageDir),
			false,
			"unchanged sync must NOT write .stage files to .temp-content-sync/stage/",
		);

		// P1-4 (b): Fast read-only path (NO copyFileImpl!) STILL detects source drift after precheck!
		let stagedCalls = 0;
		const driftDuringFastPathGit: GitRepoAdapter = {
			...fake.adapter,
			getStagedFiles() {
				stagedCalls += 1;
				// Call 1 = precheck; Call 2 = Step 7 item a.ts -> mutate source b.ts before Step 7 checks b.ts!
				if (stagedCalls === 2) {
					writeText(
						path.join(box.contentDir, "config/b.ts"),
						"export const b = 999_drifted_in_fast_path;\n",
					);
				}
				return fake.adapter.getStagedFiles();
			},
		};
		const run3Drift = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: driftDuringFastPathGit,
			silent: true,
		});
		assert.equal(run3Drift.ok, false);
		assert.equal(run3Drift.reason, "conflicts");
		assert.equal(
			run3Drift.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "source-changed-during-sync",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 10;\n",
			"target b.ts must remain untouched when source b.ts drifts in fast path",
		);
		assert.equal(fs.existsSync(stageDir), false);

		// Stabilize sync again
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// P2-1: resolveConfiguredContentSource allows symlink / NTFS junction top-level content repo root
		const junctionContentPath = path.join(box.root, "mounted-content-link");
		fs.symlinkSync(
			box.contentDir,
			junctionContentPath,
			process.platform === "win32" ? "junction" : "dir",
		);
		const junctionResolved = resolveConfiguredContentSource(
			box.repoRoot,
			junctionContentPath,
		);
		assert.equal(junctionResolved.status, "env");
		assert.equal(
			junctionResolved.contentDir,
			path.resolve(junctionContentPath),
		);

		// P2-3: syncContentWorkspace pre-write WAL EBUSY & final committed manifest EBUSY both return structured file-locked (never uncaught throw)
		writeText(
			path.join(box.contentDir, "config/a.ts"),
			"export const a = 20;\n",
		);
		const preWalBusy = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			writeManifestImpl() {
				throw Object.assign(new Error("EBUSY: manifest locked pre-write"), {
					code: "EBUSY",
				});
			},
		});
		assert.equal(preWalBusy.ok, false);
		assert.equal(preWalBusy.reason, "io-error");
		assert.equal(preWalBusy.conflicts[0]?.reason, "file-locked");
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/a.ts"), "utf8"),
			"export const a = 10;\n",
			"pre-write WAL lock failure must not touch worktree files",
		);

		let writeCalls = 0;
		const finalCommitBusy = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			writeManifestImpl(mp, m) {
				writeCalls += 1;
				if (writeCalls === 2) {
					throw Object.assign(
						new Error("EBUSY: manifest locked on committed write"),
						{ code: "EBUSY" },
					);
				}
				writeManifestAtomic(mp, m);
			},
		});
		assert.equal(finalCommitBusy.ok, false);
		assert.equal(finalCommitBusy.reason, "io-error");
		assert.equal(finalCommitBusy.conflicts[0]?.reason, "file-locked");
		// Retry sync cleanly after transient final-commit EBUSY -> reconciles & commits cleanly!
		const retryAfterFinalBusy = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(retryAfterFinalBusy.ok, true);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/a.ts"), "utf8"),
			"export const a = 20;\n",
		);
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A-R2 P1-1: valid-HEAD git failure throws strictly fail-closed (never fabricates empty modified/untracked sets)", () => {
	const box = createDualSandbox();
	try {
		const gitExec = (cwd: string, args: string[]) =>
			execFileSync("git", args, { cwd, encoding: "utf8" });
		gitExec(box.repoRoot, ["init"]);
		gitExec(box.repoRoot, ["config", "user.email", "test@example.com"]);
		gitExec(box.repoRoot, ["config", "user.name", "Test User"]);
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 100;\n",
		);
		gitExec(box.repoRoot, ["add", "."]);
		gitExec(box.repoRoot, ["commit", "-m", "init"]);

		// User has uncommitted dirty tracked edit & content repo has a different version
		writeText(
			path.join(box.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 777; // user dirty edit\n",
		);
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 999; // content overwrite\n",
		);

		const realGit = createGitRepoAdapter(box.repoRoot);
		assert.ok(realGit.getHeadCommit(), "valid HEAD commit must exist");

		// Corrupt .git/index so real git diff / ls-files genuinely fail while HEAD remains valid!
		fs.writeFileSync(
			path.join(box.repoRoot, ".git/index"),
			"CORRUPT_INDEX_SIGNATURE",
		);

		assert.throws(
			() => realGit.getWorktreeModifiedFiles(),
			"valid-HEAD getWorktreeModifiedFiles must throw on git failure, never return empty Set",
		);
		assert.throws(
			() => realGit.getUntrackedNonIgnoredFiles?.(),
			"valid-HEAD getUntrackedNonIgnoredFiles must throw on git failure, never return empty Set",
		);

		// syncContentWorkspace MUST fail closed (throw) without overwriting user's dirty edit and release op.lock!
		assert.throws(() =>
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: realGit,
				silent: true,
			}),
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 777; // user dirty edit\n",
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, ".temp-content-sync/op.lock")),
			false,
		);

		// recordSkippedNoSourceLifecycle MUST fail closed (throw) without creating skipped-no-source manifest and release op.lock!
		assert.throws(() =>
			recordSkippedNoSourceLifecycle({
				repoRoot: box.repoRoot,
				git: realGit,
			}),
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH)),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, ".temp-content-sync/op.lock")),
			false,
		);
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A-R2 P1-2 + P2-1: Case B write-before-cleanup retains preimage on manifest EBUSY and blocks retry; returnCapturedPreimage handles ECONCURRENT_MODIFIED", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/b.ts": "export const b = 1;\n",
		});
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const preRel = ".temp-content-sync/preimages/case-b-ebusy.pre";
		const preFull = path.join(box.repoRoot, preRel);

		writeText(
			path.join(box.repoRoot, "src/config/b.ts"),
			"export const b = 2;\n",
		);
		writeText(preFull, "export const b = 888; // external preimage\n");
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 1,
			operation: "sync",
			updatedAt: new Date().toISOString(),
			baselineHead: "head-commit-aaa111",
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {},
			pendingOps: [
				{
					relPath: "src/config/b.ts",
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const b = 1;\n"),
					targetSha256: sha256Text("export const b = 2;\n"),
					preimageRelPath: preRel,
				},
			],
			createdDirs: [],
		});

		const throwBusyManifest = () => {
			throw Object.assign(new Error("EBUSY: manifest write blocked"), {
				code: "EBUSY",
			});
		};

		// 1. First syncContentWorkspace with EBUSY on manifest persist MUST return structured file-locked (NOT swallow error!) and keep preFull intact!
		const syncBusy = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
			writeManifestImpl: throwBusyManifest,
		});
		assert.equal(syncBusy.ok, false);
		assert.equal(syncBusy.reason, "io-error");
		assert.equal(syncBusy.conflicts[0]?.reason, "file-locked");
		assert.equal(
			fs.existsSync(preFull),
			true,
			"original preimageFull MUST remain on disk when manifest persistence fails",
		);

		// 2. First resetContentWorkspace with EBUSY on manifest persist MUST return structured file-locked and keep preFull intact!
		const resetBusy = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
			writeManifestImpl: throwBusyManifest,
		});
		assert.equal(resetBusy.ok, false);
		assert.equal(resetBusy.reason, "io-error");
		assert.equal(resetBusy.conflicts[0]?.reason, "file-locked");
		assert.equal(
			fs.existsSync(preFull),
			true,
			"original preimageFull MUST remain on disk when reset manifest write fails",
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 2;\n",
		);

		// 3. EBUSY cleared -> second resetContentWorkspace MUST NOT fall into Case C and overwrite b.ts!
		const resetAfterBusy = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetAfterBusy.ok, false);
		assert.equal(resetAfterBusy.reason, "conflicts");
		assert.equal(
			resetAfterBusy.conflicts.some(
				(c) =>
					c.relPath === "src/config/b.ts" &&
					c.reason === "in-progress-mismatch",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 2;\n",
			"retry reset after EBUSY must never slip into Case C and overwrite b.ts",
		);
		const persisted = readMaterializationManifest(manifestPath);
		assert.ok(
			persisted?.pendingOps?.[0]?.conflictBackupRelPath?.includes("conflicts/"),
		);
		assert.equal(
			fs.existsSync(preFull),
			false,
			"preimageFull is safely cleaned ONLY after conflictBackupRelPath persisted to manifest",
		);

		// 4. P2-1: returnCapturedPreimage handles ECONCURRENT_MODIFIED by copying preimage to conflicts/ while keeping external destFile intact!
		const preForReturn = path.join(box.root, "captured-return.pre");
		const destForReturn = path.join(box.repoRoot, "src/config/returned.ts");
		const conflictsDir = path.join(
			box.repoRoot,
			".temp-content-sync/conflicts",
		);
		writeText(preForReturn, "export const c = 'CAPTURED_USER_EDIT';\n");
		const isolatedHash = sha256File(preForReturn);
		const ret = returnCapturedPreimage(
			preForReturn,
			destForReturn,
			isolatedHash,
			conflictsDir,
			"src/config/returned.ts",
			{
				linkSyncImpl() {
					throw Object.assign(new Error("EPERM"), { code: "EPERM" });
				},
				afterFallbackCloseImpl(d) {
					writeText(d, "export const c = 'EXTERNAL_EVEN_NEWER';\n");
				},
			},
		);
		assert.equal(ret.returnedToDest, false);
		assert.ok(ret.conflictBackupPath && fs.existsSync(ret.conflictBackupPath));
		assert.equal(
			fs.readFileSync(ret.conflictBackupPath, "utf8"),
			"export const c = 'CAPTURED_USER_EDIT';\n",
		);
		assert.equal(
			fs.readFileSync(destForReturn, "utf8"),
			"export const c = 'EXTERNAL_EVEN_NEWER';\n",
			"destFile must remain untouched on ECONCURRENT_MODIFIED",
		);
		assert.equal(ret.pendingPreimageCleanupPath, preForReturn);
		assert.equal(fs.existsSync(preForReturn), true);
	} finally {
		box.cleanup();
	}
});

test("R-C03-B1A-R2 P2-2: hasSymlinkSegment blocks internal intermediate directory symlink/junction traversal in sync, watcher, and reset", () => {
	const box = createDualSandbox();
	try {
		const outsideDir = path.join(box.root, "outside-secret-dir");
		const outsideSecret = path.join(outsideDir, "secret.ts");
		writeText(outsideSecret, "export const secret = 'DO_NOT_TOUCH';\n");

		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 1;\n",
		});

		// Create internal intermediate directory junction/symlink inside repoRoot: src/config/linked -> outsideDir
		const linkedDestSubdir = path.join(box.repoRoot, "src/config/linked");
		fs.symlinkSync(
			outsideDir,
			linkedDestSubdir,
			process.platform === "win32" ? "junction" : "dir",
		);
		assert.equal(
			hasSymlinkSegment(box.repoRoot, path.join(linkedDestSubdir, "secret.ts")),
			true,
		);

		writeText(
			path.join(box.contentDir, "config/linked/secret.ts"),
			"export const secret = 'OVERWRITTEN_VIA_SYMLINK';\n",
		);

		// 1. syncContentWorkspace MUST reject intermediate symlink segment and NEVER touch outsideSecret!
		const syncRes = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncRes.ok, false);
		assert.equal(
			syncRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/linked/secret.ts" &&
					c.reason === "symlink-not-supported",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(outsideSecret, "utf8"),
			"export const secret = 'DO_NOT_TOUCH';\n",
		);

		// 2. Establish valid active manifest, then verify applySinglePathWatcherEvent rejects internal intermediate symlink in BOTH dest and source!
		fs.rmSync(path.join(box.contentDir, "config/linked"), {
			recursive: true,
			force: true,
		});
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 2;\n",
		);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// Watcher dest intermediate symlink
		writeText(
			path.join(box.contentDir, "config/linked/secret.ts"),
			"export const secret = 'WATCHER_OVERWRITE';\n",
		);
		const watchDestSym = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box.contentDir, "config/linked/secret.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(watchDestSym.ok, false);
		assert.equal(watchDestSym.reason, "symlink-not-supported");
		assert.equal(
			fs.readFileSync(outsideSecret, "utf8"),
			"export const secret = 'DO_NOT_TOUCH';\n",
		);

		// Watcher source intermediate symlink: contentDir/config/src-linked -> outsideDir
		const linkedSrcSubdir = path.join(box.contentDir, "config/src-linked");
		fs.symlinkSync(
			outsideDir,
			linkedSrcSubdir,
			process.platform === "win32" ? "junction" : "dir",
		);
		const watchSrcSym = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(linkedSrcSubdir, "secret.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(watchSrcSym.ok, false);
		assert.equal(watchSrcSym.reason, "symlink-not-supported");

		// 3. resetContentWorkspace MUST block when managed path's intermediate directory was replaced by a symlink/junction!
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const currentM = readMaterializationManifest(manifestPath);
		assert.ok(currentM);
		writeManifestAtomic(manifestPath, {
			...currentM,
			entries: {
				...currentM.entries,
				"src/config/linked/secret.ts": {
					relPath: "src/config/linked/secret.ts",
					origin: "created",
					materializedSha256: sha256Text(
						"export const secret = 'DO_NOT_TOUCH';\n",
					),
				},
			},
		});
		const resetSym = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetSym.ok, false);
		assert.equal(
			resetSym.conflicts.some(
				(c) =>
					c.relPath === "src/config/linked/secret.ts" &&
					c.reason === "modified-since-sync",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(outsideSecret, "utf8"),
			"export const secret = 'DO_NOT_TOUCH';\n",
			"reset must never delete files outside repoRoot through an intermediate directory junction/symlink",
		);
	} finally {
		box.cleanup();
	}
});

test("Batch 1b (F02): rejects all dev API writes with 409 when unbound or in-progress while keeping GET wallpaper-hue-presets read-only fallback", async () => {
	const box = createDualSandbox();
	try {
		const friendsTpl =
			"export const friendsConfig: FriendLink[] = [\n\t{ title: 'Demo', siteurl: 'https://demo.example' },\n];\n";
		const wpTpl =
			'export const backgroundWallpaper = {\n\tmode: "fullscreen",\n\twallpaperHuePresets: {\n\t\t"demo.webp": 180,\n\t},\n};\n';
		const chatTpl =
			"export const chatConfig = {\n\twallpapers: {\n\t\tdefaultOpacity: 0.2,\n\t\tdefaults: { left: '', center: '', right: '', input: '' },\n\t\titems: [],\n\t},\n};\n";

		writeText(
			path.join(box.repoRoot, "src/config/friendsConfig.ts"),
			friendsTpl,
		);
		writeText(
			path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(path.join(box.repoRoot, "src/config/chatConfig.ts"), chatTpl);

		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/friendsConfig.ts": friendsTpl,
			"src/config/backgroundWallpaper.ts": wpTpl,
			"src/config/chatConfig.ts": chatTpl,
		});

		// 1. No content source at all -> GET reads main template read-only; ALL 4 writes return 409 and never touch main repo templates
		const noSourceBridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: path.join(
				path.dirname(box.repoRoot),
				"missing-content-source",
			),
			git: fake.adapter,
		});
		const readRes = noSourceBridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readRes.ok, true);
		if (readRes.ok) {
			assert.equal(readRes.source, "main-template-readonly");
			assert.deepEqual(readRes.presets, { "demo.webp": 180 });
		}

		const addNoSrc = await noSourceBridge.addFriendToContentSource({
			title: "New Friend",
			siteurl: "https://new.example",
		});
		assert.equal(addNoSrc.ok, false);
		assert.equal(addNoSrc.status, 409);

		const saveHueNoSrc =
			await noSourceBridge.saveWallpaperHuePresetsToContentSource(
				{
					"demo.webp": 240,
				},
				{ baseVersion: "v-no-source" },
			);
		assert.equal(saveHueNoSrc.ok, false);
		assert.equal(saveHueNoSrc.status, 409);

		const uploadNoSrc = await noSourceBridge.uploadChatWallpaperToContentSource(
			{
				slot: "center",
				name: "bg",
				dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			},
		);
		assert.equal(uploadNoSrc.ok, false);
		assert.equal(uploadNoSrc.status, 409);

		const saveChatNoSrc =
			await noSourceBridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.3,
					defaults: {},
					items: [],
				},
				{ baseVersion: "v-no-source" },
			);
		assert.equal(saveChatNoSrc.ok, false);
		assert.equal(saveChatNoSrc.status, 409);

		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/friendsConfig.ts"),
				"utf8",
			),
			friendsTpl,
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
				"utf8",
			),
			wpTpl,
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/chatConfig.ts"),
				"utf8",
			),
			chatTpl,
		);
		assert.equal(
			fs.existsSync(
				path.join(box.repoRoot, "src/constants/friends-audit.json"),
			),
			false,
		);

		// 2. Content source exists but manifest is in-progress -> still returns 409 with recovery guidance
		writeText(path.join(box.contentDir, "config/friendsConfig.ts"), friendsTpl);
		writeManifestAtomic(path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH), {
			version: 2,
			status: "in-progress",
			operation: "sync",
			updatedAt: new Date().toISOString(),
			baselineHead: fake.adapter.getHeadCommit(),
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {},
			createdDirs: [],
		});
		const inProgressBridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
		});
		const inProgRes = await inProgressBridge.addFriendToContentSource({
			title: "Blocked Friend",
			siteurl: "https://blocked.example",
		});
		assert.equal(inProgRes.ok, false);
		assert.equal(inProgRes.status, 409);
		if (!inProgRes.ok) {
			assert.equal(inProgRes.reason, "manifest-in-progress");
		}
	} finally {
		box.cleanup();
	}
});

test("Batch 1b (F02): routes dev API writes atomically through bound content repo -> applySinglePathWatcherEvent, deduplicates delayed watcher reload, and rejects dirty shadow", async () => {
	const box = createDualSandbox();
	try {
		const friendsTpl =
			"export const friendsConfig: FriendLink[] = [\n\t{ title: 'Tpl', siteurl: 'https://tpl.example' },\n];\n";
		const friendsContent =
			"export const friendsConfig: FriendLink[] = [\n\t{ title: 'Private', siteurl: 'https://priv.example' },\n];\n";
		const wpTpl =
			'export const backgroundWallpaper = {\n\tmode: "fullscreen",\n\twallpaperHuePresets: {\n\t\t"tpl.webp": 100,\n\t},\n};\n';
		const wpContent =
			'export const backgroundWallpaper = {\n\tmode: "fullscreen",\n\twallpaperHuePresets: {\n\t\t"priv.webp": 120,\n\t},\n};\n';
		const chatTpl =
			"export const chatConfig = {\n\twallpapers: {\n\t\tdefaultOpacity: 0.2,\n\t\tdefaults: { left: '', center: '', right: '', input: '' },\n\t\titems: [],\n\t},\n};\n";
		const chatContent =
			"export const chatConfig = {\n\twallpapers: {\n\t\tdefaultOpacity: 0.25,\n\t\tdefaults: { left: '', center: '', right: '', input: '' },\n\t\titems: [],\n\t},\n};\n";

		writeText(
			path.join(box.repoRoot, "src/config/friendsConfig.ts"),
			friendsTpl,
		);
		writeText(
			path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(path.join(box.repoRoot, "src/config/chatConfig.ts"), chatTpl);

		writeText(
			path.join(box.contentDir, "config/friendsConfig.ts"),
			friendsContent,
		);
		writeText(
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
			wpContent,
		);
		writeText(path.join(box.contentDir, "config/chatConfig.ts"), chatContent);

		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/friendsConfig.ts": friendsTpl,
			"src/config/backgroundWallpaper.ts": wpTpl,
			"src/config/chatConfig.ts": chatTpl,
		});

		const syncInit = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncInit.ok, true);

		const reloadEvents: string[] = [];
		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			onConfigReload: (destPath) => reloadEvents.push(destPath),
		});

		// 1. addFriend writes content repo once, syncs main repo via manifest, updates audit JSON, and deduplicates subsequent watcher event
		const addRes = await bridge.addFriendToContentSource({
			title: "Alice Blog",
			siteurl: "https://alice.example",
			desc: "Notes",
		});
		assert.equal(addRes.ok, true);
		assert.equal(reloadEvents.length, 1);
		const aliceConfigText = fs.readFileSync(
			path.join(box.contentDir, "config/friendsConfig.ts"),
			"utf8",
		);
		assert.equal(aliceConfigText.includes("https://alice.example"), true);
		assert.match(aliceConfigText, /addedAt:\s*"\d{4}-\d{2}-\d{2} \d{2}:\d{2}"/);
		assert.equal(
			fs
				.readFileSync(
					path.join(box.repoRoot, "src/config/friendsConfig.ts"),
					"utf8",
				)
				.includes("https://alice.example"),
			true,
		);
		assert.equal(
			fs.existsSync(
				path.join(box.repoRoot, "src/constants/friends-audit.json"),
			),
			true,
		);

		const watcher = bridge.createManagedContentWatcherHandler({
			contentDir: box.contentDir,
			onConfigReload: (destPath) => reloadEvents.push(destPath),
		});
		const dedupRes = await watcher.processEventNow(
			"change",
			path.join(box.contentDir, "config/friendsConfig.ts"),
		);
		assert.equal(dedupRes?.ok, true);
		assert.equal(dedupRes?.action, "skipped-identical");
		assert.equal(
			reloadEvents.length,
			1,
			"recent-sync dedup must prevent duplicate full-reload after dev API write",
		);

		// 2. saveWallpaperHuePresets merges presets & syncs manifest
		const readHueInit = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readHueInit.ok, true);
		const saveHue = await bridge.saveWallpaperHuePresetsToContentSource(
			{
				"new-bg.webp": 215,
			},
			{ baseVersion: readHueInit.ok ? readHueInit.version : "" },
		);
		assert.equal(saveHue.ok, true);
		const readHue = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readHue.ok, true);
		if (readHue.ok) {
			assert.equal(readHue.source, "content-repo");
			assert.deepEqual(readHue.presets, {
				"priv.webp": 120,
				"new-bg.webp": 215,
			});
		}

		// 3. Dirty shadow in main repo -> saveChatWallpapersConfig rejects 409 BEFORE touching content repo!
		const readChatInit = bridge.readChatWallpapersFromContentSource();
		assert.equal(readChatInit.ok, true);
		const mainChatPath = path.join(box.repoRoot, "src/config/chatConfig.ts");
		const dirtyChat = `${chatContent}// local user edit\n`;
		writeText(mainChatPath, dirtyChat);
		const dirtySave = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.5,
				defaults: { center: "c1" },
				items: [
					{
						id: "c1",
						slot: "center",
						name: "Center",
						src: "/wallpapers/chat/center/c1.webp",
						mode: "wallpaper",
						fit: "cover",
						opacity: 0.5,
						scale: 1,
						offsetX: 0,
						offsetY: 0,
						blurEnabled: false,
						blur: 0,
					},
				],
			},
			{ baseVersion: readChatInit.ok ? readChatInit.version : "" },
		);
		assert.equal(dirtySave.ok, false);
		assert.equal(dirtySave.status, 409);
		assert.equal(fs.readFileSync(mainChatPath, "utf8"), dirtyChat);
		assert.equal(
			fs.readFileSync(
				path.join(box.contentDir, "config/chatConfig.ts"),
				"utf8",
			),
			chatContent,
			"rejected dirty-shadow write must NOT mutate content repo source",
		);

		// Restore clean shadow -> saveChatWallpapersConfig succeeds & subsequent resetContentWorkspace restores main repo to HEAD cleanly!
		writeText(mainChatPath, chatContent);
		const cleanSave = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.35,
				defaults: { center: "c1" },
				items: [
					{
						id: "c1",
						slot: "center",
						name: "Center",
						src: "/wallpapers/chat/center/c1.webp",
						mode: "wallpaper",
						fit: "cover",
						opacity: 0.35,
						scale: 1,
						offsetX: 0,
						offsetY: 0,
						blurEnabled: false,
						blur: 0,
					},
				],
			},
			{ baseVersion: readChatInit.ok ? readChatInit.version : "" },
		);
		assert.equal(cleanSave.ok, true);

		const resetRes = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetRes.ok, true);
		assert.equal(fs.readFileSync(mainChatPath, "utf8"), chatTpl);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/friendsConfig.ts"),
				"utf8",
			),
			friendsTpl,
		);
		watcher.dispose();
	} finally {
		box.cleanup();
	}
});

test("Batch 1b (F02 + C-4): chat wallpaper upload uses SYNC_TEMP_PREFIX temp files, serializes concurrent ops cleanly, and resets created files via manifest", async () => {
	const box = createDualSandbox();
	try {
		const wpTpl =
			'export const backgroundWallpaper = {\n\tmode: "fullscreen",\n\twallpaperHuePresets: {\n\t\t"a.webp": 100,\n\t},\n};\n';
		writeText(
			path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(path.join(box.contentDir, "content/posts/hello.md"), "# Hello\n");

		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/backgroundWallpaper.ts": wpTpl,
		});
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
		});
		const watcher = bridge.createManagedContentWatcherHandler({
			contentDir: box.contentDir,
		});

		const observedTempPaths: string[] = [];
		const encoder = {
			async encodeMain(
				_buf: Buffer,
				_slot: "left" | "center" | "right" | "input",
				outTempPath: string,
			) {
				observedTempPaths.push(outTempPath);
				assert.equal(
					path.basename(outTempPath).startsWith(SYNC_TEMP_PREFIX),
					true,
					"main temp file must use SYNC_TEMP_PREFIX (C-4)",
				);
				assert.equal(
					isIgnoredSystemFile(path.relative(box.contentDir, outTempPath)),
					true,
				);
				assert.equal(
					await watcher.processEventNow("add", outTempPath),
					null,
					"watcher must ignore SYNC_TEMP_PREFIX temp files (C-4)",
				);
				await new Promise((r) => setTimeout(r, 15));
				fs.writeFileSync(outTempPath, Buffer.from("FAKE-WEBP-MAIN"));
			},
			async encodeThumb(_buf: Buffer, outTempPath: string) {
				observedTempPaths.push(outTempPath);
				assert.equal(
					path.basename(outTempPath).startsWith(SYNC_TEMP_PREFIX),
					true,
					"thumb temp file must use SYNC_TEMP_PREFIX (C-4)",
				);
				fs.writeFileSync(outTempPath, Buffer.from("FAKE-WEBP-THUMB"));
			},
		};

		// Fire upload + hue save + content watcher concurrently -> in-process serial queue prevents op.lock collisions
		writeText(
			path.join(box.contentDir, "content/posts/hello.md"),
			"# Hello v2\n",
		);
		const readHueSerial = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readHueSerial.ok, true);
		const [uploadRes, hueRes, watchRes] = await Promise.all([
			bridge.uploadChatWallpaperToContentSource({
				slot: "center",
				name: "Summer Sky.png",
				dataUrl: "data:image/png;base64,iVBORw0KGgo=",
				encoder,
			}),
			bridge.saveWallpaperHuePresetsToContentSource(
				{ "a.webp": 210 },
				{ baseVersion: readHueSerial.ok ? readHueSerial.version : "" },
			),
			watcher.processEventNow(
				"change",
				path.join(box.contentDir, "content/posts/hello.md"),
			),
		]);

		assert.equal(uploadRes.ok, true);
		assert.equal(hueRes.ok, true);
		assert.equal(watchRes?.ok, true);
		assert.equal(observedTempPaths.length, 2);

		if (uploadRes.ok) {
			const mainRel = `public${uploadRes.item.src}`;
			const thumbRel = `public${uploadRes.item.thumbSrc}`;
			assert.equal(fs.existsSync(path.join(box.repoRoot, mainRel)), true);
			assert.equal(fs.existsSync(path.join(box.repoRoot, thumbRel)), true);
			const manifest = readMaterializationManifest(
				path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH),
			);
			assert.equal(manifest?.entries[mainRel]?.origin, "created");
			assert.equal(manifest?.entries[thumbRel]?.origin, "created");

			// Reset cleanly removes newly uploaded managed files from main repo while keeping content repo intact
			assert.equal(
				resetContentWorkspace({
					repoRoot: box.repoRoot,
					git: fake.adapter,
					silent: true,
				}).ok,
				true,
			);
			assert.equal(fs.existsSync(path.join(box.repoRoot, mainRel)), false);
			assert.equal(fs.existsSync(path.join(box.repoRoot, thumbRel)), false);
			assert.equal(fs.existsSync(path.join(box.contentDir, mainRel)), true);
			assert.equal(fs.existsSync(path.join(box.contentDir, thumbRel)), true);
		}
		watcher.dispose();
	} finally {
		box.cleanup();
	}
});

test("Batch 1b (F02 + C-4): watcher blocks bare-root unlink wipe, reloads only src/config/*, resolves tsx/cli cleanly, and astro.config.mjs has zero bare copy/rmSync/npx", async () => {
	const box = createDualSandbox();
	try {
		writeText(path.join(box.contentDir, "content/posts/p1.md"), "# P1\n");
		const fake = createFakeGitFixture(box.repoRoot, {});
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		const reloads: string[] = [];
		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
		});
		const watcher = bridge.createManagedContentWatcherHandler({
			contentDir: box.contentDir,
			onConfigReload: (p) => reloads.push(p),
		});

		// Bare root unlink ("content", "config", "public") MUST be ignored and never wipe subdirectories
		assert.equal(
			await watcher.processEventNow(
				"unlink",
				path.join(box.contentDir, "content"),
			),
			null,
		);
		assert.equal(
			await watcher.processEventNow(
				"unlink",
				path.join(box.contentDir, "config"),
			),
			null,
		);
		assert.equal(
			await watcher.processEventNow(
				"unlink",
				path.join(box.contentDir, "public"),
			),
			null,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/content/posts/p1.md")),
			true,
		);

		// Content change syncs without triggering config full-reload
		writeText(path.join(box.contentDir, "content/posts/p1.md"), "# P1 edit\n");
		const mdRes = await watcher.processEventNow(
			"change",
			path.join(box.contentDir, "content/posts/p1.md"),
		);
		assert.equal(mdRes?.ok, true);
		assert.equal(reloads.length, 0);
		watcher.dispose();

		// C-4: tsx/cli resolves to real file & astro.config.mjs has zero bare copyFileSync/rmSync/npx
		const tsxCliPath = resolveTsxCliPath();
		assert.equal(fs.existsSync(tsxCliPath), true);

		const astroCfg = fs.readFileSync(
			path.join(process.cwd(), "astro.config.mjs"),
			"utf8",
		);
		assert.equal(astroCfg.includes("devContentBridge"), true);
		assert.equal(astroCfg.includes("runFriendsReciprocalScript"), true);
		assert.equal(astroCfg.includes("copyFileSync"), false);
		assert.equal(astroCfg.includes("rmSync"), false);
		assert.equal(astroCfg.includes("npx tsx"), false);
		assert.equal(astroCfg.includes("../lengxiqwq-site-content/config/"), false);
		assert.equal(
			astroCfg.includes("if (!fullResult.ok)"),
			true,
			"run-full-check must return HTTP 500 when runFriendsReciprocalScript fails (R-C03-B1B P1-3)",
		);
		assert.equal(
			astroCfg.includes("siteurl.trim()"),
			true,
			"probe-single must trim whitespace-only siteurl (R-C03-B1B P2-2)",
		);
	} finally {
		box.cleanup();
	}
});

test("Batch 1b R2 (R-C03-B1B P1-1 ~ P1-4 & P2-1): prevents Node unhandledRejection on git throw, guards $& replace expansion, rolls back upload rename2, handles TTL edits & deleted-preset", async () => {
	const box = createDualSandbox();
	try {
		const wpTpl =
			'export const backgroundWallpaper = {\n\tmode: "fullscreen",\n\twallpaperHuePresets: {\n\t\t"a.webp": 100,\n\t},\n};\n';
		const chatTpl =
			"export const chatConfig = {\n\twallpapers: {\n\t\tdefaultOpacity: 0.2,\n\t\tdefaults: { left: '', center: '', right: '', input: '' },\n\t\titems: [],\n\t},\n};\n";
		writeText(
			path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(path.join(box.repoRoot, "src/config/chatConfig.ts"), chatTpl);
		writeText(
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(path.join(box.contentDir, "config/chatConfig.ts"), chatTpl);
		writeText(path.join(box.contentDir, "content/posts/note.md"), "# Note 1\n");

		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/backgroundWallpaper.ts": wpTpl,
			"src/config/chatConfig.ts": chatTpl,
		});
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// 1. P1-2: $& / $' / $$ in wallpaper name & hue preset key must NOT expand into multiline corrupt TS
		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
		});
		const readChatSpecial = bridge.readChatWallpapersFromContentSource();
		assert.equal(readChatSpecial.ok, true);
		const specialSaveChat =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.25,
					defaults: { center: "special-1" },
					items: [
						{
							id: "special-1",
							slot: "center",
							name: "夏日 $& $' $$ 特辑",
							src: "/wallpapers/chat/center/s.webp",
							mode: "wallpaper",
							fit: "cover",
							opacity: 0.25,
							scale: 1,
							offsetX: 0,
							offsetY: 0,
							blurEnabled: false,
							blur: 8,
						},
					],
				},
				{ baseVersion: readChatSpecial.ok ? readChatSpecial.version : "" },
			);
		assert.equal(specialSaveChat.ok, true);
		const chatContentAfter = fs.readFileSync(
			path.join(box.contentDir, "config/chatConfig.ts"),
			"utf8",
		);
		const chatMainAfter = fs.readFileSync(
			path.join(box.repoRoot, "src/config/chatConfig.ts"),
			"utf8",
		);
		assert.equal(chatContentAfter, chatMainAfter);
		assert.equal(
			chatContentAfter.includes('name: "夏日 $& $\' $$ 特辑"'),
			true,
			"chatConfig.ts must keep literal $& $' $$ without regex replacement expansion",
		);
		assert.equal(
			chatContentAfter.split("defaultOpacity:").length,
			2,
			"wallpapers block must not be duplicated inside string literal by $&",
		);

		const readHueSpecial = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readHueSpecial.ok, true);
		const specialSaveHue = await bridge.saveWallpaperHuePresetsToContentSource(
			{
				"bg-$&-$$.webp": 240,
			},
			{ baseVersion: readHueSpecial.ok ? readHueSpecial.version : "" },
		);
		assert.equal(specialSaveHue.ok, true);
		const wpAfter = fs.readFileSync(
			path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
			"utf8",
		);
		assert.equal(wpAfter.includes('"bg-$&-$$.webp": 240,'), true);
		assert.equal(wpAfter.split("wallpaperHuePresets:").length, 2);

		// 2. P1-4 / C-4: encodeThumb failure cleans BOTH temp files; second renameSync failure rolls back primaryOut
		const createdTemps: string[] = [];
		const thumbFailRes = await bridge.uploadChatWallpaperToContentSource({
			slot: "left",
			name: "fail-thumb",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			encoder: {
				async encodeMain(_buf, _slot, outTempPath) {
					createdTemps.push(outTempPath);
					fs.writeFileSync(outTempPath, Buffer.from("MAIN-TMP"));
				},
				async encodeThumb(_buf, outTempPath) {
					createdTemps.push(outTempPath);
					fs.writeFileSync(outTempPath, Buffer.from("THUMB-TMP"));
					throw new Error("sharp thumb failure");
				},
			},
		});
		assert.equal(thumbFailRes.ok, false);
		assert.equal(thumbFailRes.status, 500);
		for (const p of createdTemps) {
			assert.equal(fs.existsSync(p), false, "failed encode must clean temp");
		}
		const leftDir = path.join(box.contentDir, "public/wallpapers/chat/left");
		const leftFiles = fs.existsSync(leftDir)
			? fs
					.readdirSync(leftDir)
					.filter((n) => !fs.statSync(path.join(leftDir, n)).isDirectory())
			: [];
		assert.deepEqual(
			leftFiles,
			[],
			"failed encodeThumb must leave zero files in content repo",
		);

		let renameCount = 0;
		const rename2FailRes = await bridge.uploadChatWallpaperToContentSource({
			slot: "left",
			name: "fail-rename2",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			encoder: {
				async encodeMain(_buf, _slot, outTempPath) {
					fs.writeFileSync(outTempPath, Buffer.from("MAIN-R2"));
				},
				async encodeThumb(_buf, outTempPath) {
					fs.writeFileSync(outTempPath, Buffer.from("THUMB-R2"));
				},
			},
			renameSyncImpl(oldPath, newPath) {
				renameCount += 1;
				if (renameCount === 2) {
					throw Object.assign(new Error("EBUSY on thumb rename"), {
						code: "EBUSY",
					});
				}
				fs.renameSync(oldPath, newPath);
			},
		});
		assert.equal(rename2FailRes.ok, false);
		assert.equal(rename2FailRes.status, 500);
		const leftFilesAfterR2 = fs
			.readdirSync(leftDir)
			.filter((n) => !fs.statSync(path.join(leftDir, n)).isDirectory());
		assert.deepEqual(
			leftFilesAfterR2,
			[],
			"second renameSync failure must roll back already-renamed primaryOut (P1-4)",
		);

		// 3. P2-1: recentSyncMap TTL real new edit & revert are NOT skipped as identical
		const watcher = bridge.createManagedContentWatcherHandler({
			contentDir: box.contentDir,
			debounceMs: 10,
		});
		// Immediately edit backgroundWallpaper.ts in content repo inside TTL -> must NOT be skipped
		const editedWp = `${wpAfter}// real new edit inside TTL\n`;
		writeText(
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
			editedWp,
		);
		const realEditRes = await watcher.processEventNow(
			"change",
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
		);
		assert.equal(realEditRes?.ok, true);
		assert.equal(realEditRes?.action, "copied");
		// Revert back to wpAfter inside TTL -> dest now has editedWp (!== rec.sha256), so revert must ALSO sync!
		writeText(
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
			wpAfter,
		);
		const revertRes = await watcher.processEventNow(
			"change",
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
		);
		assert.equal(revertRes?.ok, true);
		assert.equal(revertRes?.action, "copied");
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
				"utf8",
			),
			wpAfter,
		);

		// 4. P1-1: transient git throw during watcher.handleEvent debounce MUST NOT trigger unhandledRejection & queue stays alive
		let shouldThrowGit = true;
		const flakyGit: GitRepoAdapter = {
			...fake.adapter,
			getStagedFiles() {
				if (shouldThrowGit) {
					throw new Error("fatal: Unable to create .git/index.lock");
				}
				return fake.adapter.getStagedFiles();
			},
		};
		const loggedErrors: string[] = [];
		let unhandledCount = 0;
		const onUnhandled = () => {
			unhandledCount += 1;
		};
		process.on("unhandledRejection", onUnhandled);
		try {
			const flakyBridge = createDevContentBridge({
				repoRoot: box.repoRoot,
				envContentDir: box.contentDir,
				git: flakyGit,
			});
			const flakyWatcher = flakyBridge.createManagedContentWatcherHandler({
				contentDir: box.contentDir,
				debounceMs: 10,
				onLog(level, msg) {
					if (level === "error") loggedErrors.push(msg);
				},
			});
			writeText(
				path.join(box.contentDir, "content/posts/note.md"),
				"# Note 2\n",
			);
			flakyWatcher.handleEvent(
				"change",
				path.join(box.contentDir, "content/posts/note.md"),
			);
			await new Promise((r) => setTimeout(r, 60));
			assert.equal(
				unhandledCount,
				0,
				"transient git throw in debounced watcher must never emit unhandledRejection (P1-1)",
			);
			assert.ok(loggedErrors.length >= 1);

			// Subsequent queued op after recovery succeeds cleanly
			shouldThrowGit = false;
			const afterRecovery = await flakyWatcher.processEventNow(
				"change",
				path.join(box.contentDir, "content/posts/note.md"),
			);
			assert.equal(afterRecovery?.ok, true);
			assert.equal(afterRecovery?.action, "copied");
			flakyWatcher.dispose();
		} finally {
			process.off("unhandledRejection", onUnhandled);
		}

		// 5. P1-2 & P1-4: malformed backgroundWallpaper.ts returns 409; deleted-preset blocks unexpected file cleanly
		const badWpPath = path.join(
			box.contentDir,
			"config/backgroundWallpaper.ts",
		);
		const prevBadWp = fs.readFileSync(badWpPath, "utf8");
		writeText(badWpPath, "export const unrelated = 123;\n");
		const badWpRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{
				"x.webp": 100,
			},
			{ baseVersion: "v-malformed-wp" },
		);
		assert.equal(badWpRes.ok, false);
		assert.equal(badWpRes.status, 409);
		if (!badWpRes.ok) {
			assert.equal(badWpRes.reason, "invalid-wallpaper-config-format");
		}
		writeText(badWpPath, prevBadWp);

		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const curM = readMaterializationManifest(manifestPath);
		assert.ok(curM);
		const presetRel = "public/wallpapers/chat/right/preset-blocked.webp";
		writeManifestAtomic(manifestPath, {
			...curM,
			entries: {
				...curM.entries,
				[presetRel]: {
					relPath: presetRel,
					origin: "deleted-preset",
					materializedSha256: null,
				},
			},
		});
		// Unexpected file at deleted-preset -> blocked before touching content repo
		writeText(path.join(box.repoRoot, presetRel), "UNEXPECTED");
		// Verify via direct save on a deleted-preset config entry
		writeManifestAtomic(manifestPath, {
			...curM,
			entries: {
				...curM.entries,
				"src/config/chatConfig.ts": {
					relPath: "src/config/chatConfig.ts",
					origin: "deleted-preset",
					materializedSha256: null,
				},
			},
		});
		const deletedPresetBlocked =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.2,
					defaults: {},
					items: [],
				},
				{ baseVersion: "v-deleted-preset" },
			);
		assert.equal(deletedPresetBlocked.ok, false);
		assert.equal(deletedPresetBlocked.status, 409);
		if (!deletedPresetBlocked.ok) {
			assert.equal(
				deletedPresetBlocked.reason,
				"unexpected-file-at-deleted-preset",
			);
		}
		watcher.dispose();
	} finally {
		box.cleanup();
	}
});

test("C04 Batch 1A (K02): eliminates dual active writers under 3-party lock/reclaim interleaving, enforces corruptSha256 & reclaim-lock recovery, and enforces strict sync withOperationLock + opaque heldLock", () => {
	const box = createDualSandbox();
	try {
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const lockPath = path.join(box.repoRoot, ".temp-content-sync/op.lock");
		const reclaimLockPath = path.join(
			box.repoRoot,
			".temp-content-sync/op.lock.reclaim",
		);
		const pidA = 41001;
		const pidB = 41002;
		const pidC = 41003;
		const deadSeedPid = 40000;
		const alivePids = new Set<number>([pidA, pidB, pidC]);
		const isPidAliveImpl = (pid: number) => alivePids.has(pid);

		// ① A/B/C three-party acquireOperationLock encountering stale lock: ALL fail-closed with zero move/unlink
		const deadSeedJson = JSON.stringify({
			pid: deadSeedPid,
			token: "dead-seed-token-01",
			startedAt: "2026-01-01T00:00:00.000Z",
		});
		writeText(lockPath, deadSeedJson);

		const resA1 = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidA,
			isPidAliveImpl,
		});
		const resB1 = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidB,
			isPidAliveImpl,
		});
		const resC1 = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidC,
			isPidAliveImpl,
		});
		for (const res of [resA1, resB1, resC1]) {
			assert.equal(res.ok, false);
			if (!res.ok) {
				assert.equal(res.reason, "operation-locked");
				assert.equal(res.lockState, "stale");
				assert.equal(res.staleLock?.pid, deadSeedPid);
				assert.equal(res.staleLock?.token, "dead-seed-token-01");
			}
		}
		assert.equal(fs.readFileSync(lockPath, "utf8"), deadSeedJson);

		// ②a Three-party interleaving: A read stale lock and paused; B recovers & acquires live lock; A resumes recovery -> fails closed; C tries acquire -> fails closed; ONLY B holds live lock!
		const bRec1 = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadSeedPid,
				expectedToken: "dead-seed-token-01",
			},
			{ ownerPid: pidB, isPidAliveImpl },
		);
		assert.equal(bRec1.ok, true);
		const bLive = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidB,
			isPidAliveImpl,
		});
		assert.equal(bLive.ok, true);
		assert.ok(bLive.ok);

		const aLateRec = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadSeedPid,
				expectedToken: "dead-seed-token-01",
			},
			{ ownerPid: pidA, isPidAliveImpl },
		);
		assert.equal(aLateRec.ok, false);
		if (!aLateRec.ok) {
			assert.equal(aLateRec.reason, "lock-active");
		}
		const cBlockedByB = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidC,
			isPidAliveImpl,
		});
		assert.equal(cBlockedByB.ok, false);
		if (!cBlockedByB.ok) {
			assert.equal(cBlockedByB.lockState, "active");
			assert.equal(cBlockedByB.activePid, pidB);
		}
		const diskHeldByB = JSON.parse(fs.readFileSync(lockPath, "utf8")) as {
			pid: number;
			token: string;
		};
		assert.equal(diskHeldByB.pid, pidB);
		assert.equal(diskHeldByB.token, bLive.token);
		assert.equal(fs.existsSync(reclaimLockPath), false);
		bLive.release();
		assert.equal(fs.existsSync(lockPath), false);

		// ②b Three-party interleaving INSIDE op.lock.reclaim:
		//    A acquires op.lock.reclaim and pauses BEFORE reading op.lock, AFTER reading op.lock (before unlink), and AFTER unlink (before releasing op.lock.reclaim).
		//    B tries recoverStaleOperationLock at every pause; C tries acquireOperationLock at every pause and wins ONLY after unlink; A releasing reclaim NEVER deletes C's live op.lock!
		const deadSeed2 = JSON.stringify({
			pid: deadSeedPid,
			token: "dead-seed-token-02",
			startedAt: "2026-01-01T00:00:00.000Z",
		});
		writeText(lockPath, deadSeed2);

		let cLiveGrant: Extract<
			ReturnType<typeof acquireOperationLock>,
			{ ok: true }
		> | null = null;
		const aRecInterleaved = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadSeedPid,
				expectedToken: "dead-seed-token-02",
			},
			{
				ownerPid: pidA,
				isPidAliveImpl,
				beforeReadTargetLockImpl() {
					const bTry = recoverStaleOperationLock(
						box.repoRoot,
						manifestPath,
						{
							mode: "dead-pid",
							expectedPid: deadSeedPid,
							expectedToken: "dead-seed-token-02",
						},
						{ ownerPid: pidB, isPidAliveImpl },
					);
					assert.equal(bTry.ok, false);
					if (!bTry.ok) {
						assert.equal(bTry.reason, "reclaim-locked");
						assert.equal(bTry.reclaimLockState, "active");
					}
					const cTry = acquireOperationLock(box.repoRoot, manifestPath, {
						ownerPid: pidC,
						isPidAliveImpl,
					});
					assert.equal(cTry.ok, false);
					assert.equal(fs.readFileSync(lockPath, "utf8"), deadSeed2);
				},
				beforeUnlinkTargetLockImpl() {
					const bTry = recoverStaleOperationLock(
						box.repoRoot,
						manifestPath,
						{
							mode: "dead-pid",
							expectedPid: deadSeedPid,
							expectedToken: "dead-seed-token-02",
						},
						{ ownerPid: pidB, isPidAliveImpl },
					);
					assert.equal(bTry.ok, false);
					if (!bTry.ok) assert.equal(bTry.reason, "reclaim-locked");
					const cTry = acquireOperationLock(box.repoRoot, manifestPath, {
						ownerPid: pidC,
						isPidAliveImpl,
					});
					assert.equal(cTry.ok, false);
					assert.equal(fs.readFileSync(lockPath, "utf8"), deadSeed2);
				},
				afterUnlinkTargetLockImpl() {
					// Immediately after A unlinks stale op.lock, C acquires live op.lock while A still holds op.lock.reclaim
					const cWin = acquireOperationLock(box.repoRoot, manifestPath, {
						ownerPid: pidC,
						isPidAliveImpl,
					});
					assert.equal(cWin.ok, true);
					if (cWin.ok) cLiveGrant = cWin;
					// Concurrent B recovery still blocked by A's reclaim lock and never touches C's live lock
					const bBlocked = recoverStaleOperationLock(
						box.repoRoot,
						manifestPath,
						{
							mode: "dead-pid",
							expectedPid: deadSeedPid,
							expectedToken: "dead-seed-token-02",
						},
						{ ownerPid: pidB, isPidAliveImpl },
					);
					assert.equal(bBlocked.ok, false);
					if (!bBlocked.ok) assert.equal(bBlocked.reason, "reclaim-locked");
				},
			},
		);
		assert.equal(aRecInterleaved.ok, true);
		assert.equal(fs.existsSync(reclaimLockPath), false);
		const verifiedCLiveGrant = cLiveGrant as {
			token: string;
			release: () => void;
		} | null;
		assert.ok(verifiedCLiveGrant, "C must have acquired the single live lock");
		// Verify C's live lock is completely intact after A finished and released op.lock.reclaim
		const diskHeldByC = JSON.parse(fs.readFileSync(lockPath, "utf8")) as {
			pid: number;
			token: string;
		};
		assert.equal(diskHeldByC.pid, pidC);
		assert.equal(diskHeldByC.token, verifiedCLiveGrant.token);
		// Neither A nor B can acquire or reclaim C's live lock
		const aBlockedByC = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidA,
			isPidAliveImpl,
		});
		assert.equal(aBlockedByC.ok, false);
		const bRecoverAgainstC = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadSeedPid,
				expectedToken: "dead-seed-token-02",
			},
			{ ownerPid: pidB, isPidAliveImpl },
		);
		assert.equal(bRecoverAgainstC.ok, false);
		if (!bRecoverAgainstC.ok) {
			assert.equal(bRecoverAgainstC.reason, "lock-active");
		}
		assert.equal(fs.existsSync(lockPath), true);
		verifiedCLiveGrant.release();
		assert.equal(fs.existsSync(lockPath), false);

		// ②c Residual dead op.lock.reclaim blocks recoverStaleOperationLock without touching op.lock; explicit recoverStaleReclaimLock unlocks by exact pid+token
		writeText(lockPath, deadSeed2);
		const deadReclaimJson = JSON.stringify({
			pid: 49999,
			token: "dead-reclaim-token",
			startedAt: "2026-01-01T00:00:00.000Z",
		});
		writeText(reclaimLockPath, deadReclaimJson);
		const blockedByDeadReclaim = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadSeedPid,
				expectedToken: "dead-seed-token-02",
			},
			{ ownerPid: pidA, isPidAliveImpl },
		);
		assert.equal(blockedByDeadReclaim.ok, false);
		if (!blockedByDeadReclaim.ok) {
			assert.equal(blockedByDeadReclaim.reason, "reclaim-locked");
			assert.equal(blockedByDeadReclaim.reclaimLockState, "stale");
			assert.equal(
				blockedByDeadReclaim.reclaimStaleLock?.token,
				"dead-reclaim-token",
			);
		}
		assert.equal(fs.readFileSync(lockPath, "utf8"), deadSeed2);

		const wrongReclaimUnlock = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: 49999,
				expectedToken: "wrong-token",
			},
			{ ownerPid: pidA, isPidAliveImpl },
		);
		assert.equal(wrongReclaimUnlock.ok, false);
		assert.equal(fs.existsSync(reclaimLockPath), true);

		const okReclaimUnlock = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: 49999,
				expectedToken: "dead-reclaim-token",
			},
			{ ownerPid: pidA, isPidAliveImpl },
		);
		assert.equal(okReclaimUnlock.ok, true);
		assert.equal(fs.existsSync(reclaimLockPath), false);
		assert.equal(
			fs.readFileSync(lockPath, "utf8"),
			deadSeed2,
			"recoverStaleReclaimLock must never touch op.lock",
		);
		assert.equal(
			recoverStaleOperationLock(
				box.repoRoot,
				manifestPath,
				{
					mode: "dead-pid",
					expectedPid: deadSeedPid,
					expectedToken: "dead-seed-token-02",
				},
				{ ownerPid: pidA, isPidAliveImpl },
			).ok,
			true,
		);
		assert.equal(fs.existsSync(lockPath), false);

		// ③ Corrupt lock recovery by exact corruptSha256 & mismatch rejection
		const corruptPayload = '{"pid": 123, "broken';
		const corruptSha = sha256Text(corruptPayload);
		writeText(lockPath, corruptPayload);
		const acqCorrupt = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(acqCorrupt.ok, false);
		if (!acqCorrupt.ok) {
			assert.equal(acqCorrupt.lockState, "corrupt");
			assert.equal(acqCorrupt.corruptSha256, corruptSha);
		}

		const wrongHashRec = recoverStaleOperationLock(box.repoRoot, manifestPath, {
			mode: "corrupt-confirmed",
			expectedCorruptSha256: "0".repeat(64),
		});
		assert.equal(wrongHashRec.ok, false);
		if (!wrongHashRec.ok) {
			assert.equal(wrongHashRec.reason, "corrupt-hash-mismatch");
			assert.equal(wrongHashRec.currentCorruptSha256, corruptSha);
		}
		assert.equal(fs.readFileSync(lockPath, "utf8"), corruptPayload);

		const okCorruptRec = recoverStaleOperationLock(box.repoRoot, manifestPath, {
			mode: "corrupt-confirmed",
			expectedCorruptSha256: corruptSha,
		});
		assert.equal(okCorruptRec.ok, true);
		assert.equal(fs.existsSync(lockPath), false);

		// ④ Strict sync withOperationLock + opaque OperationLockGrant lifecycle & anti-forgery
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 110;\n",
		);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		let escapedGrant: OperationLockGrant | null = null;
		assert.throws(
			() =>
				withOperationLock(box.repoRoot, manifestPath, ((
					grant: OperationLockGrant,
				) => {
					escapedGrant = grant;
					assert.equal(grant.isActive(), true);
					return Promise.resolve("async-not-allowed");
				}) as unknown as (grant: OperationLockGrant) => string),
			(err: unknown) =>
				err instanceof TypeError &&
				err.message === "withOperationLock requires a synchronous callback",
		);
		assert.equal(
			fs.existsSync(lockPath),
			false,
			"op.lock must be released when async callback is rejected",
		);
		const verifiedEscapedGrant = escapedGrant as OperationLockGrant | null;
		assert.ok(verifiedEscapedGrant);
		assert.equal(verifiedEscapedGrant.isActive(), false);

		// Custom thenable also throws TypeError and releases op.lock
		const thenableKey = "then";
		assert.throws(
			() =>
				withOperationLock(box.repoRoot, manifestPath, (() =>
					Object.defineProperty({}, thenableKey, {
						value: () => undefined,
					})) as unknown as (grant: OperationLockGrant) => unknown),
			(err: unknown) =>
				err instanceof TypeError &&
				err.message === "withOperationLock requires a synchronous callback",
		);
		assert.equal(fs.existsSync(lockPath), false);

		// Valid sync withOperationLock passes active heldLock to applySinglePathWatcherEvent cleanly
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 120;\n",
		);
		let completedGrant: OperationLockGrant | null = null;
		const heldSync = withOperationLock(box.repoRoot, manifestPath, (grant) => {
			completedGrant = grant;
			assert.equal(grant.isActive(), true);
			return applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				eventKind: "change",
				sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
				git: fake.adapter,
				silent: true,
				heldLock: grant,
			});
		});
		assert.equal(heldSync.ok, true);
		if (heldSync.ok) {
			assert.equal(heldSync.value.ok, true);
			assert.equal(heldSync.value.action, "copied");
		}
		assert.equal(fs.existsSync(lockPath), false);
		const verifiedCompletedGrant = completedGrant as OperationLockGrant | null;
		assert.ok(verifiedCompletedGrant);
		assert.equal(verifiedCompletedGrant.isActive(), false);

		// Reusing expired grant after withOperationLock exits MUST be rejected fail-closed (never silently fall back unlocked!)
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 130;\n",
		);
		const expiredGrantRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: fake.adapter,
			silent: true,
			heldLock: verifiedCompletedGrant,
		});
		assert.equal(expiredGrantRes.ok, false);
		assert.equal(expiredGrantRes.action, "rejected");
		assert.equal(expiredGrantRes.reason, "file-locked");
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 120;\n",
		);

		// Forged plain object mimicking OperationLockGrant MUST be rejected fail-closed!
		const forgedGrant = {
			lockPath,
			lockRelPath: ".temp-content-sync/op.lock",
			isActive: () => true,
		} as unknown as OperationLockGrant;
		const forgedRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
			git: fake.adapter,
			silent: true,
			heldLock: forgedGrant,
		});
		assert.equal(forgedRes.ok, false);
		assert.equal(forgedRes.action, "rejected");
		assert.equal(forgedRes.reason, "file-locked");

		// Live grant for a DIFFERENT manifest/lock path MUST also be rejected fail-closed!
		const otherManifestPath = path.join(
			box.repoRoot,
			".temp-content-sync/other-dir/manifest.json",
		);
		const mismatchedLockRes = withOperationLock(
			box.repoRoot,
			otherManifestPath,
			(otherGrant) =>
				applySinglePathWatcherEvent({
					repoRoot: box.repoRoot,
					contentDir: box.contentDir,
					eventKind: "change",
					sourceFilePath: path.join(box.contentDir, "config/siteConfig.ts"),
					git: fake.adapter,
					silent: true,
					heldLock: otherGrant,
				}),
		);
		assert.equal(mismatchedLockRes.ok, true);
		if (mismatchedLockRes.ok) {
			assert.equal(mismatchedLockRes.value.ok, false);
			assert.equal(mismatchedLockRes.value.action, "rejected");
			assert.equal(mismatchedLockRes.value.reason, "file-locked");
		}
	} finally {
		box.cleanup();
	}
});

test("C04 Batch 1A (K01 + D-4): first takeover trusts filtered HEAD bytes (blocks post-scan equal-length & CRLF edits across sync/delete-preset/same-content/watcher) and eliminates all ?? diskHash fallbacks", () => {
	// 1. First sync copy: equal-length edit saved AFTER getWorktreeModifiedFiles() returns empty & BEFORE sha256File(srcFile)/diskHash
	const box1 = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box1.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});
		writeText(
			path.join(box1.contentDir, "config/siteConfig.ts"),
			"export const hue = 250;\n",
		);
		let injected = false;
		const raceGit: GitRepoAdapter = {
			...fake.adapter,
			getWorktreeModifiedFiles() {
				const res = fake.adapter.getWorktreeModifiedFiles();
				assert.equal(res.size, 0);
				if (!injected) {
					injected = true;
					// Equal-length user edit saved after Git scan, before sync reads src/dest hashes!
					writeText(
						path.join(box1.repoRoot, "src/config/siteConfig.ts"),
						"export const hue = 777;\n",
					);
				}
				return res;
			},
		};
		const syncRes = syncContentWorkspace({
			repoRoot: box1.repoRoot,
			contentDir: box1.contentDir,
			git: raceGit,
			silent: true,
		});
		assert.equal(syncRes.ok, false);
		assert.equal(syncRes.reason, "conflicts");
		assert.equal(
			syncRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/siteConfig.ts" &&
					c.reason === "dirty-tracked-file",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(
				path.join(box1.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 777;\n",
			"first sync copy must preserve user edit saved after Git scan",
		);
	} finally {
		box1.cleanup();
	}

	// 2. First takeover cleanable tracked preset deletion: edit saved after getWorktreeModifiedFiles()
	const box2 = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box2.repoRoot, {
			"src/content/posts/demo.md": "# Demo 01\n",
		});
		writeText(
			path.join(box2.contentDir, "content/posts/real.md"),
			"# Real post\n",
		);
		let injected = false;
		const raceGit: GitRepoAdapter = {
			...fake.adapter,
			getWorktreeModifiedFiles() {
				const res = fake.adapter.getWorktreeModifiedFiles();
				assert.equal(res.size, 0);
				if (!injected) {
					injected = true;
					writeText(
						path.join(box2.repoRoot, "src/content/posts/demo.md"),
						"# Edit 99\n",
					);
				}
				return res;
			},
		};
		const syncRes = syncContentWorkspace({
			repoRoot: box2.repoRoot,
			contentDir: box2.contentDir,
			git: raceGit,
			silent: true,
		});
		assert.equal(syncRes.ok, false);
		assert.equal(
			syncRes.conflicts.some(
				(c) =>
					c.relPath === "src/content/posts/demo.md" &&
					c.reason === "dirty-tracked-file",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(
				path.join(box2.repoRoot, "src/content/posts/demo.md"),
				"utf8",
			),
			"# Edit 99\n",
			"cleanable tracked preset deletion must never delete user edit saved after Git scan",
		);
	} finally {
		box2.cleanup();
	}

	// 3. First takeover same-content skip fast path (source === HEAD): edit saved after getWorktreeModifiedFiles()
	const box3 = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box3.repoRoot, {
			"src/config/same.ts": "export const v = 100;\n",
		});
		writeText(
			path.join(box3.contentDir, "config/same.ts"),
			"export const v = 100;\n",
		);
		let injected = false;
		const raceGit: GitRepoAdapter = {
			...fake.adapter,
			getWorktreeModifiedFiles() {
				const res = fake.adapter.getWorktreeModifiedFiles();
				assert.equal(res.size, 0);
				if (!injected) {
					injected = true;
					writeText(
						path.join(box3.repoRoot, "src/config/same.ts"),
						"export const v = 888;\n",
					);
				}
				return res;
			},
		};
		const syncRes = syncContentWorkspace({
			repoRoot: box3.repoRoot,
			contentDir: box3.contentDir,
			git: raceGit,
			silent: true,
		});
		assert.equal(syncRes.ok, false);
		assert.equal(
			syncRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/same.ts" &&
					c.reason === "dirty-tracked-file",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(path.join(box3.repoRoot, "src/config/same.ts"), "utf8"),
			"export const v = 888;\n",
		);
	} finally {
		box3.cleanup();
	}

	// 4. Watcher first takeover of tracked file: edit saved after getWorktreeModifiedFiles()
	const box4 = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box4.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});
		writeText(path.join(box4.contentDir, "content/posts/init.md"), "# Init\n");
		assert.equal(
			syncContentWorkspace({
				repoRoot: box4.repoRoot,
				contentDir: box4.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		writeText(
			path.join(box4.contentDir, "config/siteConfig.ts"),
			"export const hue = 250;\n",
		);
		let injected = false;
		const raceGit: GitRepoAdapter = {
			...fake.adapter,
			getWorktreeModifiedFiles() {
				const res = fake.adapter.getWorktreeModifiedFiles();
				assert.equal(res.size, 0);
				if (!injected) {
					injected = true;
					writeText(
						path.join(box4.repoRoot, "src/config/siteConfig.ts"),
						"export const hue = 555;\n",
					);
				}
				return res;
			},
		};
		const watchRes = applySinglePathWatcherEvent({
			repoRoot: box4.repoRoot,
			contentDir: box4.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(box4.contentDir, "config/siteConfig.ts"),
			git: raceGit,
			silent: true,
		});
		assert.equal(watchRes.ok, false);
		assert.equal(watchRes.action, "rejected");
		assert.equal(watchRes.reason, "dirty-tracked-file");
		assert.equal(
			fs.readFileSync(
				path.join(box4.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 555;\n",
		);
	} finally {
		box4.cleanup();
	}

	// 5. Real temporary Git repo with CRLF .gitattributes: proves real git cat-file --filters alignment & blocks post-scan equal-length CRLF edit
	const boxGit = createDualSandbox();
	try {
		const gitExec = (args: string[]) =>
			execFileSync("git", args, { cwd: boxGit.repoRoot, encoding: "utf8" });
		gitExec(["init"]);
		gitExec(["config", "user.email", "test@example.com"]);
		gitExec(["config", "user.name", "Test User"]);
		writeText(
			path.join(boxGit.repoRoot, ".gitattributes"),
			"*.ts text eol=crlf\n",
		);
		writeText(
			path.join(boxGit.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 100;\n",
		);
		gitExec(["add", "."]);
		gitExec(["commit", "-m", "init crlf"]);
		fs.unlinkSync(path.join(boxGit.repoRoot, "src/config/siteConfig.ts"));
		gitExec(["checkout", "--", "src/config/siteConfig.ts"]);

		const checkedOutBytes = fs.readFileSync(
			path.join(boxGit.repoRoot, "src/config/siteConfig.ts"),
			"utf8",
		);
		assert.equal(checkedOutBytes, "export const hue = 100;\r\n");

		writeText(
			path.join(boxGit.contentDir, "config/siteConfig.ts"),
			"export const hue = 250;\r\n",
		);

		const realGit = createGitRepoAdapter(boxGit.repoRoot);
		let injectedCrlf = false;
		const raceRealGit: GitRepoAdapter = {
			...realGit,
			getWorktreeModifiedFiles() {
				const res = realGit.getWorktreeModifiedFiles();
				assert.equal(res.size, 0);
				if (!injectedCrlf) {
					injectedCrlf = true;
					writeText(
						path.join(boxGit.repoRoot, "src/config/siteConfig.ts"),
						"export const hue = 999;\r\n",
					);
				}
				return res;
			},
		};
		const blockedCrlf = syncContentWorkspace({
			repoRoot: boxGit.repoRoot,
			contentDir: boxGit.contentDir,
			git: raceRealGit,
			silent: true,
		});
		assert.equal(blockedCrlf.ok, false);
		assert.equal(
			blockedCrlf.conflicts.some(
				(c) =>
					c.relPath === "src/config/siteConfig.ts" &&
					c.reason === "dirty-tracked-file",
			),
			true,
		);
		assert.equal(
			fs.readFileSync(
				path.join(boxGit.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 999;\r\n",
		);

		// Restore clean CRLF bytes matching HEAD -> real sync + real reset round-trip succeeds cleanly!
		writeText(
			path.join(boxGit.repoRoot, "src/config/siteConfig.ts"),
			"export const hue = 100;\r\n",
		);
		const okCrlfSync = syncContentWorkspace({
			repoRoot: boxGit.repoRoot,
			contentDir: boxGit.contentDir,
			git: realGit,
			silent: true,
		});
		assert.equal(okCrlfSync.ok, true);
		const okCrlfReset = resetContentWorkspace({
			repoRoot: boxGit.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(okCrlfReset.ok, true);
		assert.equal(
			fs.readFileSync(
				path.join(boxGit.repoRoot, "src/config/siteConfig.ts"),
				"utf8",
			),
			"export const hue = 100;\r\n",
		);
		assert.equal(gitExec(["diff", "--name-only", "HEAD"]).trim(), "");
	} finally {
		boxGit.cleanup();
	}

	// 6. D-4: non-deleted-preset managed entries with materializedSha256 === null MUST fail closed everywhere (ZERO ?? diskHash blind fallback!)
	const boxNull = createDualSandbox();
	try {
		const fake = createFakeGitFixture(boxNull.repoRoot, {
			"src/config/trackedCfg.ts": "export const cfg = 1;\n",
			"src/content/posts/trackedPost.md": "# Tracked Post\n",
		});
		const manifestPath = path.join(boxNull.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const seedNullManifest = (
			entries: Record<
				string,
				{
					relPath: string;
					origin: "created" | "overwritten-tracked" | "deleted-preset";
					materializedSha256: string | null;
				}
			>,
		) => {
			writeManifestAtomic(manifestPath, {
				version: 2,
				status: "committed",
				revision: 1,
				operation: "sync",
				updatedAt: new Date().toISOString(),
				baselineHead: "head-commit-aaa111",
				contentDir: boxNull.contentDir,
				mappingTargets: ["src/content", "src/config", "public"],
				entries,
				createdDirs: [],
			});
		};

		// User edits sit on disk for created & overwritten-tracked paths whose manifest entries lost materializedSha256
		writeText(
			path.join(boxNull.repoRoot, "src/config/createdShadow.ts"),
			"export const precious = 'KEEP_CREATED';\n",
		);
		writeText(
			path.join(boxNull.repoRoot, "src/config/trackedCfg.ts"),
			"export const cfg = 'KEEP_TRACKED_CFG';\n",
		);
		writeText(
			path.join(boxNull.repoRoot, "src/content/posts/trackedPost.md"),
			"# KEEP_TRACKED_POST\n",
		);
		writeText(
			path.join(boxNull.contentDir, "config/createdShadow.ts"),
			"export const precious = 'OVERWRITE_ATTEMPT';\n",
		);

		seedNullManifest({
			"src/config/createdShadow.ts": {
				relPath: "src/config/createdShadow.ts",
				origin: "created",
				materializedSha256: null,
			},
			"src/config/trackedCfg.ts": {
				relPath: "src/config/trackedCfg.ts",
				origin: "overwritten-tracked",
				materializedSha256: null,
			},
			"src/content/posts/trackedPost.md": {
				relPath: "src/content/posts/trackedPost.md",
				origin: "overwritten-tracked",
				materializedSha256: null,
			},
		});

		// (a) syncContentWorkspace covers all 3 loops: source-present copy (createdShadow), cleanable source-absent (trackedPost), non-cleanable source-absent (trackedCfg)
		writeText(
			path.join(boxNull.contentDir, "content/posts/other.md"),
			"# Other\n",
		);
		const syncNullRes = syncContentWorkspace({
			repoRoot: boxNull.repoRoot,
			contentDir: boxNull.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncNullRes.ok, false);
		for (const p of [
			"src/config/createdShadow.ts",
			"src/config/trackedCfg.ts",
			"src/content/posts/trackedPost.md",
		]) {
			assert.equal(
				syncNullRes.conflicts.some(
					(c) => c.relPath === p && c.reason === "modified-shadow",
				),
				true,
				`syncContentWorkspace must fail closed with modified-shadow on null materializedSha256 for ${p}`,
			);
		}
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/config/createdShadow.ts"),
				"utf8",
			),
			"export const precious = 'KEEP_CREATED';\n",
		);
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/config/trackedCfg.ts"),
				"utf8",
			),
			"export const cfg = 'KEEP_TRACKED_CFG';\n",
		);
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/content/posts/trackedPost.md"),
				"utf8",
			),
			"# KEEP_TRACKED_POST\n",
		);

		// (b) resetContentWorkspace rejects both created & overwritten-tracked with modified-since-sync
		const resetNullRes = resetContentWorkspace({
			repoRoot: boxNull.repoRoot,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(resetNullRes.ok, false);
		for (const p of [
			"src/config/createdShadow.ts",
			"src/config/trackedCfg.ts",
			"src/content/posts/trackedPost.md",
		]) {
			assert.equal(
				resetNullRes.conflicts.some(
					(c) => c.relPath === p && c.reason === "modified-since-sync",
				),
				true,
				`resetContentWorkspace must fail closed with modified-since-sync on null materializedSha256 for ${p}`,
			);
		}
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/config/createdShadow.ts"),
				"utf8",
			),
			"export const precious = 'KEEP_CREATED';\n",
		);

		// (c) applySinglePathWatcherEvent rejects copy + all 3 delete/restore branches when materializedSha256 === null
		const watchCopyNull = applySinglePathWatcherEvent({
			repoRoot: boxNull.repoRoot,
			contentDir: boxNull.contentDir,
			eventKind: "change",
			sourceFilePath: path.join(boxNull.contentDir, "config/createdShadow.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(watchCopyNull.ok, false);
		assert.equal(watchCopyNull.reason, "modified-shadow");

		// Remove source files to test all 3 delete/restore branches (created unlink, cleanable preset unlink, non-cleanable tracked unlink)
		fs.unlinkSync(path.join(boxNull.contentDir, "config/createdShadow.ts"));
		const watchDelCreatedNull = applySinglePathWatcherEvent({
			repoRoot: boxNull.repoRoot,
			contentDir: boxNull.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(boxNull.contentDir, "config/createdShadow.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(watchDelCreatedNull.ok, false);
		assert.equal(watchDelCreatedNull.reason, "modified-shadow");

		const watchDelPresetNull = applySinglePathWatcherEvent({
			repoRoot: boxNull.repoRoot,
			contentDir: boxNull.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(
				boxNull.contentDir,
				"content/posts/trackedPost.md",
			),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(watchDelPresetNull.ok, false);
		assert.equal(watchDelPresetNull.reason, "modified-shadow");

		const watchRestoreCfgNull = applySinglePathWatcherEvent({
			repoRoot: boxNull.repoRoot,
			contentDir: boxNull.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(boxNull.contentDir, "config/trackedCfg.ts"),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(watchRestoreCfgNull.ok, false);
		assert.equal(watchRestoreCfgNull.reason, "modified-shadow");

		// Verify every single user file on disk is STILL 100% untouched!
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/config/createdShadow.ts"),
				"utf8",
			),
			"export const precious = 'KEEP_CREATED';\n",
		);
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/config/trackedCfg.ts"),
				"utf8",
			),
			"export const cfg = 'KEEP_TRACKED_CFG';\n",
		);
		assert.equal(
			fs.readFileSync(
				path.join(boxNull.repoRoot, "src/content/posts/trackedPost.md"),
				"utf8",
			),
			"# KEEP_TRACKED_POST\n",
		);
	} finally {
		boxNull.cleanup();
	}
});

test("C04 Batch 1A (K04): two-phase read-only reconciliation freezes staged paths without mutating target, preimage, Git index, or WAL across both sync and reset (empty-entries & mixed)", () => {
	const box = createDualSandbox();
	try {
		const gitExec = (args: string[]) =>
			execFileSync("git", args, { cwd: box.repoRoot, encoding: "utf8" });
		gitExec(["init"]);
		gitExec(["config", "user.email", "test@example.com"]);
		gitExec(["config", "user.name", "Test User"]);
		writeText(
			path.join(box.repoRoot, ".gitattributes"),
			"* text=auto eol=lf\n",
		);
		writeText(
			path.join(box.repoRoot, "src/config/a.ts"),
			"export const a = 1;\n",
		);
		writeText(
			path.join(box.repoRoot, "src/config/b.ts"),
			"export const b = 1;\n",
		);
		gitExec(["add", "."]);
		gitExec(["commit", "-m", "init"]);
		gitExec(["checkout-index", "-f", "-a"]);

		const realGit = createGitRepoAdapter(box.repoRoot);
		const baselineHead = realGit.getHeadCommit();
		assert.ok(baselineHead);

		// Stage a change to src/config/a.ts, then remove target & place preimage as if sync/reset crashed mid-op
		writeText(
			path.join(box.repoRoot, "src/config/a.ts"),
			"export const a = 99; // staged\n",
		);
		gitExec(["add", "src/config/a.ts"]);
		fs.unlinkSync(path.join(box.repoRoot, "src/config/a.ts"));

		const preRel = ".temp-content-sync/preimages/staged-a.pre";
		const preFull = path.join(box.repoRoot, preRel);
		const preContent = "export const a = 1;\n";
		writeText(preFull, preContent);
		const preSha = sha256File(preFull);

		const indexBefore = gitExec([
			"ls-files",
			"--stage",
			"--",
			"src/config/a.ts",
		]);
		const cachedDiffBefore = gitExec([
			"diff",
			"--cached",
			"--name-only",
			"HEAD",
		]).trim();
		assert.equal(cachedDiffBefore, "src/config/a.ts");

		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const stagedPendingOp = {
			relPath: "src/config/a.ts",
			op: "copy" as const,
			origin: "overwritten-tracked" as const,
			priorSha256: preSha,
			targetSha256: sha256Text("export const a = 2;\n"),
			preimageRelPath: preRel,
		};

		// Case 1: entries is EMPTY ({}), single staged pendingOp -> BOTH sync and reset must freeze a.ts without restoring dest, deleting preimage, changing index, or deleting manifest!
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 5,
			operation: "sync",
			updatedAt: new Date().toISOString(),
			baselineHead,
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {},
			pendingOps: [stagedPendingOp],
			createdDirs: [],
		});
		writeText(
			path.join(box.contentDir, "config/a.ts"),
			"export const a = 2;\n",
		);

		const syncEmptyRes = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: realGit,
			silent: true,
		});
		assert.equal(syncEmptyRes.ok, false);
		assert.equal(
			syncEmptyRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/a.ts" &&
					c.reason === "staged-index-changed",
			),
			true,
		);
		assert.equal(syncEmptyRes.untouchedPaths.includes("src/config/a.ts"), true);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/a.ts")),
			false,
			"sync must NOT restore staged target from preimage during reconciliation",
		);
		assert.equal(fs.existsSync(preFull), true);
		assert.equal(sha256File(preFull), preSha);
		assert.equal(
			gitExec(["ls-files", "--stage", "--", "src/config/a.ts"]),
			indexBefore,
		);
		const manifestAfterSyncEmpty = readMaterializationManifest(manifestPath);
		assert.ok(manifestAfterSyncEmpty);
		assert.equal(manifestAfterSyncEmpty.status, "in-progress");
		assert.equal(
			manifestAfterSyncEmpty.pendingOps?.some(
				(op) =>
					op.relPath === "src/config/a.ts" && op.preimageRelPath === preRel,
			),
			true,
		);

		const resetEmptyRes = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(resetEmptyRes.ok, false);
		assert.equal(resetEmptyRes.reason, "conflicts");
		assert.equal(
			resetEmptyRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/a.ts" &&
					c.reason === "staged-index-changed",
			),
			true,
		);
		assert.equal(
			resetEmptyRes.untouchedPaths.includes("src/config/a.ts"),
			true,
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/a.ts")),
			false,
			"reset must NOT restore staged target from preimage during reconciliation",
		);
		assert.equal(fs.existsSync(preFull), true);
		assert.equal(sha256File(preFull), preSha);
		assert.equal(
			gitExec(["ls-files", "--stage", "--", "src/config/a.ts"]),
			indexBefore,
		);
		assert.equal(
			fs.existsSync(manifestPath),
			true,
			"reset empty-entries self-heal gate must NOT delete manifest while stagedConflicts exist",
		);
		const manifestAfterResetEmpty = readMaterializationManifest(manifestPath);
		assert.ok(manifestAfterResetEmpty);
		assert.equal(manifestAfterResetEmpty.status, "in-progress");
		assert.equal(
			manifestAfterResetEmpty.pendingOps?.some(
				(op) =>
					op.relPath === "src/config/a.ts" && op.preimageRelPath === preRel,
			),
			true,
		);

		// Case 2: Mixed staged a.ts + clean non-staged b.ts (overwritten-tracked) & c.ts (created)
		writeText(
			path.join(box.repoRoot, "src/config/b.ts"),
			"export const b = 2;\n",
		);
		writeText(
			path.join(box.repoRoot, "src/config/c.ts"),
			"export const c = 1;\n",
		);
		writeManifestAtomic(manifestPath, {
			version: 2,
			status: "in-progress",
			revision: 8,
			operation: "sync",
			updatedAt: new Date().toISOString(),
			baselineHead,
			contentDir: box.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {
				"src/config/a.ts": {
					relPath: "src/config/a.ts",
					origin: "overwritten-tracked",
					materializedSha256: preSha,
				},
				"src/config/b.ts": {
					relPath: "src/config/b.ts",
					origin: "overwritten-tracked",
					materializedSha256: sha256Text("export const b = 2;\n"),
				},
				"src/config/c.ts": {
					relPath: "src/config/c.ts",
					origin: "created",
					materializedSha256: sha256Text("export const c = 1;\n"),
				},
			},
			pendingOps: [
				stagedPendingOp,
				{
					relPath: "src/config/b.ts",
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text("export const b = 1;\n"),
					targetSha256: sha256Text("export const b = 2;\n"),
				},
			],
			createdDirs: [],
		});

		const syncMixedRes = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: realGit,
			silent: true,
		});
		assert.equal(syncMixedRes.ok, false);
		assert.equal(
			syncMixedRes.conflicts.some(
				(c) =>
					c.relPath === "src/config/a.ts" &&
					c.reason === "staged-index-changed",
			),
			true,
		);
		assert.equal(syncMixedRes.untouchedPaths.includes("src/config/a.ts"), true);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/a.ts")),
			false,
		);
		assert.equal(sha256File(preFull), preSha);

		const resetMixedRes = resetContentWorkspace({
			repoRoot: box.repoRoot,
			git: realGit,
			silent: true,
		});
		assert.equal(resetMixedRes.ok, false);
		assert.equal(resetMixedRes.reason, "conflicts");
		assert.equal(
			resetMixedRes.conflicts.filter(
				(c) =>
					c.relPath === "src/config/a.ts" &&
					c.reason === "staged-index-changed",
			).length,
			1,
			"staged path in both pendingOps and entries must be reported exactly once",
		);
		assert.equal(
			resetMixedRes.untouchedPaths.includes("src/config/a.ts"),
			true,
		);
		// Non-conflicting paths b.ts & c.ts were cleanly reset
		assert.equal(
			fs.readFileSync(path.join(box.repoRoot, "src/config/b.ts"), "utf8"),
			"export const b = 1;\n",
		);
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/c.ts")),
			false,
		);
		// Staged a.ts remains completely frozen: target still absent, preimage intact, Git index untouched, WAL preserved
		assert.equal(
			fs.existsSync(path.join(box.repoRoot, "src/config/a.ts")),
			false,
		);
		assert.equal(fs.existsSync(preFull), true);
		assert.equal(sha256File(preFull), preSha);
		assert.equal(
			gitExec(["ls-files", "--stage", "--", "src/config/a.ts"]),
			indexBefore,
		);
		const manifestAfterResetMixed = readMaterializationManifest(manifestPath);
		assert.ok(manifestAfterResetMixed);
		assert.equal(manifestAfterResetMixed.status, "in-progress");
		assert.ok(manifestAfterResetMixed.entries["src/config/a.ts"]);
		assert.equal("src/config/b.ts" in manifestAfterResetMixed.entries, false);
		assert.equal("src/config/c.ts" in manifestAfterResetMixed.entries, false);
		assert.equal(
			manifestAfterResetMixed.pendingOps?.some(
				(op) =>
					op.relPath === "src/config/a.ts" && op.preimageRelPath === preRel,
			),
			true,
		);
	} finally {
		box.cleanup();
	}
});

test("C04 Batch 1A (P2-C): applySinglePathWatcherEvent rolls WAL back to committed on zero-disk-change transient error so subsequent sync works, and retains in-progress + io-error when rollback write fails", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});
		writeText(
			path.join(box.contentDir, "config/siteConfig.ts"),
			"export const hue = 200;\n",
		);
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);

		// 1. Copy branch: WAL written, transient EBUSY hits before touching dest -> auto rolls back to committed, subsequent watcher event succeeds!
		writeText(
			path.join(box.contentDir, "content/posts/nested-new/transient.md"),
			"# Transient v1\n",
		);
		let sawInProgressWal = false;
		const transientFail = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(
				box.contentDir,
				"content/posts/nested-new/transient.md",
			),
			git: fake.adapter,
			silent: true,
			copyFileImpl() {
				const cur = readMaterializationManifest(manifestPath);
				sawInProgressWal = cur?.status === "in-progress";
				throw Object.assign(new Error("EBUSY: antivirus scan"), {
					code: "EBUSY",
				});
			},
		});
		assert.equal(transientFail.ok, false);
		assert.equal(transientFail.reason, "file-locked");
		assert.equal(sawInProgressWal, true);
		const rolledBackManifest = readMaterializationManifest(manifestPath);
		assert.equal(rolledBackManifest?.status, "committed");
		assert.equal(rolledBackManifest?.pendingOps, undefined);
		assert.equal(
			rolledBackManifest?.createdDirs.includes("src/content/posts/nested-new"),
			false,
			"WAL rollback must also restore original createdDirs",
		);

		// Subsequent watcher sync succeeds immediately (NOT stuck in manifest-in-progress!)
		const followUpOk = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(
				box.contentDir,
				"content/posts/nested-new/transient.md",
			),
			git: fake.adapter,
			silent: true,
		});
		assert.equal(followUpOk.ok, true);
		assert.equal(followUpOk.action, "copied");
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/content/posts/nested-new/transient.md"),
				"utf8",
			),
			"# Transient v1\n",
		);

		// 2. Delete/restore branch: WAL written, then executeProtectedRemove sees diskUnchanged failure (staged-index-changed right after WAL) -> rolls back to committed!
		fs.unlinkSync(
			path.join(box.contentDir, "content/posts/nested-new/transient.md"),
		);
		let stagedCallNum = 0;
		const stageAfterWalGit: GitRepoAdapter = {
			...fake.adapter,
			getStagedFiles() {
				stagedCallNum += 1;
				if (stagedCallNum >= 2) {
					return new Set(["src/content/posts/nested-new/transient.md"]);
				}
				return new Set();
			},
		};
		const delTransientFail = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "unlink",
			sourceFilePath: path.join(
				box.contentDir,
				"content/posts/nested-new/transient.md",
			),
			git: stageAfterWalGit,
			silent: true,
		});
		assert.equal(delTransientFail.ok, false);
		assert.equal(delTransientFail.reason, "staged-index-changed");
		const afterDelRollback = readMaterializationManifest(manifestPath);
		assert.equal(afterDelRollback?.status, "committed");
		assert.equal(afterDelRollback?.pendingOps, undefined);

		// 3. When rollback manifest write itself throws -> MUST NOT swallow error, retains in-progress and reports io-error!
		writeText(
			path.join(box.contentDir, "content/posts/rollback-fail.md"),
			"# Rollback fail\n",
		);
		let manifestWrites = 0;
		const rollbackWriteFail = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: path.join(
				box.contentDir,
				"content/posts/rollback-fail.md",
			),
			git: fake.adapter,
			silent: true,
			writeManifestImpl(mp, m) {
				manifestWrites += 1;
				if (manifestWrites === 2) {
					throw Object.assign(new Error("EIO: disk write error on rollback"), {
						code: "EIO",
					});
				}
				writeManifestAtomic(mp, m);
			},
			copyFileImpl() {
				throw Object.assign(new Error("EBUSY: transient read lock"), {
					code: "EBUSY",
				});
			},
		});
		assert.equal(rollbackWriteFail.ok, false);
		assert.equal(rollbackWriteFail.action, "rejected");
		assert.equal(rollbackWriteFail.reason, "io-error");
		assert.equal(rollbackWriteFail.conflicts.length >= 2, true);
		const stuckManifest = readMaterializationManifest(manifestPath);
		assert.equal(
			stuckManifest?.status,
			"in-progress",
			"failed rollback write must conservatively leave manifest in-progress",
		);
	} finally {
		box.cleanup();
	}
});

test("C04 Batch 1B (K03 + P0-2): CAS source save protects concurrent edits & restores preimage on EBUSY, and TS AST preserves single-line multi-key, space-indented, CRLF & no-trailing-comma configs", async () => {
	const box = createDualSandbox();
	try {
		const wpTpl =
			"export const backgroundWallpaper = {\n\tmode: 'banner',\n};\n";
		const chatTpl = "export const chatConfig = {\n\tenabled: true,\n};\n";
		const friendsTpl = "export const friendsConfig: FriendLink[] = [];\n";
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/backgroundWallpaper.ts": wpTpl,
			"src/config/chatConfig.ts": chatTpl,
			"src/config/friendsConfig.ts": friendsTpl,
		});

		// K03-1: Single-line multi-key wallpaperHuePresets + negative hue + CRLF + comments
		const wpSrcPath = path.join(
			box.contentDir,
			"config/backgroundWallpaper.ts",
		);
		const initialWpSrc =
			"// top comment\r\n" +
			"export const backgroundWallpaper = {\r\n" +
			'  mode: "fullscreen", // keep inline comment\r\n' +
			'  wallpaperHuePresets: { "a.webp": 100, "b.webp": -20.5 },\r\n' +
			"};\r\n";
		// K03-2: Space-indented chatConfig with existing wallpapers (previously duplicated by tab-only regex!)
		const chatSrcPath = path.join(box.contentDir, "config/chatConfig.ts");
		const initialChatSrc =
			"export const chatConfig = {\n" +
			"  enabled: true,\n" +
			"  wallpapers: {\n" +
			"    defaultOpacity: 0.2,\n" +
			'    defaults: { left: "", center: "", right: "", input: "" },\n' +
			"    items: [],\n" +
			"  }\n" +
			"};\n";
		// K03-3: friendsConfig with NO trailing comma & inline comment + URL prefix https://example.com/blog
		const friendsSrcPath = path.join(box.contentDir, "config/friendsConfig.ts");
		const initialFriendsSrc =
			"export const friendsConfig: FriendLink[] = [\n" +
			"  {\n" +
			'    title: "BlogSub",\n' +
			'    siteurl: "https://example.com/blog"\n' +
			"  } // last item comment without trailing comma\n" +
			"];\n";
		writeText(wpSrcPath, initialWpSrc);
		writeText(chatSrcPath, initialChatSrc);
		writeText(friendsSrcPath, initialFriendsSrc);

		const syncRes = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncRes.ok, true);

		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			now: () => 1767225600000,
		});

		// (1) Single-line multi-key read & save preserves BOTH original keys + CRLF + comments
		const readBefore = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readBefore.ok, true);
		if (readBefore.ok) {
			assert.deepEqual(readBefore.presets, { "a.webp": 100, "b.webp": -20.5 });
		}
		const saveWp = await bridge.saveWallpaperHuePresetsToContentSource(
			{
				"c.webp": 240,
			},
			{ baseVersion: readBefore.ok ? readBefore.version : "" },
		);
		assert.equal(saveWp.ok, true);
		const wpAfter = fs.readFileSync(wpSrcPath, "utf8");
		assert.equal(wpAfter.includes("\r\n"), true, "must preserve CRLF EOL");
		assert.equal(wpAfter.includes("// keep inline comment"), true);
		assert.equal(wpAfter.includes("},,"), false, "must not emit double commas");
		const readAfter = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readAfter.ok, true);
		if (readAfter.ok) {
			assert.deepEqual(readAfter.presets, {
				"a.webp": 100,
				"b.webp": -20.5,
				"c.webp": 240,
			});
		}

		// (2) Space-indented chatConfig replaces existing wallpapers cleanly (no duplicate wallpapers property)
		const readChatBefore = bridge.readChatWallpapersFromContentSource();
		assert.equal(readChatBefore.ok, true);
		const saveChat = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.35,
				defaults: { center: "wp-1" },
				items: [
					{
						id: "wp-1",
						slot: "center",
						name: "Space BG $& $$",
						src: "/wallpapers/chat/center/wp-1.webp",
						mode: "wallpaper",
						fit: "cover",
						opacity: 0.35,
						scale: 1,
						offsetX: 0,
						offsetY: 0,
						blurEnabled: false,
						blur: 8,
					},
				],
			},
			{ baseVersion: readChatBefore.ok ? readChatBefore.version : "" },
		);
		assert.equal(saveChat.ok, true);
		const chatAfter = fs.readFileSync(chatSrcPath, "utf8");
		const wpPropMatches = chatAfter.match(/\bwallpapers:\s*\{/g) ?? [];
		assert.equal(
			wpPropMatches.length,
			1,
			"space-indented chatConfig must replace in-place with exactly 1 wallpapers property",
		);
		assert.equal(chatAfter.includes("Space BG $& $$"), true);
		assert.equal(chatAfter.includes("},,"), false);

		// (3) friendsConfig URL prefix anti-false-match + no-trailing-comma insertion before inline comment
		const addPrefixRes = await bridge.addFriendToContentSource({
			title: "RootSite",
			siteurl: "https://example.com",
			auditFilePath: path.join(box.repoRoot, "tmp-friends-audit.json"),
		});
		assert.equal(addPrefixRes.ok, true);
		const friendsAfter = fs.readFileSync(friendsSrcPath, "utf8");
		assert.equal(
			friendsAfter.includes('"https://example.com"'),
			true,
			"adding https://example.com when https://example.com/blog exists must NOT false-match substring",
		);
		assert.equal(
			friendsAfter.includes("// last item comment without trailing comma"),
			true,
		);

		// (4) Concurrent editor save between read & CAS commit MUST fail 409 and preserve external edit verbatim
		const externalEdit = wpAfter.replace(
			"// top comment",
			"// concurrent external user edit",
		);
		const bridgeCasConflict = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			beforeSourceCommit: (filePath) => {
				fs.writeFileSync(filePath, externalEdit, "utf8");
			},
		});
		const readForCas =
			bridgeCasConflict.readWallpaperHuePresetsFromContentSource();
		assert.equal(readForCas.ok, true);
		const casConflictRes =
			await bridgeCasConflict.saveWallpaperHuePresetsToContentSource(
				{
					"d.webp": 180,
				},
				{ baseVersion: readForCas.ok ? readForCas.version : "" },
			);
		assert.equal(casConflictRes.ok, false);
		if (!casConflictRes.ok) {
			assert.equal(casConflictRes.status, 409);
			assert.equal(casConflictRes.reason, "source-concurrently-modified");
		}
		assert.equal(
			fs.readFileSync(wpSrcPath, "utf8"),
			externalEdit,
			"concurrent external edit in content source must NEVER be overwritten",
		);
		// Sync externalEdit to main shadow so subsequent CAS tests start clean
		const syncExt = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			sourceFilePath: wpSrcPath,
			eventKind: "change",
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncExt.ok, true);

		// (5) P0-2: Non-EEXIST installExclusive failure (EBUSY) MUST restore preimagePath back to sourceFilePath (zero ENOENT for watcher!)
		const bridgeEbusy = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			sourceInstallOptions: {
				linkSyncImpl: () => {
					throw Object.assign(new Error("EBUSY: antivirus scan"), {
						code: "EBUSY",
					});
				},
			},
		});
		const readForEbusy = bridgeEbusy.readWallpaperHuePresetsFromContentSource();
		assert.equal(readForEbusy.ok, true);
		const ebusyRes = await bridgeEbusy.saveWallpaperHuePresetsToContentSource(
			{
				"e.webp": 90,
			},
			{ baseVersion: readForEbusy.ok ? readForEbusy.version : "" },
		);
		assert.equal(ebusyRes.ok, false);
		assert.equal(
			fs.existsSync(wpSrcPath),
			true,
			"P0-2: source file must be restored from preimage on non-EEXIST EBUSY install error",
		);
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), externalEdit);
		const configDirFilesAfterEbusy = fs.readdirSync(
			path.join(box.contentDir, "config"),
		);
		assert.equal(
			configDirFilesAfterEbusy.some((f) => f.startsWith(SYNC_TEMP_PREFIX)),
			false,
			"zero SYNC_TEMP_PREFIX leftovers allowed in contentDir after EBUSY restore",
		);

		// (6) P0-2: EEXIST during installExclusive preserves new external file AND backs up old preimage into MAIN repo conflicts/
		const externalRecreated = externalEdit.replace(
			"// concurrent external user edit",
			"// recreated during install",
		);
		const bridgeEexist = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			sourceInstallOptions: {
				linkSyncImpl: (_src, dest) => {
					fs.writeFileSync(dest, externalRecreated, "utf8");
					throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
				},
			},
		});
		const readForEexist =
			bridgeEexist.readWallpaperHuePresetsFromContentSource();
		assert.equal(readForEexist.ok, true);
		const eexistRes = await bridgeEexist.saveWallpaperHuePresetsToContentSource(
			{
				"f.webp": 60,
			},
			{ baseVersion: readForEexist.ok ? readForEexist.version : "" },
		);
		assert.equal(eexistRes.ok, false);
		if (!eexistRes.ok) {
			assert.equal(eexistRes.status, 409);
			assert.equal(eexistRes.reason, "source-concurrently-modified");
			assert.ok(eexistRes.conflictBackupPath);
			assert.equal(
				eexistRes.conflictBackupPath.startsWith(
					path.join(box.repoRoot, ".temp-content-sync", "conflicts"),
				),
				true,
				"conflict backup must be written to main repo .temp-content-sync/conflicts/",
			);
			assert.equal(
				fs.readFileSync(eexistRes.conflictBackupPath, "utf8"),
				externalEdit,
			);
		}
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), externalRecreated);
		const configDirFilesAfterEexist = fs.readdirSync(
			path.join(box.contentDir, "config"),
		);
		assert.equal(
			configDirFilesAfterEexist.some((f) => f.startsWith(SYNC_TEMP_PREFIX)),
			false,
			"zero SYNC_TEMP_PREFIX leftovers allowed in contentDir after conflict backup",
		);

		// (7) Duplicate property & duplicate key rejected fail-closed with 409
		const dupKeyWp =
			'export const backgroundWallpaper = {\n  wallpaperHuePresets: { "x.webp": 1, "x.webp": 2 },\n};\n';
		writeText(wpSrcPath, dupKeyWp);
		const syncDup = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			sourceFilePath: wpSrcPath,
			eventKind: "change",
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncDup.ok, true);
		const dupRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{
				"y.webp": 50,
			},
			{ baseVersion: "v-dup-key" },
		);
		assert.equal(dupRes.ok, false);
		if (!dupRes.ok) {
			assert.equal(dupRes.status, 409);
			assert.equal(dupRes.reason, "duplicate-wallpaper-hue-key");
		}

		// (8) R-C04-B1B P1-3: reject outer computed property key ["wallpaperHuePresets"], getter get wallpapers(), and ...spread fail-closed 409
		const computedKeyWp =
			'export const backgroundWallpaper = {\n  mode: "fullscreen",\n  ["wallpaperHuePresets"]: { "a.webp": 100 },\n};\n';
		writeText(wpSrcPath, computedKeyWp);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: wpSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const computedRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{
				"b.webp": 200,
			},
			{ baseVersion: "v-computed-key" },
		);
		assert.equal(computedRes.ok, false);
		if (!computedRes.ok) {
			assert.equal(computedRes.status, 409);
		}
		assert.equal(
			fs.readFileSync(wpSrcPath, "utf8"),
			computedKeyWp,
			"computed property key config must be rejected untouched (P1-3)",
		);

		const getterChat =
			"export const chatConfig = {\n  enabled: true,\n  get wallpapers() { return { items: [] }; },\n};\n";
		writeText(chatSrcPath, getterChat);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: chatSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const getterRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				items: [],
			},
			{ baseVersion: "v-getter-chat" },
		);
		assert.equal(getterRes.ok, false);
		if (!getterRes.ok) {
			assert.equal(getterRes.status, 409);
		}
		assert.equal(fs.readFileSync(chatSrcPath, "utf8"), getterChat);

		const spreadChat =
			"const base = {};\nexport const chatConfig = {\n  enabled: true,\n  ...base,\n};\n";
		writeText(chatSrcPath, spreadChat);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: chatSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const spreadRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				items: [],
			},
			{ baseVersion: "v-spread-chat" },
		);
		assert.equal(spreadRes.ok, false);
		if (!spreadRes.ok) {
			assert.equal(spreadRes.status, 409);
		}
		assert.equal(fs.readFileSync(chatSrcPath, "utf8"), spreadChat);

		// (9) R-C04-B1B P1-4: error in sha256File(preimagePath) after renameSync MUST restore preimagePath back to sourceFilePath (zero ENOENT!)
		const validWpAgain =
			'export const backgroundWallpaper = {\n  mode: "fullscreen",\n  wallpaperHuePresets: { "k.webp": 120 },\n};\n';
		writeText(wpSrcPath, validWpAgain);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: wpSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const bridgeHashPreFail = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			hashPreimageImpl: () => {
				throw Object.assign(new Error("EBUSY: preimage hash scan"), {
					code: "EBUSY",
				});
			},
		});
		const readForPreHash =
			bridgeHashPreFail.readWallpaperHuePresetsFromContentSource();
		assert.equal(readForPreHash.ok, true);
		const preHashRes =
			await bridgeHashPreFail.saveWallpaperHuePresetsToContentSource(
				{
					"m.webp": 210,
				},
				{ baseVersion: readForPreHash.ok ? readForPreHash.version : "" },
			);
		assert.equal(preHashRes.ok, false);
		if (!preHashRes.ok) {
			assert.equal(preHashRes.status, 409);
			assert.equal(preHashRes.reason, "file-locked");
		}
		assert.equal(
			fs.existsSync(wpSrcPath),
			true,
			"P1-4: sourceFilePath must be restored from preimage if sha256File(preimagePath) throws EBUSY",
		);
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), validWpAgain);
		assert.equal(
			fs
				.readdirSync(path.join(box.contentDir, "config"))
				.some((f) => f.startsWith(SYNC_TEMP_PREFIX)),
			false,
			"P1-4: zero SYNC_TEMP_PREFIX files left in contentDir after preimage restore",
		);

		// (10) R-C04-B1B-R2 P1-1 & R-C04-B1B-R3 P1-1: reject non-static / spread / accessor / unknown-item-key / reserved-key chatConfig.wallpapers initializers fail-closed 409 (zero source mutation)
		const unsafeChatWallpapersCases = [
			"const sharedWallpapers = { items: [] };\nexport const chatConfig = {\n  enabled: true,\n  wallpapers: sharedWallpapers,\n};\n",
			"function buildWallpapers() { return { items: [] }; }\nexport const chatConfig = {\n  enabled: true,\n  wallpapers: buildWallpapers(),\n};\n",
			"const baseWallpapers = { defaultOpacity: 0.2 };\nexport const chatConfig = {\n  enabled: true,\n  wallpapers: { ...baseWallpapers, items: [] },\n};\n",
			"const baseItems = [];\nexport const chatConfig = {\n  enabled: true,\n  wallpapers: { defaultOpacity: 0.2, items: [...baseItems] },\n};\n",
			"export const chatConfig = {\n  enabled: true,\n  wallpapers: { defaultOpacity: 0.2, get items() { return []; } },\n};\n",
			'export const chatConfig = {\n  enabled: true,\n  wallpapers: { defaultOpacity: 0.2, items: [{ id: "x", slot: "center", name: "X", src: "/x.webp", author: "Lengxi", creditUrl: "https://example.com" }] },\n};\n',
			'export const chatConfig = {\n  enabled: true,\n  wallpapers: { defaultOpacity: 0.2, items: [{ id: "x", "__proto__": null }] },\n};\n',
			'export const chatConfig = {\n  enabled: true,\n  wallpapers: { defaultOpacity: 0.2, items: [{ id: "x", constructor: "evil", prototype: 123 }] },\n};\n',
			'export const chatConfig = {\n  enabled: true,\n  wallpapers: { defaultOpacity: 0.2, items: [{ id: "x", opacity: 0.1 + 0.1 }] },\n};\n',
		];
		for (const unsafeCase of unsafeChatWallpapersCases) {
			writeText(chatSrcPath, unsafeCase);
			assert.equal(
				applySinglePathWatcherEvent({
					repoRoot: box.repoRoot,
					contentDir: box.contentDir,
					sourceFilePath: chatSrcPath,
					eventKind: "change",
					git: fake.adapter,
					silent: true,
				}).ok,
				true,
			);
			const rejectedRes = await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.3,
					items: [],
				},
				{ baseVersion: "v-unsafe-chat" },
			);
			assert.equal(rejectedRes.ok, false);
			if (!rejectedRes.ok) {
				assert.equal(rejectedRes.status, 409);
				assert.equal(rejectedRes.reason, "invalid-chat-config-format");
			}
			assert.equal(
				fs.readFileSync(chatSrcPath, "utf8"),
				unsafeCase,
				"P1-1: unsafe chatConfig.wallpapers initializer must remain untouched on 409 reject",
			);
		}

		// Valid static item with thumbSrc + parenthesized `as const` must be accepted AND round-trip persist standard/custom thumbSrc losslessly (R-C04-B1B-R4 P1-1)
		const validThumbChatCase =
			'export const chatConfig = {\n  enabled: true,\n  wallpapers: ({\n    defaultOpacity: 0.2,\n    defaults: { center: "x" },\n    items: [{ id: "x", slot: "center", name: "X", src: "/x.webp", thumbSrc: "/thumbs/x.webp", mode: "wallpaper", fit: "cover", opacity: 0.2, scale: 1, offsetX: 0, offsetY: 0, blurEnabled: false, blur: 8 }],\n  } as const),\n};\n';
		writeText(chatSrcPath, validThumbChatCase);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: chatSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const readValidThumb = bridge.readChatWallpapersFromContentSource();
		assert.equal(readValidThumb.ok, true);
		const validThumbRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.35,
				defaults: { center: "x" },
				items: [
					{
						id: "x",
						slot: "center",
						name: "X",
						src: "/wallpapers/chat/center/x.webp",
						thumbSrc: "/wallpapers/chat/center/thumbs/x.webp",
						mode: "wallpaper",
						fit: "cover",
						opacity: 0.2,
						scale: 1,
						offsetX: 0,
						offsetY: 0,
						blurEnabled: false,
						blur: 8,
					},
					{
						id: "custom-thumb",
						slot: "left",
						name: "CustomThumb",
						src: "/custom/bg.webp",
						thumbSrc: "/custom/thumbs/bg-small.webp",
						mode: "wallpaper",
						fit: "contain",
						opacity: 0.3,
						scale: 1.1,
						offsetX: 5,
						offsetY: -5,
						blurEnabled: true,
						blur: 6,
					},
					{
						id: "no-thumb",
						slot: "right",
						name: "NoThumb",
						src: "/right.webp",
						mode: "sticker",
						fit: "cover",
						opacity: 0.25,
						scale: 1,
						offsetX: 0,
						offsetY: 0,
						blurEnabled: false,
						blur: 0,
					},
				],
			},
			{ baseVersion: readValidThumb.ok ? readValidThumb.version : "" },
		);
		assert.equal(validThumbRes.ok, true);
		const savedChatSrc = fs.readFileSync(chatSrcPath, "utf8");
		const savedChatShadow = fs.readFileSync(
			path.join(box.repoRoot, "src/config/chatConfig.ts"),
			"utf8",
		);
		assert.equal(savedChatShadow, savedChatSrc);
		assert.equal(
			savedChatSrc.includes(
				'thumbSrc: "/wallpapers/chat/center/thumbs/x.webp",',
			),
			true,
			"B1B-R4-P1-1: standard thumbSrc must persist losslessly to disk",
		);
		assert.equal(
			savedChatSrc.includes('thumbSrc: "/custom/thumbs/bg-small.webp",'),
			true,
			"B1B-R4-P1-1: custom non-convention thumbSrc must persist losslessly to disk",
		);
		// Second save on the newly formatted chatConfig.ts (which now contains serialized thumbSrc) must remain accepted
		const secondRoundTripRes =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.4,
					defaults: { center: "x" },
					items: [
						{
							id: "x",
							slot: "center",
							name: "X",
							src: "/wallpapers/chat/center/x.webp",
							thumbSrc: "/wallpapers/chat/center/thumbs/x.webp",
							mode: "wallpaper",
							fit: "cover",
							opacity: 0.2,
							scale: 1,
							offsetX: 0,
							offsetY: 0,
							blurEnabled: false,
							blur: 8,
						},
					],
				},
				{ baseVersion: validThumbRes.ok ? validThumbRes.version : "" },
			);
		assert.equal(secondRoundTripRes.ok, true);
		// D-6 compatibility: item without thumbSrc omits thumbSrc line while item with thumbSrc emits it
		const legacyNoThumbBlock = formatWallpapersTsBlock({
			defaultOpacity: 0.2,
			defaults: { center: "no-thumb" },
			items: [
				{
					id: "no-thumb",
					slot: "center",
					name: "Legacy",
					src: "/legacy.webp",
					mode: "wallpaper",
					fit: "cover",
					opacity: 0.2,
					scale: 1,
					offsetX: 0,
					offsetY: 0,
					blurEnabled: false,
					blur: 8,
				},
			],
		});
		assert.equal(legacyNoThumbBlock.includes("thumbSrc:"), false);
		const withThumbBlock = formatWallpapersTsBlock({
			defaultOpacity: 0.2,
			defaults: { center: "has-thumb" },
			items: [
				{
					id: "has-thumb",
					slot: "center",
					name: "WithThumb",
					src: "/has.webp",
					thumbSrc: "/custom/thumbs/has.webp",
					mode: "wallpaper",
					fit: "cover",
					opacity: 0.2,
					scale: 1,
					offsetX: 0,
					offsetY: 0,
					blurEnabled: false,
					blur: 8,
				},
			],
		});
		assert.equal(
			withThumbBlock.includes('thumbSrc: "/custom/thumbs/has.webp",'),
			true,
		);

		// (11) P2-2 / P2-3 / R3 P2-4: reject reserved hue keys (input 400 & source 409), invalid wallpapers.items (400), and sanitize NaN
		for (const badHueJson of [
			'{"__proto__": 180}',
			'{"constructor": 180}',
			'{"prototype": 180}',
		]) {
			const badHueRes = await bridge.saveWallpaperHuePresetsToContentSource(
				JSON.parse(badHueJson) as Record<string, number>,
			);
			assert.equal(badHueRes.ok, false);
			if (!badHueRes.ok) {
				assert.equal(badHueRes.status, 400);
			}
		}
		const sourceReservedHue =
			'export const backgroundWallpaper = {\n\tmode: "banner",\n\twallpaperHuePresets: {\n\t\t"constructor": 120,\n\t},\n};\n';
		writeText(wpSrcPath, sourceReservedHue);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: wpSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const sourceReservedRes =
			await bridge.saveWallpaperHuePresetsToContentSource(
				{ "ok.webp": 200 },
				{ baseVersion: "v-source-reserved" },
			);
		assert.equal(sourceReservedRes.ok, false);
		if (!sourceReservedRes.ok) {
			assert.equal(sourceReservedRes.status, 409);
		}
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), sourceReservedHue);

		const badItemsRes = await bridge.saveChatWallpapersConfigToContentSource({
			defaultOpacity: 0.2,
			items: [null as unknown as ChatWallpaperItemPayload],
		});
		assert.equal(badItemsRes.ok, false);
		if (!badItemsRes.ok) {
			assert.equal(badItemsRes.status, 400);
			assert.equal(badItemsRes.reason, "invalid-params");
		}
		const badDefaultsRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: [] as unknown as Record<string, string>,
				items: [],
			},
		);
		assert.equal(badDefaultsRes.ok, false);
		if (!badDefaultsRes.ok) {
			assert.equal(badDefaultsRes.status, 400);
		}
		const nanSafeBlock = formatWallpapersTsBlock({
			defaultOpacity: Number("abc"),
			defaults: { center: "a" },
			items: [
				{
					id: "a",
					slot: "center",
					name: "Safe",
					src: "/a.webp",
					mode: "wallpaper",
					fit: "cover",
					opacity: Number("nan"),
					scale: Number.POSITIVE_INFINITY,
					offsetX: Number("x"),
					offsetY: Number("y"),
					blurEnabled: false,
					blur: Number("z"),
				},
			],
		});
		assert.equal(
			nanSafeBlock.includes("NaN") || nanSafeBlock.includes("Infinity"),
			false,
			"P2-3: formatWallpapersTsBlock must never emit NaN or Infinity into TypeScript config",
		);

		// (12) D-6: formatWallpapersTsBlock export remains tab-indented with trailing comma
		const legacyFormatted = formatWallpapersTsBlock({
			defaultOpacity: 0.25,
			defaults: { center: "a" },
			items: [],
		});
		assert.equal(legacyFormatted.startsWith("\twallpapers: {"), true);
		assert.equal(legacyFormatted.endsWith("\t},"), true);
	} finally {
		box.cleanup();
	}
});

test("C04 Batch 1B (K05 + D-6): acquires op.lock BEFORE mutating contentDir (zero source edit on 409) and converges partial-completion retries idempotently without watcher", async () => {
	const box = createDualSandbox();
	try {
		const wpTpl =
			"export const backgroundWallpaper = {\n\tmode: 'banner',\n};\n";
		const chatTpl = "export const chatConfig = {\n\tenabled: true,\n};\n";
		const friendsTpl = "export const friendsConfig: FriendLink[] = [];\n";
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/backgroundWallpaper.ts": wpTpl,
			"src/config/chatConfig.ts": chatTpl,
			"src/config/friendsConfig.ts": friendsTpl,
		});

		const wpSrcPath = path.join(
			box.contentDir,
			"config/backgroundWallpaper.ts",
		);
		const chatSrcPath = path.join(box.contentDir, "config/chatConfig.ts");
		const friendsSrcPath = path.join(box.contentDir, "config/friendsConfig.ts");
		const wpInitial =
			'export const backgroundWallpaper = {\n\tmode: "banner",\n\twallpaperHuePresets: {\n\t\t"a.webp": 100,\n\t},\n};\n';
		const chatInitial = "export const chatConfig = {\n\tenabled: true,\n};\n";
		const friendsInitial = "export const friendsConfig: FriendLink[] = [];\n";
		writeText(wpSrcPath, wpInitial);
		writeText(chatSrcPath, chatInitial);
		writeText(friendsSrcPath, friendsInitial);

		const syncRes = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(syncRes.ok, true);

		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			now: () => 1767225600000,
		});

		// (1) External writer holds op.lock -> ALL 4 write APIs return 409 file-locked with ZERO source changes & ZERO temp files
		const externalLock = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(externalLock.ok, true);
		try {
			const wpLocked = await bridge.saveWallpaperHuePresetsToContentSource(
				{
					"b.webp": 200,
				},
				{ baseVersion: "v-locked" },
			);
			assert.equal(wpLocked.ok, false);
			if (!wpLocked.ok) {
				assert.equal(wpLocked.status, 409);
				assert.equal(wpLocked.reason, "file-locked");
			}
			assert.equal(
				fs.readFileSync(wpSrcPath, "utf8"),
				wpInitial,
				"K05: contentDir backgroundWallpaper.ts must remain untouched when op.lock is busy",
			);

			const friendLocked = await bridge.addFriendToContentSource({
				title: "LockedFriend",
				siteurl: "https://locked.example.com",
				auditFilePath: path.join(box.repoRoot, "tmp-k05-audit.json"),
			});
			assert.equal(friendLocked.ok, false);
			if (!friendLocked.ok) {
				assert.equal(friendLocked.status, 409);
				assert.equal(friendLocked.reason, "file-locked");
			}
			assert.equal(
				fs.readFileSync(friendsSrcPath, "utf8"),
				friendsInitial,
				"K05: contentDir friendsConfig.ts must remain untouched when op.lock is busy",
			);
			assert.equal(
				fs.existsSync(path.join(box.repoRoot, "tmp-k05-audit.json")),
				false,
				"audit file must not be written on 409",
			);

			const chatLocked = await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.2,
					items: [],
				},
				{ baseVersion: "v-locked" },
			);
			assert.equal(chatLocked.ok, false);
			if (!chatLocked.ok) {
				assert.equal(chatLocked.status, 409);
				assert.equal(chatLocked.reason, "file-locked");
			}
			assert.equal(fs.readFileSync(chatSrcPath, "utf8"), chatInitial);

			const uploadLocked = await bridge.uploadChatWallpaperToContentSource({
				slot: "center",
				name: "locked-bg",
				dataUrl: "data:image/png;base64,iVBORw0KGgo=",
				encoder: {
					encodeMain: async (_b, _s, out) => writeText(out, "MAIN-LOCKED"),
					encodeThumb: async (_b, out) => writeText(out, "THUMB-LOCKED"),
				},
			});
			assert.equal(uploadLocked.ok, false);
			if (!uploadLocked.ok) {
				assert.equal(uploadLocked.status, 409);
				assert.equal(uploadLocked.reason, "file-locked");
			}
			const uploadDir = path.join(
				box.contentDir,
				"public/wallpapers/chat/center",
			);
			const remainingInUploadDir = fs.existsSync(uploadDir)
				? fs.readdirSync(uploadDir).filter((f) => f !== "thumbs")
				: [];
			assert.deepEqual(
				remainingInUploadDir,
				[],
				"K05 + P2-2: temp upload files must be cleaned on 409 file-locked",
			);
			const thumbsDir = path.join(uploadDir, "thumbs");
			const remainingInThumbsDir = fs.existsSync(thumbsDir)
				? fs.readdirSync(thumbsDir)
				: [];
			assert.deepEqual(
				remainingInThumbsDir,
				[],
				"K05 + P2-2: thumbs temp upload files must also be cleaned on 409 file-locked",
			);
		} finally {
			if (externalLock.ok) externalLock.release();
		}

		// (1b) R-C04-B1B P1-2: checkDestShadowCleanForApiWrite rejects materializedSha256=null AND missing untracked-in-manifest tracked file BEFORE mutating contentDir!
		const manifestNow = readMaterializationManifest(manifestPath);
		assert.ok(manifestNow);
		const savedWpEntry =
			manifestNow.entries["src/config/backgroundWallpaper.ts"];
		const savedChatEntry = manifestNow.entries["src/config/chatConfig.ts"];
		assert.ok(savedWpEntry);
		assert.ok(savedChatEntry);
		// Path A: materializedSha256 = null on non-deleted-preset entry
		manifestNow.entries["src/config/backgroundWallpaper.ts"] = {
			...savedWpEntry,
			materializedSha256: null,
		};
		// Path B: tracked file absent from manifest AND deleted in main repo worktree
		delete manifestNow.entries["src/config/chatConfig.ts"];
		writeManifestAtomic(manifestPath, manifestNow);
		const mainChatFull = path.join(box.repoRoot, "src/config/chatConfig.ts");
		const savedMainChatText = fs.readFileSync(mainChatFull, "utf8");
		fs.unlinkSync(mainChatFull);

		const nullHashWriteRes =
			await bridge.saveWallpaperHuePresetsToContentSource(
				{
					"null-check.webp": 150,
				},
				{ baseVersion: "v-null-hash" },
			);
		assert.equal(nullHashWriteRes.ok, false);
		if (!nullHashWriteRes.ok) {
			assert.equal(nullHashWriteRes.status, 409);
			assert.equal(nullHashWriteRes.reason, "modified-since-sync");
		}
		assert.equal(
			fs.readFileSync(wpSrcPath, "utf8"),
			wpInitial,
			"P1-2 Path A: contentDir backgroundWallpaper.ts must remain untouched when manifest materializedSha256 is null",
		);

		const missingTrackedRes =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.3,
					items: [],
				},
				{ baseVersion: "v-missing-tracked" },
			);
		assert.equal(missingTrackedRes.ok, false);
		if (!missingTrackedRes.ok) {
			assert.equal(missingTrackedRes.status, 409);
			assert.equal(missingTrackedRes.reason, "dirty-tracked-file");
		}
		assert.equal(
			fs.readFileSync(chatSrcPath, "utf8"),
			chatInitial,
			"P1-2 Path B: contentDir chatConfig.ts must remain untouched when tracked template is missing from worktree and manifest",
		);

		// Restore manifest & main chat file for idempotent retry sub-tests
		writeText(mainChatFull, savedMainChatText);
		manifestNow.entries["src/config/backgroundWallpaper.ts"] = savedWpEntry;
		manifestNow.entries["src/config/chatConfig.ts"] = savedChatEntry;
		writeManifestAtomic(manifestPath, manifestNow);

		// (2) Partial-completion idempotent retry (NO watcher!):
		//     Simulate prior run already wrote friend to contentDir/config/friendsConfig.ts,
		//     while main repo src/config/friendsConfig.ts still holds old content.
		const partialFriendsSrc =
			"export const friendsConfig: FriendLink[] = [\n" +
			"\t{\n" +
			'\t\ttitle: "PartialFriend",\n' +
			'\t\tsiteurl: "https://partial.example.com",\n' +
			"\t},\n" +
			"];\n";
		writeText(friendsSrcPath, partialFriendsSrc);
		assert.notEqual(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/friendsConfig.ts"),
				"utf8",
			),
			partialFriendsSrc,
		);

		const retryRes = await bridge.addFriendToContentSource({
			title: "PartialFriend",
			siteurl: "https://partial.example.com",
			auditFilePath: path.join(box.repoRoot, "tmp-k05-audit.json"),
		});
		assert.equal(retryRes.ok, true);
		if (retryRes.ok) {
			assert.ok(
				retryRes.syncResult,
				"K05: idempotent retry MUST still execute managed sync rather than returning syncResult=null",
			);
			assert.equal(retryRes.syncResult.ok, true);
			assert.equal(retryRes.syncResult.action, "copied");
		}
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/friendsConfig.ts"),
				"utf8",
			),
			partialFriendsSrc,
			"main repo shadow must converge byte-for-byte with source after idempotent retry",
		);

		// (3) Idempotent retry on saveWallpaperHuePresetsToContentSource when source already holds target values (no watcher!)
		const reloadCalls: string[] = [];
		const bridgeWithReload = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			onConfigReload: (p) => reloadCalls.push(p),
		});
		const partialWpBaseVersion = crypto
			.createHash("sha256")
			.update(wpInitial)
			.digest("hex");
		const partialWpSrc =
			'export const backgroundWallpaper = {\n\tmode: "banner",\n\twallpaperHuePresets: {\n\t\t"a.webp": 100,\n\t\t"partial.webp": 270,\n\t},\n};\n';
		writeText(wpSrcPath, partialWpSrc);
		const wpRetryRes =
			await bridgeWithReload.saveWallpaperHuePresetsToContentSource(
				{
					"partial.webp": 270,
				},
				{
					baseVersion: partialWpBaseVersion,
					basePresets: { "partial.webp": null },
				},
			);
		assert.equal(wpRetryRes.ok, true);
		if (wpRetryRes.ok) {
			assert.equal(wpRetryRes.syncResult.action, "copied");
		}
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
				"utf8",
			),
			partialWpSrc,
		);
		assert.equal(reloadCalls.length, 1);
		// Second identical call hits skipped-identical and does NOT trigger duplicate reload
		const wpSkipRes =
			await bridgeWithReload.saveWallpaperHuePresetsToContentSource(
				{
					"partial.webp": 270,
				},
				{
					baseVersion: wpRetryRes.ok ? wpRetryRes.version : "",
				},
			);
		assert.equal(wpSkipRes.ok, true);
		if (wpSkipRes.ok) {
			assert.equal(wpSkipRes.syncResult.action, "skipped-identical");
		}
		assert.equal(reloadCalls.length, 1);

		// (4) R-C04-B1B-R3 P1-2: Windows/POSIX ancestor regular-file collision MUST 409 directory-collision BEFORE writing/mkdir in contentDir
		const repoWallpapersBlocker = path.join(
			box.repoRoot,
			"public",
			"wallpapers",
		);
		writeText(repoWallpapersBlocker, "regular-file-occupying-wallpapers-dir\n");
		const contentChatRightDir = path.join(
			box.contentDir,
			"public",
			"wallpapers",
			"chat",
			"right",
		);
		assert.equal(fs.existsSync(contentChatRightDir), false);
		let encoderCalled = false;
		const ancestorCollisionRes =
			await bridge.uploadChatWallpaperToContentSource({
				slot: "right",
				name: "BlockedByAncestorFile",
				dataUrl:
					"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
				encoder: {
					encodeMain: async (_buf, _slot, outPath) => {
						encoderCalled = true;
						writeText(outPath, "main-webp");
					},
					encodeThumb: async (_buf, outPath) => {
						encoderCalled = true;
						writeText(outPath, "thumb-webp");
					},
				},
			});
		assert.equal(ancestorCollisionRes.ok, false);
		if (!ancestorCollisionRes.ok) {
			assert.equal(ancestorCollisionRes.status, 409);
			assert.equal(ancestorCollisionRes.reason, "directory-collision");
		}
		assert.equal(
			encoderCalled,
			false,
			"B1B-R3-P1-2: must abort with 409 directory-collision before encoding or touching contentDir",
		);
		assert.equal(
			fs.existsSync(contentChatRightDir),
			false,
			"B1B-R3-P1-2: zero files or slot directories may be created inside contentDir on ancestor collision",
		);
		fs.unlinkSync(repoWallpapersBlocker);

		// (5) R-C04-B1B-R3 P2-1: comments inside empty array/object literals are preserved on first insert
		const commentedEmptyFriends =
			"export const friendsConfig: FriendLink[] = [\n\t// keep todo comment\n];\n";
		writeText(friendsSrcPath, commentedEmptyFriends);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: friendsSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const keepCommentFriendRes = await bridge.addFriendToContentSource({
			title: "CommentKeeper",
			siteurl: "https://keeper.example.com",
			auditFilePath: path.join(box.repoRoot, "tmp-k05-comment-audit.json"),
		});
		assert.equal(keepCommentFriendRes.ok, true);
		assert.equal(
			fs.readFileSync(friendsSrcPath, "utf8").includes("// keep todo comment"),
			true,
			"P2-1: empty friendsConfig inner comment must be preserved on first insert",
		);

		const commentedEmptyWp =
			"export const backgroundWallpaper = {\n\t// keep empty wallpaper comment\n};\n";
		writeText(wpSrcPath, commentedEmptyWp);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: wpSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const readCommentEmptyWp =
			bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(readCommentEmptyWp.ok, true);
		const keepCommentWpRes =
			await bridge.saveWallpaperHuePresetsToContentSource(
				{
					"first.webp": 210,
				},
				{
					baseVersion: readCommentEmptyWp.ok ? readCommentEmptyWp.version : "",
				},
			);
		assert.equal(keepCommentWpRes.ok, true);
		assert.equal(
			fs
				.readFileSync(wpSrcPath, "utf8")
				.includes("// keep empty wallpaper comment"),
			true,
			"P2-1: empty backgroundWallpaper inner comment must be preserved on first insert",
		);

		// Also cover single-line `[/* keep */]` and same-line multi-line CRLF `[\r\n\t/* keep */ ]` forms (R-C04-B1B-R4 P2-2)
		const singleLineCommentFriends =
			"export const friendsConfig: FriendLink[] = [/* keep single */];\n";
		writeText(friendsSrcPath, singleLineCommentFriends);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: friendsSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const singleCommentRes = await bridge.addFriendToContentSource({
			title: "SingleLineKeeper",
			siteurl: "https://single.example.com",
			auditFilePath: path.join(box.repoRoot, "tmp-k05-single-audit.json"),
		});
		assert.equal(singleCommentRes.ok, true);
		assert.equal(
			fs.readFileSync(friendsSrcPath, "utf8").includes("/* keep single */"),
			true,
		);

		const sameLineCloseCrlfFriends =
			"export const friendsConfig: FriendLink[] = [\r\n\t/* keep crlf */ ];\r\n";
		writeText(friendsSrcPath, sameLineCloseCrlfFriends);
		assert.equal(
			applySinglePathWatcherEvent({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				sourceFilePath: friendsSrcPath,
				eventKind: "change",
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		const sameLineCloseRes = await bridge.addFriendToContentSource({
			title: "CrlfKeeper",
			siteurl: "https://crlf.example.com",
			auditFilePath: path.join(box.repoRoot, "tmp-k05-crlf-audit.json"),
		});
		assert.equal(sameLineCloseRes.ok, true);
		const savedCrlfFriends = fs.readFileSync(friendsSrcPath, "utf8");
		assert.equal(savedCrlfFriends.includes("/* keep crlf */"), true);
		assert.equal(savedCrlfFriends.includes("\r\n"), true);
	} finally {
		box.cleanup();
	}
});

test("C05 Batch 1A (R05-02): staged renames protect both old and new paths across same-dir, cross-dir, space & non-ASCII names in first takeover and preimage reconciliation, and unborn HEAD fails closed on corrupt index", () => {
	const gitExec = (cwd: string, args: string[]) =>
		execFileSync("git", args, {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		});

	// 1. First takeover + real staged renames (same-dir, cross-dir, leading-space + Chinese non-ASCII)
	const box1 = createDualSandbox();
	try {
		gitExec(box1.repoRoot, ["init"]);
		gitExec(box1.repoRoot, ["config", "user.email", "test@example.com"]);
		gitExec(box1.repoRoot, ["config", "user.name", "Test User"]);
		gitExec(box1.repoRoot, ["config", "core.autocrlf", "false"]);
		// Force rename detection on in repo config to prove --no-renames + -c diff.renames=false overrides it
		gitExec(box1.repoRoot, ["config", "diff.renames", "true"]);

		const sameOld = "src/content/posts/same-dir-old.md";
		const sameNew = "src/content/posts/same-dir-new.md";
		const crossOld = "src/content/posts/dir-a/cross-old.md";
		const crossNew = "src/content/posts/dir-b/cross-new.md";
		const unicodeOld = "src/content/posts/ 手账 空格旧稿.md";
		const unicodeNew = "src/content/posts/归档 目录/ 手账 空格新稿.md";
		const unrelatedRel = "src/content/posts/unrelated-clean.md";

		const sharedBodySame =
			"# Same Dir Post\nLine 1\nLine 2\nLine 3\nIdentical body for R100 rename detection.\n";
		const sharedBodyCross =
			"# Cross Dir Post\nAlpha\nBeta\nGamma\nIdentical body for cross-dir rename detection.\n";
		const sharedBodyUnicode =
			"# 手账 空格与非ASCII\n内容一\n内容二\n内容三\n用于验证 NUL 边界与无 trim 保留。\n";

		writeText(path.join(box1.repoRoot, sameOld), sharedBodySame);
		writeText(path.join(box1.repoRoot, crossOld), sharedBodyCross);
		writeText(path.join(box1.repoRoot, unicodeOld), sharedBodyUnicode);
		writeText(
			path.join(box1.repoRoot, unrelatedRel),
			"# Unrelated HEAD preset\n",
		);
		gitExec(box1.repoRoot, ["add", "."]);
		gitExec(box1.repoRoot, ["commit", "-m", "initial tracked posts"]);

		// Stage renames across same-dir, cross-dir, and space + non-ASCII names
		fs.mkdirSync(path.join(box1.repoRoot, "src/content/posts/dir-b"), {
			recursive: true,
		});
		fs.mkdirSync(path.join(box1.repoRoot, "src/content/posts/归档 目录"), {
			recursive: true,
		});
		gitExec(box1.repoRoot, ["mv", sameOld, sameNew]);
		gitExec(box1.repoRoot, ["mv", crossOld, crossNew]);
		gitExec(box1.repoRoot, ["mv", unicodeOld, unicodeNew]);

		// Falsifiable check: raw git diff --cached --name-only HEAD (without --no-renames) drops all 3 old paths!
		const legacyNameOnly = gitExec(box1.repoRoot, [
			"-c",
			"core.quotepath=false",
			"diff",
			"--cached",
			"--name-only",
			"HEAD",
		]);
		assert.equal(legacyNameOnly.includes(sameOld), false);
		assert.equal(legacyNameOnly.includes(crossOld), false);
		assert.equal(legacyNameOnly.includes(unicodeOld), false);

		// Fixed adapter MUST include BOTH old and new paths with exact spacing & non-ASCII intact
		const realGit = createGitRepoAdapter(box1.repoRoot);
		const staged = realGit.getStagedFiles();
		for (const p of [
			sameOld,
			sameNew,
			crossOld,
			crossNew,
			unicodeOld,
			unicodeNew,
		]) {
			assert.equal(
				staged.has(p),
				true,
				`getStagedFiles() must protect renamed path: ${JSON.stringify(p)}`,
			);
		}
		assert.equal(staged.has(unrelatedRel), false);

		const indexStatusBefore = gitExec(box1.repoRoot, [
			"-c",
			"core.quotepath=false",
			"diff",
			"--cached",
			"--name-status",
			"HEAD",
		]);

		// Content repo still carries the 3 old paths plus an unrelated update
		writeText(
			path.join(box1.contentDir, "content/posts/same-dir-old.md"),
			"# Content tries to recreate sameOld\n",
		);
		writeText(
			path.join(box1.contentDir, "content/posts/dir-a/cross-old.md"),
			"# Content tries to recreate crossOld\n",
		);
		writeText(
			path.join(box1.contentDir, "content/posts/ 手账 空格旧稿.md"),
			"# Content tries to recreate unicodeOld\n",
		);
		writeText(
			path.join(box1.contentDir, "content/posts/unrelated-clean.md"),
			"# Unrelated updated from content\n",
		);

		const firstTakeover = syncContentWorkspace({
			repoRoot: box1.repoRoot,
			contentDir: box1.contentDir,
			git: realGit,
			silent: true,
		});
		assert.equal(firstTakeover.ok, false);
		assert.equal(firstTakeover.reason, "conflicts");
		for (const oldPath of [sameOld, crossOld, unicodeOld]) {
			assert.equal(
				firstTakeover.conflicts.some(
					(c) => c.relPath === oldPath && c.reason === "staged-index-changed",
				),
				true,
				`first takeover must report staged-index-changed for ${oldPath}`,
			);
			assert.equal(
				fs.existsSync(path.join(box1.repoRoot, oldPath)),
				false,
				`renamed old path MUST NOT be recreated on disk: ${oldPath}`,
			);
		}
		// Staged Git index must remain completely intact
		assert.equal(
			gitExec(box1.repoRoot, [
				"-c",
				"core.quotepath=false",
				"diff",
				"--cached",
				"--name-status",
				"HEAD",
			]),
			indexStatusBefore,
		);

		// Unrelated non-conflicting content repo (without the 3 renamed old paths) syncs cleanly under normal rules
		fs.unlinkSync(path.join(box1.contentDir, "content/posts/same-dir-old.md"));
		fs.unlinkSync(
			path.join(box1.contentDir, "content/posts/dir-a/cross-old.md"),
		);
		fs.unlinkSync(
			path.join(box1.contentDir, "content/posts/ 手账 空格旧稿.md"),
		);
		const unrelatedSync = syncContentWorkspace({
			repoRoot: box1.repoRoot,
			contentDir: box1.contentDir,
			git: realGit,
			silent: true,
		});
		// Note: new paths are staged in cleanable posts/ so only cleanable staged new paths conflict unless excluded;
		// verify unrelated path works cleanly when mapped outside the staged posts or via single-path watcher!
		assert.equal(unrelatedSync.ok, false);
		for (const newPath of [sameNew, crossNew, unicodeNew]) {
			assert.equal(
				unrelatedSync.conflicts.some(
					(c) => c.relPath === newPath && c.reason === "staged-index-changed",
				),
				true,
				`staged new path in cleanable scope must also be protected: ${newPath}`,
			);
		}
		// Unrelated path itself has zero conflict
		assert.equal(
			unrelatedSync.conflicts.some((c) => c.relPath === unrelatedRel),
			false,
		);
	} finally {
		box1.cleanup();
	}

	// 2. Interrupted in-progress reconciliation with preimages (mixed: 3 staged-renamed old paths + 1 unrelated pendingOp)
	const box2 = createDualSandbox();
	try {
		gitExec(box2.repoRoot, ["init"]);
		gitExec(box2.repoRoot, ["config", "user.email", "test@example.com"]);
		gitExec(box2.repoRoot, ["config", "user.name", "Test User"]);
		gitExec(box2.repoRoot, ["config", "core.autocrlf", "false"]);
		gitExec(box2.repoRoot, ["config", "diff.renames", "true"]);

		const sameOld = "src/content/posts/reconcile-old.md";
		const sameNew = "src/content/posts/reconcile-new.md";
		const crossOld = "src/content/posts/sub-a/cross-rec-old.md";
		const crossNew = "src/content/posts/sub-b/cross-rec-new.md";
		const unicodeOld = "src/content/posts/ 恢复 空格旧稿.md";
		const unicodeNew = "src/content/posts/目标 目录/ 恢复 空格新稿.md";
		const unrelatedRel = "src/content/posts/unrelated-pending.md";

		const bodySame = "# Reconcile Same\n1\n2\n3\n4\n";
		const bodyCross = "# Reconcile Cross\nA\nB\nC\nD\n";
		const bodyUnicode = "# 恢复 空格与中文\n甲\n乙\n丙\n丁\n";
		const bodyUnrelated = "# Unrelated Pending Original\n";

		writeText(path.join(box2.repoRoot, sameOld), bodySame);
		writeText(path.join(box2.repoRoot, crossOld), bodyCross);
		writeText(path.join(box2.repoRoot, unicodeOld), bodyUnicode);
		writeText(path.join(box2.repoRoot, unrelatedRel), bodyUnrelated);
		gitExec(box2.repoRoot, ["add", "."]);
		gitExec(box2.repoRoot, ["commit", "-m", "base commit"]);
		const baseHead = gitExec(box2.repoRoot, ["rev-parse", "HEAD"]).trim();

		// Stage renames so old paths vanish from worktree while renamed into new paths
		fs.mkdirSync(path.join(box2.repoRoot, "src/content/posts/sub-b"), {
			recursive: true,
		});
		fs.mkdirSync(path.join(box2.repoRoot, "src/content/posts/目标 目录"), {
			recursive: true,
		});
		gitExec(box2.repoRoot, ["mv", sameOld, sameNew]);
		gitExec(box2.repoRoot, ["mv", crossOld, crossNew]);
		gitExec(box2.repoRoot, ["mv", unicodeOld, unicodeNew]);

		// Simulate preimage crash on unrelated file (dest moved to preimage)
		fs.unlinkSync(path.join(box2.repoRoot, unrelatedRel));

		const preSameRel = ".temp-content-sync/preimages/r05-02-same.pre";
		const preCrossRel = ".temp-content-sync/preimages/r05-02-cross.pre";
		const preUnicodeRel = ".temp-content-sync/preimages/r05-02-unicode.pre";
		const preUnrelatedRel = ".temp-content-sync/preimages/r05-02-unrelated.pre";
		writeText(path.join(box2.repoRoot, preSameRel), bodySame);
		writeText(path.join(box2.repoRoot, preCrossRel), bodyCross);
		writeText(path.join(box2.repoRoot, preUnicodeRel), bodyUnicode);
		writeText(path.join(box2.repoRoot, preUnrelatedRel), bodyUnrelated);

		const manifestPath = path.join(box2.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const inProgressManifest: ContentMaterializationManifest = {
			version: 2,
			status: "in-progress",
			revision: 3,
			operation: "sync",
			updatedAt: "2026-01-01T00:00:00.000Z",
			baselineHead: baseHead,
			contentDir: box2.contentDir,
			mappingTargets: ["src/content", "src/config", "public"],
			entries: {
				[sameOld]: {
					relPath: sameOld,
					origin: "overwritten-tracked",
					materializedSha256: sha256Text(bodySame),
				},
				[crossOld]: {
					relPath: crossOld,
					origin: "overwritten-tracked",
					materializedSha256: sha256Text(bodyCross),
				},
				[unicodeOld]: {
					relPath: unicodeOld,
					origin: "overwritten-tracked",
					materializedSha256: sha256Text(bodyUnicode),
				},
				[unrelatedRel]: {
					relPath: unrelatedRel,
					origin: "overwritten-tracked",
					materializedSha256: sha256Text(bodyUnrelated),
				},
			},
			pendingOps: [
				{
					relPath: sameOld,
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text(bodySame),
					targetSha256: sha256Text("# target same\n"),
					preimageRelPath: preSameRel,
				},
				{
					relPath: crossOld,
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text(bodyCross),
					targetSha256: sha256Text("# target cross\n"),
					preimageRelPath: preCrossRel,
				},
				{
					relPath: unicodeOld,
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text(bodyUnicode),
					targetSha256: sha256Text("# target unicode\n"),
					preimageRelPath: preUnicodeRel,
				},
				{
					relPath: unrelatedRel,
					op: "copy",
					origin: "overwritten-tracked",
					priorSha256: sha256Text(bodyUnrelated),
					targetSha256: sha256Text("# target unrelated\n"),
					preimageRelPath: preUnrelatedRel,
				},
			],
			createdDirs: [],
		};
		writeManifestAtomic(manifestPath, inProgressManifest);

		const indexBeforeReconcile = gitExec(box2.repoRoot, [
			"-c",
			"core.quotepath=false",
			"diff",
			"--cached",
			"--name-status",
			"HEAD",
		]);
		const realGit2 = createGitRepoAdapter(box2.repoRoot);

		// Run syncContentWorkspace to trigger reconcileInProgressManifest
		const recSync = syncContentWorkspace({
			repoRoot: box2.repoRoot,
			contentDir: box2.contentDir,
			git: realGit2,
			silent: true,
		});
		assert.equal(recSync.ok, false);
		assert.equal(recSync.reason, "conflicts");

		// All 3 renamed old paths MUST be frozen: target still missing, preimage intact, pendingOp retained, staged index untouched
		for (const [oldPath, preRel, origBody] of [
			[sameOld, preSameRel, bodySame],
			[crossOld, preCrossRel, bodyCross],
			[unicodeOld, preUnicodeRel, bodyUnicode],
		] as const) {
			assert.equal(
				recSync.conflicts.some(
					(c) => c.relPath === oldPath && c.reason === "staged-index-changed",
				),
				true,
				`reconciliation must flag staged-index-changed for ${oldPath}`,
			);
			assert.equal(
				fs.existsSync(path.join(box2.repoRoot, oldPath)),
				false,
				`reconciliation must NEVER write preimage back to renamed old path ${oldPath}`,
			);
			assert.equal(
				fs.readFileSync(path.join(box2.repoRoot, preRel), "utf8"),
				origBody,
				`preimage for ${oldPath} must remain intact`,
			);
		}
		assert.equal(
			gitExec(box2.repoRoot, [
				"-c",
				"core.quotepath=false",
				"diff",
				"--cached",
				"--name-status",
				"HEAD",
			]),
			indexBeforeReconcile,
		);

		// Manifest MUST remain in-progress with all 3 frozen pendingOps intact
		const afterRecManifest = readMaterializationManifest(manifestPath);
		assert.equal(afterRecManifest?.status, "in-progress");
		const frozenRels = new Set(
			(afterRecManifest?.pendingOps ?? []).map((o) => o.relPath),
		);
		assert.equal(frozenRels.has(sameOld), true);
		assert.equal(frozenRels.has(crossOld), true);
		assert.equal(frozenRels.has(unicodeOld), true);

		// Meanwhile, the unrelated non-staged pendingOp reconciled cleanly per normal rules with zero conflicts!
		assert.equal(
			recSync.conflicts.some((c) => c.relPath === unrelatedRel),
			false,
		);
		assert.equal(
			fs.readFileSync(path.join(box2.repoRoot, unrelatedRel), "utf8"),
			bodyUnrelated,
			"unrelated non-staged pendingOp must still restore cleanly from preimage",
		);
		assert.equal(
			fs.existsSync(path.join(box2.repoRoot, preUnrelatedRel)),
			false,
			"unrelated preimage should be consumed after clean restore",
		);

		// Reset reconciliation also freezes all 3 renamed old paths without mutating targets, preimages, index, or WAL
		const recReset = resetContentWorkspace({
			repoRoot: box2.repoRoot,
			git: realGit2,
			silent: true,
		});
		assert.equal(recReset.ok, false);
		assert.equal(recReset.reason, "conflicts");
		for (const [oldPath, preRel, origBody] of [
			[sameOld, preSameRel, bodySame],
			[crossOld, preCrossRel, bodyCross],
			[unicodeOld, preUnicodeRel, bodyUnicode],
		] as const) {
			assert.equal(
				recReset.conflicts.some(
					(c) => c.relPath === oldPath && c.reason === "staged-index-changed",
				),
				true,
			);
			assert.equal(fs.existsSync(path.join(box2.repoRoot, oldPath)), false);
			assert.equal(
				fs.readFileSync(path.join(box2.repoRoot, preRel), "utf8"),
				origBody,
			);
		}
		assert.equal(
			readMaterializationManifest(manifestPath)?.status,
			"in-progress",
		);
		assert.equal(
			gitExec(box2.repoRoot, [
				"-c",
				"core.quotepath=false",
				"diff",
				"--cached",
				"--name-status",
				"HEAD",
			]),
			indexBeforeReconcile,
		);
	} finally {
		box2.cleanup();
	}

	// 3. Unborn HEAD (0-commit repo): preserves leading space & non-ASCII in staged paths, and FAILS CLOSED (throws) on corrupt .git/index!
	const box3 = createDualSandbox();
	try {
		gitExec(box3.repoRoot, ["init"]);
		gitExec(box3.repoRoot, ["config", "user.email", "test@example.com"]);
		gitExec(box3.repoRoot, ["config", "user.name", "Test User"]);
		gitExec(box3.repoRoot, ["config", "core.autocrlf", "false"]);

		const unbornGit = createGitRepoAdapter(box3.repoRoot);
		assert.equal(unbornGit.getHeadCommit(), null);
		assert.equal(unbornGit.getTrackedFiles().size, 0);
		assert.equal(unbornGit.getStagedFiles().size, 0);
		assert.equal(unbornGit.getWorktreeModifiedFiles().size, 0);
		assert.equal(unbornGit.getUntrackedNonIgnoredFiles?.().size, 0);

		const unbornUnicodeRel = "src/content/posts/ 未提交 中文空格.md";
		writeText(path.join(box3.repoRoot, unbornUnicodeRel), "# Unborn staged\n");
		gitExec(box3.repoRoot, ["add", unbornUnicodeRel]);
		assert.equal(unbornGit.getStagedFiles().has(unbornUnicodeRel), true);
		assert.equal(unbornGit.getTrackedFiles().has(unbornUnicodeRel), true);

		// Corrupt .git/index on unborn HEAD repo -> MUST throw (never swallow error into empty Set!)
		fs.writeFileSync(
			path.join(box3.repoRoot, ".git/index"),
			"CORRUPT_UNBORN_INDEX",
		);
		assert.throws(() => unbornGit.getTrackedFiles());
		assert.throws(() => unbornGit.getStagedFiles());
		assert.throws(() => unbornGit.getWorktreeModifiedFiles());
		assert.throws(() => unbornGit.getUntrackedNonIgnoredFiles?.());
	} finally {
		box3.cleanup();
	}
});

test("C05 Batch 1A (R05-03): atomic reclaim gate op.lock.reclaim.gate serializes hardlink-fallback publish and explicit recovery, prevents dual writers, renders reclaim-busy diagnostics, and enforces recoverStaleReclaimLock secondCheck", () => {
	const box = createDualSandbox();
	try {
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const syncStateDir = path.join(box.repoRoot, ".temp-content-sync");
		const lockPath = path.join(syncStateDir, "op.lock");
		const reclaimLockPath = path.join(syncStateDir, "op.lock.reclaim");
		const gatePath = path.join(syncStateDir, "op.lock.reclaim.gate");
		const emptySha = crypto
			.createHash("sha256")
			.update(Buffer.alloc(0))
			.digest("hex");

		const pidA = 51001;
		const pidB = 51002;
		const pidC = 51003;
		const deadPid = 50000;
		const alivePids = new Set<number>([pidA, pidB, pidC]);
		const isPidAliveImpl = (pid: number) => alivePids.has(pid);
		const enosysLink = () => {
			throw Object.assign(new Error("ENOSYS: hardlink not supported"), {
				code: "ENOSYS",
			});
		};

		// 1. Hardlink-fallback openSync("wx") paused at 0-byte op.lock:
		//    delayed corrupt-confirmed recovery AND competing fallback writer BOTH blocked by op.lock.reclaim.gate!
		let delayedRecoveryResult: ReturnType<
			typeof recoverStaleOperationLock
		> | null = null;
		let competingWriterResult: ReturnType<typeof acquireOperationLock> | null =
			null;
		let competingReclaimUnlockResult: ReturnType<
			typeof recoverStaleReclaimLock
		> | null = null;
		let gateConflictCount = 0;

		const writerA = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidA,
			isPidAliveImpl,
			linkSyncImpl: enosysLink,
			afterFallbackOpenBeforeWriteImpl() {
				// Exact 0-byte window before writeSync
				assert.equal(fs.statSync(lockPath).size, 0);
				assert.equal(fs.lstatSync(gatePath).isDirectory(), true);
				const gateOwner = JSON.parse(
					fs.readFileSync(path.join(gatePath, "owner.json"), "utf8"),
				) as { pid: number; token: string };
				assert.equal(gateOwner.pid, pidA);

				// Delayed corrupt-confirmed recovery for 0-byte lock arrives right now -> blocked by gate!
				delayedRecoveryResult = recoverStaleOperationLock(
					box.repoRoot,
					manifestPath,
					{
						mode: "corrupt-confirmed",
						expectedCorruptSha256: emptySha,
					},
					{ ownerPid: pidC, isPidAliveImpl, linkSyncImpl: enosysLink },
				);

				// Competing recoverStaleReclaimLock also blocked by gate!
				competingReclaimUnlockResult = recoverStaleReclaimLock(
					box.repoRoot,
					manifestPath,
					{
						mode: "corrupt-confirmed",
						expectedCorruptSha256: emptySha,
					},
					{ ownerPid: pidC, isPidAliveImpl },
				);

				// Competing Writer B (fallback mode) blocked by gate -> MUST return lockState="reclaim-busy" (never lock-exists / ENOENT retry)
				competingWriterResult = acquireOperationLock(
					box.repoRoot,
					manifestPath,
					{
						ownerPid: pidB,
						isPidAliveImpl,
						linkSyncImpl: enosysLink,
						gateConflictImpl() {
							gateConflictCount += 1;
						},
					},
				);

				// op.lock MUST remain intact during the entire pause
				assert.equal(fs.existsSync(lockPath), true);
				assert.equal(fs.statSync(lockPath).size, 0);
			},
		});

		assert.equal(writerA.ok, true);
		assert.equal(fs.existsSync(gatePath), false);
		const capturedDelayedRecovery = delayedRecoveryResult as ReturnType<
			typeof recoverStaleOperationLock
		> | null;
		assert.ok(capturedDelayedRecovery);
		assert.equal(capturedDelayedRecovery.ok, false);
		if (!capturedDelayedRecovery.ok) {
			assert.equal(capturedDelayedRecovery.reason, "reclaim-locked");
			assert.equal(capturedDelayedRecovery.reclaimLockState, "active");
		}
		const capturedReclaimUnlock = competingReclaimUnlockResult as ReturnType<
			typeof recoverStaleReclaimLock
		> | null;
		assert.ok(capturedReclaimUnlock);
		assert.equal(capturedReclaimUnlock.ok, false);
		if (!capturedReclaimUnlock.ok) {
			assert.equal(capturedReclaimUnlock.reason, "reclaim-locked");
		}
		assert.equal(gateConflictCount, 1);
		const capturedCompetingWriter = competingWriterResult as ReturnType<
			typeof acquireOperationLock
		> | null;
		assert.ok(capturedCompetingWriter);
		assert.equal(capturedCompetingWriter.ok, false);
		if (!capturedCompetingWriter.ok) {
			assert.equal(capturedCompetingWriter.lockState, "reclaim-busy");
			const diagLines = formatOperationLockDiagnosticLines({
				relPath: capturedCompetingWriter.lockRelPath,
				reason: "file-locked",
				lockState: capturedCompetingWriter.lockState,
				detail: capturedCompetingWriter.detail,
			});
			assert.equal(
				diagLines.some((l) => l.includes("reclaim-busy")),
				true,
				"diagnostic lines must render dedicated reclaim-busy branch",
			);
			assert.equal(
				diagLines.some((l) => l.includes("锁状态: active")),
				false,
				"reclaim-busy must NEVER be misreported as active",
			);
		}

		// After Writer A finishes publish, delayed recovery retrying MUST fail with lock-active and never harm Writer A!
		const lateRecoveryAfterPublish = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "corrupt-confirmed",
				expectedCorruptSha256: emptySha,
			},
			{ ownerPid: pidC, isPidAliveImpl, linkSyncImpl: enosysLink },
		);
		assert.equal(lateRecoveryAfterPublish.ok, false);
		if (!lateRecoveryAfterPublish.ok) {
			assert.equal(lateRecoveryAfterPublish.reason, "lock-active");
		}

		// Writer B retrying sees Writer A's active lock
		const writerBRetry = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidB,
			isPidAliveImpl,
			linkSyncImpl: enosysLink,
		});
		assert.equal(writerBRetry.ok, false);
		if (!writerBRetry.ok) {
			assert.equal(writerBRetry.lockState, "active");
			assert.equal(writerBRetry.activePid, pidA);
		}

		assert.ok(writerA.ok);
		const diskLockA = JSON.parse(fs.readFileSync(lockPath, "utf8")) as {
			pid: number;
			token: string;
		};
		assert.equal(diskLockA.pid, pidA);
		assert.equal(diskLockA.token, writerA.token);
		writerA.release();
		writerA.release(); // idempotent double release
		assert.equal(fs.existsSync(lockPath), false);

		// 2. Defense-in-depth (allowing delete/rename of open file while fd is still open):
		//    If an out-of-band actor replaces op.lock path during open->write window, Writer A's post-write
		//    secondary path check MUST fail closed and NEVER return ok:true or unlink Writer B's lock!
		const displacedPath = path.join(syncStateDir, "op.lock.displaced-open-fd");
		const writerBInjectedToken = "writer-b-out-of-band-token";
		const writerADisplaced = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: pidA,
			isPidAliveImpl,
			linkSyncImpl: enosysLink,
			afterFallbackOpenBeforeWriteImpl() {
				// Move open 0-byte op.lock aside (simulating POSIX unlink-while-open) and place Writer B's live lock at op.lock
				fs.renameSync(lockPath, displacedPath);
				writeText(
					lockPath,
					`${JSON.stringify({
						pid: pidB,
						token: writerBInjectedToken,
						startedAt: "2026-01-01T00:00:00.000Z",
					})}\n`,
				);
			},
		});
		assert.equal(
			writerADisplaced.ok,
			false,
			"secondary path verification MUST reject when op.lock path was replaced before writeSync completed",
		);
		if (!writerADisplaced.ok) {
			assert.equal(writerADisplaced.lockState, "active");
			assert.equal(writerADisplaced.activePid, pidB);
		}
		// Writer B's lock MUST remain completely untouched on disk
		const survivingB = JSON.parse(fs.readFileSync(lockPath, "utf8")) as {
			pid: number;
			token: string;
		};
		assert.equal(survivingB.pid, pidB);
		assert.equal(survivingB.token, writerBInjectedToken);
		assert.equal(fs.existsSync(gatePath), false);
		fs.unlinkSync(lockPath);
		if (fs.existsSync(displacedPath)) fs.unlinkSync(displacedPath);

		// 3. Residual stale/corrupt op.lock.reclaim (without gatePath) blocks fallback acquireOperationLock fail-closed without creating op.lock
		const staleReclaimJson = JSON.stringify({
			pid: deadPid,
			token: "residual-dead-reclaim",
			startedAt: "2026-01-01T00:00:00.000Z",
		});
		writeText(reclaimLockPath, staleReclaimJson);
		const blockedByResidualReclaim = acquireOperationLock(
			box.repoRoot,
			manifestPath,
			{
				ownerPid: pidA,
				isPidAliveImpl,
				linkSyncImpl: enosysLink,
			},
		);
		assert.equal(blockedByResidualReclaim.ok, false);
		if (!blockedByResidualReclaim.ok) {
			assert.equal(blockedByResidualReclaim.lockState, "reclaim-busy");
			assert.equal(blockedByResidualReclaim.reclaimLockState, "stale");
			assert.equal(
				blockedByResidualReclaim.reclaimStaleLock?.token,
				"residual-dead-reclaim",
			);
			const staleReclaimDiag = formatOperationLockDiagnosticLines({
				relPath: blockedByResidualReclaim.lockRelPath,
				reason: "file-locked",
				lockState: blockedByResidualReclaim.lockState,
				reclaimLockState: blockedByResidualReclaim.reclaimLockState,
				reclaimStaleLock: blockedByResidualReclaim.reclaimStaleLock,
				detail: blockedByResidualReclaim.detail,
			});
			assert.equal(
				staleReclaimDiag.some((l) => l.includes("recoverStaleReclaimLock")),
				true,
			);
		}
		assert.equal(
			fs.existsSync(lockPath),
			false,
			"fallback publish must NEVER create op.lock while op.lock.reclaim exists",
		);
		assert.equal(fs.existsSync(gatePath), false);

		// 4. Residual op.lock.reclaim.gate is NEVER auto-deleted by any caller
		fs.mkdirSync(gatePath);
		const blockedByResidualGate = acquireOperationLock(
			box.repoRoot,
			manifestPath,
			{
				ownerPid: pidA,
				isPidAliveImpl,
				linkSyncImpl: enosysLink,
			},
		);
		assert.equal(blockedByResidualGate.ok, false);
		if (!blockedByResidualGate.ok) {
			assert.equal(blockedByResidualGate.lockState, "reclaim-busy");
		}
		assert.equal(
			fs.existsSync(gatePath),
			true,
			"residual op.lock.reclaim.gate must NEVER be auto-deleted",
		);
		fs.rmdirSync(gatePath);

		// 5. recoverStaleReclaimLock secondCheck defends against out-of-band replacement between firstCheck and unlinkSync
		const secondCheckLiveReplace = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadPid,
				expectedToken: "residual-dead-reclaim",
			},
			{
				ownerPid: pidA,
				isPidAliveImpl,
				beforeUnlinkTargetLockImpl() {
					// Out-of-band replacement with an active reclaim lock right before unlink
					writeText(
						reclaimLockPath,
						JSON.stringify({
							pid: pidB,
							token: "new-active-reclaim",
							startedAt: "2026-01-01T00:00:00.000Z",
						}),
					);
				},
			},
		);
		assert.equal(secondCheckLiveReplace.ok, false);
		if (!secondCheckLiveReplace.ok) {
			assert.equal(secondCheckLiveReplace.reason, "lock-active");
			assert.equal(secondCheckLiveReplace.reclaimLockState, "active");
		}
		const stillActiveReclaim = JSON.parse(
			fs.readFileSync(reclaimLockPath, "utf8"),
		) as { pid: number; token: string };
		assert.equal(stillActiveReclaim.pid, pidB);
		assert.equal(stillActiveReclaim.token, "new-active-reclaim");
		assert.equal(fs.existsSync(gatePath), false);

		// Also verify corrupt-confirmed secondCheck catches hash mutation before unlink
		const corrupt1 = "corrupt-v1";
		const corrupt2 = "corrupt-v2";
		writeText(reclaimLockPath, corrupt1);
		const secondCheckCorruptReplace = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "corrupt-confirmed",
				expectedCorruptSha256: sha256Text(corrupt1),
			},
			{
				ownerPid: pidA,
				isPidAliveImpl,
				beforeUnlinkTargetLockImpl() {
					writeText(reclaimLockPath, corrupt2);
				},
			},
		);
		assert.equal(secondCheckCorruptReplace.ok, false);
		if (!secondCheckCorruptReplace.ok) {
			assert.equal(secondCheckCorruptReplace.reason, "corrupt-hash-mismatch");
			assert.equal(
				secondCheckCorruptReplace.reclaimCorruptSha256,
				sha256Text(corrupt2),
			);
		}
		assert.equal(fs.readFileSync(reclaimLockPath, "utf8"), corrupt2);

		// Clean explicit recovery succeeds once hash matches
		const okFinalReclaim = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "corrupt-confirmed",
				expectedCorruptSha256: sha256Text(corrupt2),
			},
			{ ownerPid: pidA, isPidAliveImpl },
		);
		assert.equal(okFinalReclaim.ok, true);
		assert.equal(fs.existsSync(reclaimLockPath), false);
		assert.equal(fs.existsSync(gatePath), false);
	} finally {
		box.cleanup();
	}
});

test("C05 Batch 1A (R05-04 materialization base): destInstallOptions EBUSY safely rolls WAL back and converges on retry for existing & new files, cleans empty created dirs, and retains in-progress on restore failure, HEAD drift, staged drift, unexpected dir entry, or rollback write failure", () => {
	const box = createDualSandbox();
	try {
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/siteConfig.ts": "export const hue = 100;\n",
		});
		const srcConfigPath = path.join(box.contentDir, "config/siteConfig.ts");
		const destConfigPath = path.join(box.repoRoot, "src/config/siteConfig.ts");
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const preimagesDir = path.join(
			box.repoRoot,
			".temp-content-sync/preimages",
		);
		const stageDir = path.join(box.repoRoot, ".temp-content-sync/stage");

		writeText(srcConfigPath, "export const hue = 150;\n");
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		// 1. Existing file: target installExclusive throws EBUSY once -> preimage safely returned -> WAL rolls back to committed -> immediate retry converges!
		writeText(srcConfigPath, "export const hue = 250;\n");
		let existingFailHits = 0;
		const existingBusyRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: srcConfigPath,
			git: fake.adapter,
			silent: true,
			destInstallOptions: {
				linkSyncImpl() {
					existingFailHits += 1;
					throw Object.assign(new Error("EBUSY: dest install locked"), {
						code: "EBUSY",
					});
				},
			},
		});
		assert.equal(existingFailHits, 1);
		assert.equal(existingBusyRes.ok, false);
		assert.equal(existingBusyRes.action, "rejected");
		assert.equal(existingBusyRes.reason, "file-locked");
		assert.equal(
			fs.readFileSync(destConfigPath, "utf8"),
			"export const hue = 150;\n",
			"existing target must be restored cleanly to prior bytes",
		);
		assert.equal(
			fs.existsSync(preimagesDir) ? fs.readdirSync(preimagesDir).length : 0,
			0,
			"preimage file must be cleanly consumed upon restore",
		);
		assert.equal(
			fs.existsSync(stageDir) ? fs.readdirSync(stageDir).length : 0,
			0,
			"stage file must be cleanly removed",
		);
		const afterExistingRollback = readMaterializationManifest(manifestPath);
		assert.equal(afterExistingRollback?.status, "committed");
		assert.equal(afterExistingRollback?.pendingOps, undefined);

		// Immediate second call converges cleanly without manifest-in-progress!
		const existingRetryRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: srcConfigPath,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(existingRetryRes.ok, true);
		assert.equal(existingRetryRes.action, "copied");
		assert.equal(
			fs.readFileSync(destConfigPath, "utf8"),
			"export const hue = 250;\n",
		);

		// 2. New file in new nested dirs: target installExclusive creates dirs then throws EBUSY -> empty newly created dirs removed -> WAL rolls back -> immediate retry converges!
		const newSrcPath = path.join(
			box.contentDir,
			"content/posts/r05-new-parent/r05-new-child/fresh.md",
		);
		const newDestPath = path.join(
			box.repoRoot,
			"src/content/posts/r05-new-parent/r05-new-child/fresh.md",
		);
		writeText(newSrcPath, "# Fresh Nested v1\n");
		let sawCreatedDirBeforeEbusy = false;
		const newBusyRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: newSrcPath,
			git: fake.adapter,
			silent: true,
			destInstallOptions: {
				linkSyncImpl(_src, dest) {
					sawCreatedDirBeforeEbusy = fs.existsSync(path.dirname(dest));
					throw Object.assign(new Error("EBUSY: new dest install locked"), {
						code: "EBUSY",
					});
				},
			},
		});
		assert.equal(sawCreatedDirBeforeEbusy, true);
		assert.equal(newBusyRes.ok, false);
		assert.equal(newBusyRes.reason, "file-locked");
		assert.equal(fs.existsSync(newDestPath), false);
		assert.equal(
			fs.existsSync(
				path.join(box.repoRoot, "src/content/posts/r05-new-parent"),
			),
			false,
			"empty newly created dirs must be removed on WAL rollback (zero orphan dirs)",
		);
		const afterNewRollback = readMaterializationManifest(manifestPath);
		assert.equal(afterNewRollback?.status, "committed");
		assert.equal(afterNewRollback?.pendingOps, undefined);
		assert.equal(
			afterNewRollback?.createdDirs.includes(
				"src/content/posts/r05-new-parent",
			),
			false,
		);

		const newRetryRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "add",
			sourceFilePath: newSrcPath,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(newRetryRes.ok, true);
		assert.equal(newRetryRes.action, "copied");
		assert.equal(fs.readFileSync(newDestPath, "utf8"), "# Fresh Nested v1\n");
		assert.equal(
			readMaterializationManifest(manifestPath)?.createdDirs.includes(
				"src/content/posts/r05-new-parent",
			),
			true,
		);

		// 3. WAL rollback write failure after clean preimage return -> MUST keep reason="io-error", explicit reconciliation detail, and retain in-progress!
		writeText(srcConfigPath, "export const hue = 300;\n");
		let walWriteCount = 0;
		const rollbackFailRes = applySinglePathWatcherEvent({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			eventKind: "change",
			sourceFilePath: srcConfigPath,
			git: fake.adapter,
			silent: true,
			destInstallOptions: {
				linkSyncImpl() {
					throw Object.assign(new Error("EBUSY: install fault"), {
						code: "EBUSY",
					});
				},
			},
			writeManifestImpl(mp, m) {
				walWriteCount += 1;
				if (walWriteCount === 2) {
					throw Object.assign(new Error("EIO: rollback write failed"), {
						code: "EIO",
					});
				}
				writeManifestAtomic(mp, m);
			},
		});
		assert.equal(rollbackFailRes.ok, false);
		assert.equal(rollbackFailRes.action, "rejected");
		assert.equal(rollbackFailRes.reason, "io-error");
		assert.equal(rollbackFailRes.conflicts.length >= 2, true);
		assert.equal(
			rollbackFailRes.conflicts.some((c) =>
				c.detail?.includes("reconciliation"),
			),
			true,
		);
		assert.equal(
			readMaterializationManifest(manifestPath)?.status,
			"in-progress",
		);
		// Restore committed manifest for subsequent isolated negative checks via syncContentWorkspace reconciliation
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);
		assert.equal(
			fs.readFileSync(destConfigPath, "utf8"),
			"export const hue = 300;\n",
		);

		// 4. HEAD drift during target installExclusive EBUSY -> MUST NOT auto-rollback WAL even though preimage returned!
		const boxHead = createDualSandbox();
		try {
			const fakeHead = createFakeGitFixture(boxHead.repoRoot, {
				"src/config/siteConfig.ts": "export const hue = 10;\n",
			});
			const srcH = path.join(boxHead.contentDir, "config/siteConfig.ts");
			const mPathH = path.join(boxHead.repoRoot, DEFAULT_MANIFEST_REL_PATH);
			writeText(srcH, "export const hue = 20;\n");
			assert.equal(
				syncContentWorkspace({
					repoRoot: boxHead.repoRoot,
					contentDir: boxHead.contentDir,
					git: fakeHead.adapter,
					silent: true,
				}).ok,
				true,
			);
			writeText(srcH, "export const hue = 30;\n");
			const headDriftRes = applySinglePathWatcherEvent({
				repoRoot: boxHead.repoRoot,
				contentDir: boxHead.contentDir,
				eventKind: "change",
				sourceFilePath: srcH,
				git: fakeHead.adapter,
				silent: true,
				destInstallOptions: {
					linkSyncImpl() {
						fakeHead.setHeadCommit("head-drifted-zzz999");
						throw Object.assign(new Error("EBUSY: during HEAD drift"), {
							code: "EBUSY",
						});
					},
				},
			});
			assert.equal(headDriftRes.ok, false);
			assert.equal(headDriftRes.reason, "file-locked");
			assert.equal(
				readMaterializationManifest(mPathH)?.status,
				"in-progress",
				"HEAD drift must block automatic WAL rollback",
			);
			assert.equal(
				headDriftRes.conflicts.some((c) =>
					c.detail?.includes("reconciliation"),
				),
				true,
			);
		} finally {
			boxHead.cleanup();
		}

		// 5. Staged drift during target installExclusive EBUSY -> MUST NOT auto-rollback WAL!
		const boxStaged = createDualSandbox();
		try {
			const fakeStaged = createFakeGitFixture(boxStaged.repoRoot, {
				"src/config/siteConfig.ts": "export const hue = 10;\n",
			});
			const srcS = path.join(boxStaged.contentDir, "config/siteConfig.ts");
			const mPathS = path.join(boxStaged.repoRoot, DEFAULT_MANIFEST_REL_PATH);
			writeText(srcS, "export const hue = 20;\n");
			assert.equal(
				syncContentWorkspace({
					repoRoot: boxStaged.repoRoot,
					contentDir: boxStaged.contentDir,
					git: fakeStaged.adapter,
					silent: true,
				}).ok,
				true,
			);
			writeText(srcS, "export const hue = 30;\n");
			const stagedDriftRes = applySinglePathWatcherEvent({
				repoRoot: boxStaged.repoRoot,
				contentDir: boxStaged.contentDir,
				eventKind: "change",
				sourceFilePath: srcS,
				git: fakeStaged.adapter,
				silent: true,
				destInstallOptions: {
					linkSyncImpl() {
						fakeStaged.staged.add("src/config/siteConfig.ts");
						throw Object.assign(new Error("EBUSY: during staged drift"), {
							code: "EBUSY",
						});
					},
				},
			});
			assert.equal(stagedDriftRes.ok, false);
			assert.equal(
				readMaterializationManifest(mPathS)?.status,
				"in-progress",
				"staged drift must block automatic WAL rollback",
			);
		} finally {
			boxStaged.cleanup();
		}

		// 6a. Preimage return hits concurrent target collision (dest replaced by directory) -> conflict backup persisted & in-progress retained!
		const boxRetFail = createDualSandbox();
		try {
			const fakeRet = createFakeGitFixture(boxRetFail.repoRoot, {
				"src/config/siteConfig.ts": "export const hue = 10;\n",
			});
			const srcR = path.join(boxRetFail.contentDir, "config/siteConfig.ts");
			const destR = path.join(boxRetFail.repoRoot, "src/config/siteConfig.ts");
			const mPathR = path.join(boxRetFail.repoRoot, DEFAULT_MANIFEST_REL_PATH);
			writeText(srcR, "export const hue = 20;\n");
			assert.equal(
				syncContentWorkspace({
					repoRoot: boxRetFail.repoRoot,
					contentDir: boxRetFail.contentDir,
					git: fakeRet.adapter,
					silent: true,
				}).ok,
				true,
			);
			writeText(srcR, "export const hue = 30;\n");
			const retFailRes = applySinglePathWatcherEvent({
				repoRoot: boxRetFail.repoRoot,
				contentDir: boxRetFail.contentDir,
				eventKind: "change",
				sourceFilePath: srcR,
				git: fakeRet.adapter,
				silent: true,
				destInstallOptions: {
					linkSyncImpl() {
						// Block returnCapturedPreimage by placing a directory at destFile (EEXIST -> conflict backup)
						fs.mkdirSync(destR);
						throw Object.assign(new Error("EBUSY: blocked by dir"), {
							code: "EBUSY",
						});
					},
				},
			});
			assert.equal(retFailRes.ok, false);
			assert.equal(retFailRes.reason, "file-locked");
			const stuckRetManifest = readMaterializationManifest(mPathR);
			assert.equal(stuckRetManifest?.status, "in-progress");
			const backupRel =
				stuckRetManifest?.pendingOps?.[0]?.conflictBackupRelPath;
			assert.ok(backupRel, "pendingOp must preserve conflictBackupRelPath");
			assert.equal(
				fs.readFileSync(path.join(boxRetFail.repoRoot, backupRel), "utf8"),
				"export const hue = 20;\n",
				"conflict backup evidence MUST preserve exact preimage bytes",
			);
			// Subsequent watcher call stays fail-closed with manifest-in-progress
			const retryBlocked = applySinglePathWatcherEvent({
				repoRoot: boxRetFail.repoRoot,
				contentDir: boxRetFail.contentDir,
				eventKind: "change",
				sourceFilePath: srcR,
				git: fakeRet.adapter,
				silent: true,
			});
			assert.equal(retryBlocked.ok, false);
			assert.equal(retryBlocked.reason, "manifest-in-progress");
		} finally {
			boxRetFail.cleanup();
		}

		// 6b. Preimage return fails AND conflict backup dir is blocked -> original .pre preimage file stays intact + in-progress retained!
		const boxRetPreIntact = createDualSandbox();
		try {
			const fakeRet2 = createFakeGitFixture(boxRetPreIntact.repoRoot, {
				"src/config/siteConfig.ts": "export const hue = 10;\n",
			});
			const srcR2 = path.join(
				boxRetPreIntact.contentDir,
				"config/siteConfig.ts",
			);
			const destR2 = path.join(
				boxRetPreIntact.repoRoot,
				"src/config/siteConfig.ts",
			);
			const mPathR2 = path.join(
				boxRetPreIntact.repoRoot,
				DEFAULT_MANIFEST_REL_PATH,
			);
			writeText(srcR2, "export const hue = 20;\n");
			assert.equal(
				syncContentWorkspace({
					repoRoot: boxRetPreIntact.repoRoot,
					contentDir: boxRetPreIntact.contentDir,
					git: fakeRet2.adapter,
					silent: true,
				}).ok,
				true,
			);
			// Place a regular file at .temp-content-sync/conflicts so copyToConflictsPreserveSource returns null
			writeText(
				path.join(boxRetPreIntact.repoRoot, ".temp-content-sync/conflicts"),
				"block-conflicts-dir\n",
			);
			writeText(srcR2, "export const hue = 30;\n");
			const retFailPreRes = applySinglePathWatcherEvent({
				repoRoot: boxRetPreIntact.repoRoot,
				contentDir: boxRetPreIntact.contentDir,
				eventKind: "change",
				sourceFilePath: srcR2,
				git: fakeRet2.adapter,
				silent: true,
				destInstallOptions: {
					linkSyncImpl() {
						fs.mkdirSync(destR2);
						throw Object.assign(new Error("EBUSY: return blocked"), {
							code: "EBUSY",
						});
					},
				},
			});
			assert.equal(retFailPreRes.ok, false);
			assert.equal(retFailPreRes.reason, "file-locked");
			assert.equal(
				retFailPreRes.conflicts.some((c) =>
					c.detail?.includes("reconciliation"),
				),
				true,
			);
			const stuckPreManifest = readMaterializationManifest(mPathR2);
			assert.equal(stuckPreManifest?.status, "in-progress");
			assert.equal(
				stuckPreManifest?.pendingOps?.[0]?.conflictBackupRelPath,
				undefined,
			);
			const preRel = stuckPreManifest?.pendingOps?.[0]?.preimageRelPath;
			assert.ok(preRel, "pendingOp must preserve preimageRelPath");
			assert.equal(
				fs.readFileSync(path.join(boxRetPreIntact.repoRoot, preRel), "utf8"),
				"export const hue = 20;\n",
				"captured preimage .pre file MUST remain intact when return & conflict backup cannot complete",
			);
		} finally {
			boxRetPreIntact.cleanup();
		}

		// 7. Unexpected file inside newly created dir during failed install -> MUST abort WAL auto-rollback & preserve file!
		const boxDirtyDir = createDualSandbox();
		try {
			const fakeDir = createFakeGitFixture(boxDirtyDir.repoRoot, {
				"src/config/siteConfig.ts": "export const hue = 1;\n",
			});
			writeText(
				path.join(boxDirtyDir.contentDir, "config/siteConfig.ts"),
				"export const hue = 2;\n",
			);
			assert.equal(
				syncContentWorkspace({
					repoRoot: boxDirtyDir.repoRoot,
					contentDir: boxDirtyDir.contentDir,
					git: fakeDir.adapter,
					silent: true,
				}).ok,
				true,
			);
			const mPathD = path.join(boxDirtyDir.repoRoot, DEFAULT_MANIFEST_REL_PATH);
			const newSrcD = path.join(
				boxDirtyDir.contentDir,
				"content/posts/r05-unexpected/sub/item.md",
			);
			const intruderPath = path.join(
				boxDirtyDir.repoRoot,
				"src/content/posts/r05-unexpected/sub/intruder.txt",
			);
			writeText(newSrcD, "# Item\n");
			const dirtyDirRes = applySinglePathWatcherEvent({
				repoRoot: boxDirtyDir.repoRoot,
				contentDir: boxDirtyDir.contentDir,
				eventKind: "add",
				sourceFilePath: newSrcD,
				git: fakeDir.adapter,
				silent: true,
				destInstallOptions: {
					linkSyncImpl() {
						writeText(intruderPath, "do-not-delete\n");
						throw Object.assign(new Error("EBUSY: with unexpected file"), {
							code: "EBUSY",
						});
					},
				},
			});
			assert.equal(dirtyDirRes.ok, false);
			assert.equal(readMaterializationManifest(mPathD)?.status, "in-progress");
			assert.equal(
				dirtyDirRes.conflicts.some((c) => c.detail?.includes("reconciliation")),
				true,
			);
			assert.equal(fs.readFileSync(intruderPath, "utf8"), "do-not-delete\n");
		} finally {
			boxDirtyDir.cleanup();
		}

		// 8. removeEmptyCreatedDirs symlink safety: never follows or removes symlink/junction directory recorded in createdDirs
		const boxSymDir = createDualSandbox();
		try {
			const fakeSym = createFakeGitFixture(boxSymDir.repoRoot, {});
			const outsideTargetDir = path.join(boxSymDir.root, "outside-empty-dir");
			fs.mkdirSync(outsideTargetDir, { recursive: true });
			const symlinkRel = "src/content/posts/sym-created-dir";
			const symlinkFull = path.join(boxSymDir.repoRoot, symlinkRel);
			fs.mkdirSync(path.dirname(symlinkFull), { recursive: true });
			fs.symlinkSync(
				outsideTargetDir,
				symlinkFull,
				process.platform === "win32" ? "junction" : "dir",
			);
			const mPathSym = path.join(boxSymDir.repoRoot, DEFAULT_MANIFEST_REL_PATH);
			writeManifestAtomic(mPathSym, {
				version: 2,
				status: "committed",
				revision: 1,
				operation: "sync",
				updatedAt: "2026-01-01T00:00:00.000Z",
				baselineHead: fakeSym.adapter.getHeadCommit(),
				contentDir: boxSymDir.contentDir,
				mappingTargets: ["src/content", "src/config", "public"],
				entries: {},
				createdDirs: [symlinkRel],
			});
			const resetSymRes = resetContentWorkspace({
				repoRoot: boxSymDir.repoRoot,
				git: fakeSym.adapter,
				silent: true,
			});
			assert.equal(resetSymRes.ok, true);
			assert.equal(resetSymRes.removedEmptyDirsCount, 0);
			assert.equal(fs.lstatSync(symlinkFull).isSymbolicLink(), true);
			assert.equal(fs.existsSync(outsideTargetDir), true);
		} finally {
			boxSymDir.cleanup();
		}
	} finally {
		box.cleanup();
	}
});

test("C05 Batch 1A-R2 (P1-01 + P2-02): SIGKILL residual op.lock.reclaim.gate + op.lock.reclaim recovers explicitly via recoverStaleReclaimGate without self-referential dead-end, enforces gate guards/secondCheck, and preserves origConflict on backup WAL write failure", () => {
	const box = createDualSandbox();
	try {
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const syncStateDir = path.join(box.repoRoot, ".temp-content-sync");
		const lockPath = path.join(syncStateDir, "op.lock");
		const reclaimLockPath = path.join(syncStateDir, "op.lock.reclaim");
		const gatePath = path.join(syncStateDir, "op.lock.reclaim.gate");
		const gateOwnerPath = path.join(gatePath, "owner.json");

		const livePid = 52001;
		const deadReclaimPid = 52098;
		const deadOpPid = 52099;
		const deadReclaimToken = "sigkill-reclaim-token-01";
		const deadOpToken = "sigkill-op-token-01";
		const alivePids = new Set<number>([livePid]);
		const isPidAliveImpl = (pid: number) => alivePids.has(pid);
		const enosysLink = () => {
			throw Object.assign(new Error("ENOSYS: hardlink not supported"), {
				code: "ENOSYS",
			});
		};

		// Simulate SIGKILL during recoverStaleOperationLock leaving op.lock, op.lock.reclaim, AND op.lock.reclaim.gate/owner.json!
		const staleOpJson = JSON.stringify({
			pid: deadOpPid,
			token: deadOpToken,
			startedAt: "2026-01-01T00:00:00.000Z",
		});
		const staleReclaimJson = JSON.stringify({
			pid: deadReclaimPid,
			token: deadReclaimToken,
			startedAt: "2026-01-01T00:01:00.000Z",
		});
		writeText(lockPath, staleOpJson);
		writeText(reclaimLockPath, staleReclaimJson);
		fs.mkdirSync(gatePath, { recursive: true });
		writeText(gateOwnerPath, `${staleReclaimJson}\n`);

		// ① Direct recoverStaleReclaimLock MUST fail-closed reporting gate blockage with recoverStaleReclaimGate guidance and ZERO self-referential dead-end!
		const blockedReclaimUnlock = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{ ownerPid: livePid, isPidAliveImpl },
		);
		assert.equal(blockedReclaimUnlock.ok, false);
		if (!blockedReclaimUnlock.ok) {
			assert.equal(blockedReclaimUnlock.reason, "reclaim-locked");
			assert.equal(blockedReclaimUnlock.reclaimGateState, "stale");
			assert.equal(blockedReclaimUnlock.reclaimGateOwner?.pid, deadReclaimPid);
			assert.equal(
				blockedReclaimUnlock.reclaimGateOwner?.token,
				deadReclaimToken,
			);
			assert.equal(blockedReclaimUnlock.reclaimLockState, "stale");
			assert.equal(
				blockedReclaimUnlock.detail.includes("op.lock.reclaim.gate"),
				true,
			);
			assert.equal(
				blockedReclaimUnlock.detail.includes("recoverStaleReclaimGate"),
				true,
			);
			assert.equal(
				blockedReclaimUnlock.detail.includes(
					"use recoverStaleReclaimLock to confirm",
				),
				false,
				"recoverStaleReclaimLock MUST NEVER emit self-referential 'use recoverStaleReclaimLock to confirm'",
			);
		}

		// Fallback acquireOperationLock also exposes gate diagnostics & renders two-step manual recovery guidance
		const blockedFallbackAcq = acquireOperationLock(
			box.repoRoot,
			manifestPath,
			{
				ownerPid: livePid,
				isPidAliveImpl,
				linkSyncImpl: enosysLink,
			},
		);
		assert.equal(blockedFallbackAcq.ok, false);
		if (!blockedFallbackAcq.ok) {
			assert.equal(blockedFallbackAcq.lockState, "reclaim-busy");
			assert.equal(blockedFallbackAcq.reclaimGateState, "stale");
			assert.equal(blockedFallbackAcq.reclaimGateOwner?.pid, deadReclaimPid);
			assert.equal(blockedFallbackAcq.reclaimLockState, "stale");
			const diagLines = formatOperationLockDiagnosticLines({
				relPath: blockedFallbackAcq.lockRelPath,
				reason: "file-locked",
				lockState: blockedFallbackAcq.lockState,
				reclaimLockState: blockedFallbackAcq.reclaimLockState,
				reclaimStaleLock: blockedFallbackAcq.reclaimStaleLock,
				reclaimGateState: blockedFallbackAcq.reclaimGateState,
				reclaimGateOwner: blockedFallbackAcq.reclaimGateOwner,
				detail: blockedFallbackAcq.detail,
			});
			assert.equal(
				diagLines.some((l) => l.includes("recoverStaleReclaimGate")),
				true,
			);
			assert.equal(
				diagLines.some((l) => l.includes("recoverStaleReclaimLock")),
				true,
			);
		}
		// None of the blocked calls touched any lock or gate
		assert.equal(fs.existsSync(gateOwnerPath), true);
		assert.equal(fs.existsSync(reclaimLockPath), true);
		assert.equal(fs.existsSync(lockPath), true);

		// ② recoverStaleReclaimGate fail-closed guards: wrong token, active PID, unexpected files, symlink, and secondCheck!
		const wrongTokenGate = recoverStaleReclaimGate(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: "wrong-gate-token",
			},
			{ isPidAliveImpl },
		);
		assert.equal(wrongTokenGate.ok, false);
		if (!wrongTokenGate.ok) {
			assert.equal(wrongTokenGate.reason, "gate-mismatch");
			assert.equal(wrongTokenGate.gateState, "stale");
		}
		assert.equal(fs.existsSync(gateOwnerPath), true);

		// Active PID guard
		alivePids.add(deadReclaimPid);
		const activePidGate = recoverStaleReclaimGate(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{ isPidAliveImpl },
		);
		alivePids.delete(deadReclaimPid);
		assert.equal(activePidGate.ok, false);
		if (!activePidGate.ok) {
			assert.equal(activePidGate.reason, "gate-active");
			assert.equal(activePidGate.gateState, "active");
		}
		assert.equal(fs.existsSync(gateOwnerPath), true);

		// Unexpected file inside gatePath MUST reject without deleting anything
		const extraGateFile = path.join(gatePath, "stranger.txt");
		writeText(extraGateFile, "do-not-delete\n");
		const unexpectedEntryGate = recoverStaleReclaimGate(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{ isPidAliveImpl },
		);
		assert.equal(unexpectedEntryGate.ok, false);
		if (!unexpectedEntryGate.ok) {
			assert.equal(unexpectedEntryGate.reason, "gate-unexpected-entries");
			assert.equal(
				unexpectedEntryGate.unexpectedEntries?.includes("stranger.txt"),
				true,
			);
		}
		assert.equal(fs.readFileSync(extraGateFile, "utf8"), "do-not-delete\n");
		fs.unlinkSync(extraGateFile);

		// secondCheck guard: unexpected entry appearing during beforeUnlinkGateImpl aborts deletion
		const secondCheckGate = recoverStaleReclaimGate(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{
				isPidAliveImpl,
				beforeUnlinkGateImpl() {
					writeText(extraGateFile, "appeared-before-unlink\n");
				},
			},
		);
		assert.equal(secondCheckGate.ok, false);
		if (!secondCheckGate.ok) {
			assert.equal(secondCheckGate.reason, "gate-unexpected-entries");
		}
		assert.equal(fs.existsSync(gateOwnerPath), true);
		fs.unlinkSync(extraGateFile);

		// ③ Complete 3-step explicit recovery convergence:
		//    recoverStaleReclaimGate(dead-pid) -> recoverStaleReclaimLock(dead-pid) -> recoverStaleOperationLock(dead-pid) -> acquireOperationLock!
		const step1Gate = recoverStaleReclaimGate(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{ isPidAliveImpl },
		);
		assert.equal(step1Gate.ok, true);
		if (step1Gate.ok) {
			assert.equal(step1Gate.recoveredMode, "dead-pid");
		}
		assert.equal(fs.existsSync(gatePath), false);
		assert.equal(
			fs.readFileSync(reclaimLockPath, "utf8"),
			staleReclaimJson,
			"recoverStaleReclaimGate must NEVER touch op.lock.reclaim",
		);
		assert.equal(
			fs.readFileSync(lockPath, "utf8"),
			staleOpJson,
			"recoverStaleReclaimGate must NEVER touch op.lock",
		);

		const step2Reclaim = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{ ownerPid: livePid, isPidAliveImpl },
		);
		assert.equal(step2Reclaim.ok, true);
		assert.equal(fs.existsSync(reclaimLockPath), false);
		assert.equal(fs.existsSync(gatePath), false);
		assert.equal(fs.readFileSync(lockPath, "utf8"), staleOpJson);

		const step3Op = recoverStaleOperationLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadOpPid,
				expectedToken: deadOpToken,
			},
			{ ownerPid: livePid, isPidAliveImpl },
		);
		assert.equal(step3Op.ok, true);
		assert.equal(fs.existsSync(lockPath), false);
		assert.equal(fs.existsSync(reclaimLockPath), false);
		assert.equal(fs.existsSync(gatePath), false);

		// New live process can acquire and release op.lock normally (both hardlink & fallback)
		const freshLiveLock = acquireOperationLock(box.repoRoot, manifestPath, {
			ownerPid: livePid,
			isPidAliveImpl,
			linkSyncImpl: enosysLink,
		});
		assert.equal(freshLiveLock.ok, true);
		if (freshLiveLock.ok) {
			freshLiveLock.release();
		}
		assert.equal(fs.existsSync(lockPath), false);

		// ④ Additional recoverStaleReclaimGate modes: empty-gate-confirmed, corrupt-confirmed, and symlink rejection
		// 4a. Empty gate (SIGKILL between mkdirSync and owner.json write)
		fs.mkdirSync(gatePath);
		const emptyBlockedReclaim = recoverStaleReclaimLock(
			box.repoRoot,
			manifestPath,
			{
				mode: "dead-pid",
				expectedPid: deadReclaimPid,
				expectedToken: deadReclaimToken,
			},
			{ ownerPid: livePid, isPidAliveImpl },
		);
		assert.equal(emptyBlockedReclaim.ok, false);
		if (!emptyBlockedReclaim.ok) {
			assert.equal(emptyBlockedReclaim.reclaimGateState, "empty");
			assert.equal(
				emptyBlockedReclaim.detail.includes("empty-gate-confirmed"),
				true,
			);
			assert.equal(
				emptyBlockedReclaim.detail.includes("recoverStaleReclaimGate"),
				true,
			);
		}
		const emptyWrongMode = recoverStaleReclaimGate(box.repoRoot, manifestPath, {
			mode: "dead-pid",
			expectedPid: deadReclaimPid,
			expectedToken: deadReclaimToken,
		});
		assert.equal(emptyWrongMode.ok, false);
		const emptyOk = recoverStaleReclaimGate(box.repoRoot, manifestPath, {
			mode: "empty-gate-confirmed",
		});
		assert.equal(emptyOk.ok, true);
		assert.equal(fs.existsSync(gatePath), false);

		// 4b. Corrupt owner.json in gatePath
		const corruptGateBody = '{"pid": "broken';
		const corruptGateSha = sha256Text(corruptGateBody);
		fs.mkdirSync(gatePath);
		writeText(gateOwnerPath, corruptGateBody);
		const corruptWrongSha = recoverStaleReclaimGate(
			box.repoRoot,
			manifestPath,
			{
				mode: "corrupt-confirmed",
				expectedSha256: "0".repeat(64),
			},
		);
		assert.equal(corruptWrongSha.ok, false);
		if (!corruptWrongSha.ok) {
			assert.equal(corruptWrongSha.reason, "corrupt-hash-mismatch");
			assert.equal(corruptWrongSha.gateCorruptSha256, corruptGateSha);
		}
		assert.equal(fs.existsSync(gateOwnerPath), true);
		const corruptOk = recoverStaleReclaimGate(box.repoRoot, manifestPath, {
			mode: "corrupt-confirmed",
			expectedSha256: corruptGateSha,
		});
		assert.equal(corruptOk.ok, true);
		assert.equal(fs.existsSync(gatePath), false);

		// 4c. Symlink/junction gatePath is rejected fail-closed without removing target
		const outsideGateTarget = path.join(box.root, "outside-gate-target");
		fs.mkdirSync(outsideGateTarget, { recursive: true });
		fs.symlinkSync(
			outsideGateTarget,
			gatePath,
			process.platform === "win32" ? "junction" : "dir",
		);
		const symlinkGateRes = recoverStaleReclaimGate(box.repoRoot, manifestPath, {
			mode: "empty-gate-confirmed",
		});
		assert.equal(symlinkGateRes.ok, false);
		if (!symlinkGateRes.ok) {
			assert.equal(symlinkGateRes.reason, "symlink-not-supported");
		}
		assert.equal(fs.lstatSync(gatePath).isSymbolicLink(), true);
		assert.equal(fs.existsSync(outsideGateTarget), true);
		fs.unlinkSync(gatePath);

		// ⑤ P2-02: applySinglePathWatcherEvent preserves origConflict when persisting conflictBackupRelPath WAL fails!
		const boxP2 = createDualSandbox();
		try {
			const fakeP2 = createFakeGitFixture(boxP2.repoRoot, {
				"src/config/siteConfig.ts": "export const hue = 10;\n",
			});
			const srcP2 = path.join(boxP2.contentDir, "config/siteConfig.ts");
			const destP2 = path.join(boxP2.repoRoot, "src/config/siteConfig.ts");
			const mPathP2 = path.join(boxP2.repoRoot, DEFAULT_MANIFEST_REL_PATH);
			writeText(srcP2, "export const hue = 20;\n");
			assert.equal(
				syncContentWorkspace({
					repoRoot: boxP2.repoRoot,
					contentDir: boxP2.contentDir,
					git: fakeP2.adapter,
					silent: true,
				}).ok,
				true,
			);
			writeText(srcP2, "export const hue = 30;\n");
			let p2WalWrites = 0;
			const backupWalFailRes = applySinglePathWatcherEvent({
				repoRoot: boxP2.repoRoot,
				contentDir: boxP2.contentDir,
				eventKind: "change",
				sourceFilePath: srcP2,
				git: fakeP2.adapter,
				silent: true,
				destInstallOptions: {
					linkSyncImpl() {
						fs.mkdirSync(destP2);
						throw Object.assign(new Error("EBUSY: conflict dir placed"), {
							code: "EBUSY",
						});
					},
				},
				writeManifestImpl(mp, m) {
					p2WalWrites += 1;
					if (p2WalWrites === 2) {
						throw Object.assign(new Error("EIO: backup WAL persist failed"), {
							code: "EIO",
						});
					}
					writeManifestAtomic(mp, m);
				},
			});
			assert.equal(backupWalFailRes.ok, false);
			assert.equal(backupWalFailRes.action, "rejected");
			assert.equal(backupWalFailRes.reason, "io-error");
			assert.equal(
				backupWalFailRes.conflicts.length >= 2,
				true,
				"must preserve BOTH original conflict and WAL persistence failure",
			);
			assert.equal(
				backupWalFailRes.conflicts[0]?.relPath,
				"src/config/siteConfig.ts",
			);
			assert.equal(backupWalFailRes.conflicts[0]?.reason, "file-locked");
			assert.equal(
				backupWalFailRes.conflicts[1]?.relPath,
				DEFAULT_MANIFEST_REL_PATH,
			);
			const p2Manifest = readMaterializationManifest(mPathP2);
			assert.equal(p2Manifest?.status, "in-progress");
			const origPreRel = p2Manifest?.pendingOps?.[0]?.preimageRelPath;
			assert.ok(origPreRel);
			assert.equal(
				fs.readFileSync(path.join(boxP2.repoRoot, origPreRel), "utf8"),
				"export const hue = 20;\n",
				"preimage must NOT be unlinked when persisting conflictBackupRelPath WAL fails",
			);
		} finally {
			boxP2.cleanup();
		}
	} finally {
		box.cleanup();
	}
});

test("C05 Batch 1B-BE (R05-01 Hue): enforces baseVersion gate, 400-before-409 precedence, prototype-safe 3-way merge, and conflict rejection", async () => {
	const box = createDualSandbox();
	try {
		const wpTpl =
			'export const backgroundWallpaper = {\n\tmode: "fullscreen",\n\twallpaperHuePresets: {\n\t\t"base.webp": 100,\n\t},\n};\n';
		writeText(
			path.join(box.repoRoot, "src/config/backgroundWallpaper.ts"),
			wpTpl,
		);
		writeText(
			path.join(box.contentDir, "config/backgroundWallpaper.ts"),
			wpTpl,
		);
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/backgroundWallpaper.ts": wpTpl,
		});
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
		});
		const wpSrcPath = path.join(
			box.contentDir,
			"config/backgroundWallpaper.ts",
		);

		// 1. Validation precedence: 400 invalid-params FIRST (empty presets, invalid basePresets) -> 409 missing-base-version SECOND
		const emptyPresetsRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{},
		);
		assert.equal(emptyPresetsRes.ok, false);
		if (!emptyPresetsRes.ok) {
			assert.equal(emptyPresetsRes.status, 400);
			assert.equal(emptyPresetsRes.reason, "invalid-params");
		}
		const badBasePresetsRes =
			await bridge.saveWallpaperHuePresetsToContentSource(
				{ "a.webp": 120 },
				{
					baseVersion: "v1",
					basePresets: { "a.webp": Number.NaN },
				},
			);
		assert.equal(badBasePresetsRes.ok, false);
		if (!badBasePresetsRes.ok) {
			assert.equal(badBasePresetsRes.status, 400);
			assert.equal(badBasePresetsRes.reason, "invalid-params");
		}
		const missingVerRes = await bridge.saveWallpaperHuePresetsToContentSource({
			"a.webp": 120,
		});
		assert.equal(missingVerRes.ok, false);
		if (!missingVerRes.ok) {
			assert.equal(missingVerRes.status, 409);
			assert.equal(missingVerRes.reason, "missing-base-version");
		}
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), wpTpl);

		// 2. Two tabs read v1 simultaneously
		const v1Read = bridge.readWallpaperHuePresetsFromContentSource();
		assert.equal(v1Read.ok, true);
		assert.ok(v1Read.ok && v1Read.version.length === 64);
		const v1 = v1Read.ok ? v1Read.version : "";

		// Tab A saves bgA.webp at v1 -> succeeds and produces v2
		const tabARes = await bridge.saveWallpaperHuePresetsToContentSource(
			{ "bgA.webp": 210 },
			{ baseVersion: v1, basePresets: { "bgA.webp": null } },
		);
		assert.equal(tabARes.ok, true);
		assert.ok(tabARes.ok && tabARes.version !== v1 && !tabARes.merged);

		// Tab B edits disjoint keys (including prototype-name key "toString" per P1-5!) from stale v1 -> 3-way merge succeeds without overwriting bgA.webp!
		const tabBRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{ "bgB.webp": 330, toString: 45 },
			{ baseVersion: v1, basePresets: { "bgB.webp": null, toString: null } },
		);
		assert.equal(tabBRes.ok, true);
		if (tabBRes.ok) {
			assert.equal(tabBRes.merged, true);
			assert.deepEqual(tabBRes.presets, {
				"base.webp": 100,
				"bgA.webp": 210,
				"bgB.webp": 330,
				toString: 45,
			});
		}

		// Tab C edits conflicting key bgA.webp from stale v1 -> 409 config-version-conflict with currentVersion/currentPresets/conflictingKeys, ZERO disk overwrite
		const diskBeforeConflict = fs.readFileSync(wpSrcPath, "utf8");
		const tabCRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{ "bgA.webp": 55 },
			{ baseVersion: v1, basePresets: { "bgA.webp": null } },
		);
		assert.equal(tabCRes.ok, false);
		if (!tabCRes.ok) {
			assert.equal(tabCRes.status, 409);
			assert.equal(tabCRes.reason, "config-version-conflict");
			assert.equal(tabCRes.currentVersion, tabBRes.ok ? tabBRes.version : "");
			assert.deepEqual(tabCRes.conflictingKeys, ["bgA.webp"]);
			assert.equal(tabCRes.currentPresets?.["bgA.webp"], 210);
			assert.equal(tabCRes.currentPresets?.["bgB.webp"], 330);
		}
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), diskBeforeConflict);

		// Missing basePresets on stale version -> 409 config-version-conflict
		const noBaseSnapRes = await bridge.saveWallpaperHuePresetsToContentSource(
			{ "bgD.webp": 77 },
			{ baseVersion: v1 },
		);
		assert.equal(noBaseSnapRes.ok, false);
		if (!noBaseSnapRes.ok) {
			assert.equal(noBaseSnapRes.status, 409);
			assert.equal(noBaseSnapRes.reason, "config-version-conflict");
		}
		assert.equal(fs.readFileSync(wpSrcPath, "utf8"), diskBeforeConflict);
	} finally {
		box.cleanup();
	}
});

test("C05 Batch 1B-BE (R05-01 Chat Wallpapers + P1-5): GET read without/with wallpapers, fail-closed slot/id/defaults validation, and strict 3-way merge", async () => {
	const box = createDualSandbox();
	try {
		const chatNoWp = "export const chatConfig = {\n\tenabled: true,\n};\n";
		writeText(path.join(box.repoRoot, "src/config/chatConfig.ts"), chatNoWp);
		writeText(path.join(box.contentDir, "config/chatConfig.ts"), chatNoWp);
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/chatConfig.ts": chatNoWp,
		});
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
		});
		const chatSrcPath = path.join(box.contentDir, "config/chatConfig.ts");

		// 1. readChatWallpapersFromContentSource on chatConfig WITHOUT wallpapers property returns canonical empty + version
		const readEmpty = bridge.readChatWallpapersFromContentSource();
		assert.equal(readEmpty.ok, true);
		if (readEmpty.ok) {
			assert.equal(readEmpty.version.length, 64);
			assert.equal(readEmpty.source, "content-repo");
			assert.deepEqual(readEmpty.wallpapers, {
				defaultOpacity: 0.2,
				defaults: { left: "", center: "", right: "", input: "" },
				items: [],
			});
		}

		// 2. P1-5 Fail-closed validation (NEVER coerce invalid slot to "center" or silently clear dangling defaults!)
		const makeItem = (
			id: string,
			slot: "left" | "center" | "right" | "input",
			opacity = 0.2,
		): ChatWallpaperItemPayload => ({
			id,
			slot,
			name: `Item ${id}`,
			src: `/wallpapers/chat/${slot}/${id}.webp`,
			thumbSrc: `/wallpapers/chat/${slot}/thumbs/${id}.webp`,
			mode: "wallpaper",
			fit: "cover",
			opacity,
			scale: 1,
			offsetX: 0,
			offsetY: 0,
			blurEnabled: false,
			blur: 8,
		});

		const invalidSlotRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: {},
				items: [
					{
						...makeItem("bad-slot", "center"),
						slot: "unknown-slot" as "center",
					},
				],
			},
			{ baseVersion: readEmpty.ok ? readEmpty.version : "" },
		);
		assert.equal(invalidSlotRes.ok, false);
		if (!invalidSlotRes.ok) assert.equal(invalidSlotRes.status, 400);

		const dupIdRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: {},
				items: [makeItem("dup", "left"), makeItem("dup", "right")],
			},
			{ baseVersion: readEmpty.ok ? readEmpty.version : "" },
		);
		assert.equal(dupIdRes.ok, false);
		if (!dupIdRes.ok) assert.equal(dupIdRes.status, 400);

		const danglingDefaultRes =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.2,
					defaults: { left: "missing-id" },
					items: [makeItem("c1", "center")],
				},
				{ baseVersion: readEmpty.ok ? readEmpty.version : "" },
			);
		assert.equal(danglingDefaultRes.ok, false);
		if (!danglingDefaultRes.ok) assert.equal(danglingDefaultRes.status, 400);

		const wrongSlotDefaultRes =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.2,
					defaults: { left: "c1" },
					items: [makeItem("c1", "center")],
				},
				{ baseVersion: readEmpty.ok ? readEmpty.version : "" },
			);
		assert.equal(wrongSlotDefaultRes.ok, false);
		if (!wrongSlotDefaultRes.ok) assert.equal(wrongSlotDefaultRes.status, 400);

		const missingBaseVerRes =
			await bridge.saveChatWallpapersConfigToContentSource({
				defaultOpacity: 0.2,
				defaults: {},
				items: [],
			});
		assert.equal(missingBaseVerRes.ok, false);
		if (!missingBaseVerRes.ok) {
			assert.equal(missingBaseVerRes.status, 409);
			assert.equal(missingBaseVerRes.reason, "missing-base-version");
		}

		// 3. Seed v1 with [c1, l1]
		const c1 = makeItem("c1", "center", 0.2);
		const l1 = makeItem("l1", "left", 0.25);
		const seedRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "l1", center: "c1", right: "", input: "" },
				items: [c1, l1],
			},
			{ baseVersion: readEmpty.ok ? readEmpty.version : "" },
		);
		assert.equal(seedRes.ok, true);
		const v1Read = bridge.readChatWallpapersFromContentSource();
		assert.equal(v1Read.ok, true);
		const v1Ver = v1Read.ok ? v1Read.version : "";
		const v1Snap = v1Read.ok ? v1Read.wallpapers : { items: [] };

		// Tab A adds r1 and sets defaults.right = "r1"
		const r1 = makeItem("r1", "right", 0.3);
		const tabARes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "l1", center: "c1", right: "r1", input: "" },
				items: [c1, l1, r1],
			},
			{ baseVersion: v1Ver, baseWallpapers: v1Snap },
		);
		assert.equal(tabARes.ok, true);

		// Tab B (stale v1) modifies l1.opacity AND adds in1 + sets defaults.input = "in1" -> clean 3-way merge preserving curr order [c1, l1', r1] + [in1]
		const in1 = makeItem("in1", "input", 0.15);
		const l1Edited = { ...l1, opacity: 0.45 };
		const tabBRes = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "l1", center: "c1", right: "", input: "in1" },
				items: [c1, l1Edited, in1],
			},
			{ baseVersion: v1Ver, baseWallpapers: v1Snap },
		);
		assert.equal(tabBRes.ok, true);
		if (tabBRes.ok) {
			assert.equal(tabBRes.merged, true);
			assert.deepEqual(
				tabBRes.wallpapers.items.map((i) => i.id),
				["c1", "l1", "r1", "in1"],
			);
			assert.equal(tabBRes.wallpapers.items[1]?.opacity, 0.45);
			assert.deepEqual(tabBRes.wallpapers.defaults, {
				left: "l1",
				center: "c1",
				right: "r1",
				input: "in1",
			});
		}

		// 4. Conflict matrix: both-modified, defaults conflict, and delete-vs-default dangling target -> 409 zero disk mutation
		const v2Read = bridge.readChatWallpapersFromContentSource();
		assert.equal(v2Read.ok, true);
		const v2Ver = v2Read.ok ? v2Read.version : "";
		const v2Snap = v2Read.ok ? v2Read.wallpapers : { items: [] };

		// Tab X deletes c1 (clearing defaults.center) -> succeeds as v3
		const delC1Res = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "l1", center: "", right: "r1", input: "in1" },
				items: [l1Edited, r1, in1],
			},
			{ baseVersion: v2Ver, baseWallpapers: v2Snap },
		);
		assert.equal(delC1Res.ok, true);
		const diskAtV3 = fs.readFileSync(chatSrcPath, "utf8");

		// Tab Y (stale v2) modifies c1 -> delete-modify conflict (409)
		const delModConflict = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "l1", center: "c1", right: "r1", input: "in1" },
				items: [{ ...c1, opacity: 0.9 }, l1Edited, r1, in1],
			},
			{ baseVersion: v2Ver, baseWallpapers: v2Snap },
		);
		assert.equal(delModConflict.ok, false);
		if (!delModConflict.ok) {
			assert.equal(delModConflict.status, 409);
			assert.equal(delModConflict.reason, "config-version-conflict");
			assert.equal(
				delModConflict.conflicts?.includes("item:c1:delete-modify"),
				true,
			);
			assert.equal(
				delModConflict.currentVersion,
				delC1Res.ok ? delC1Res.version : "",
			);
		}
		assert.equal(fs.readFileSync(chatSrcPath, "utf8"), diskAtV3);

		// Post-merge dangling default: seed base with c1 & c2 (defaults.center = "c2"), Tab 1 deletes c1 while Tab 2 switches defaults.center = "c1" -> MUST 409 dangling-target!
		const c2 = makeItem("c2", "center", 0.2);
		const seedDangle = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "", center: "c2", right: "", input: "" },
				items: [c1, c2],
			},
			{ baseVersion: delC1Res.ok ? delC1Res.version : "" },
		);
		assert.equal(seedDangle.ok, true);
		const baseDangle = bridge.readChatWallpapersFromContentSource();
		assert.equal(baseDangle.ok, true);
		// Tab 1 deletes c1
		const tab1Del = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "", center: "c2", right: "", input: "" },
				items: [c2],
			},
			{ baseVersion: baseDangle.ok ? baseDangle.version : "" },
		);
		assert.equal(tab1Del.ok, true);
		// Tab 2 (stale) points defaults.center to c1 (without editing c1 itself) -> merged defaults.center="c1" has no item c1 -> MUST 409!
		const tab2Dangle = await bridge.saveChatWallpapersConfigToContentSource(
			{
				defaultOpacity: 0.2,
				defaults: { left: "", center: "c1", right: "", input: "" },
				items: [c1, c2],
			},
			{
				baseVersion: baseDangle.ok ? baseDangle.version : "",
				baseWallpapers: baseDangle.ok ? baseDangle.wallpapers : { items: [] },
			},
		);
		assert.equal(tab2Dangle.ok, false);
		if (!tab2Dangle.ok) {
			assert.equal(tab2Dangle.status, 409);
			assert.equal(tab2Dangle.reason, "config-version-conflict");
			assert.equal(
				tab2Dangle.conflicts?.includes("defaults.center:dangling-target"),
				true,
			);
		}
	} finally {
		box.cleanup();
	}
});

test("C05 Batch 1B-BE (R05-04 + P1-1): continuous retry across mid-install EBUSY for upload & chatConfig save, byte-verified retryUploadId, tamper/mainReused guards, and astro.config.mjs API wiring", async () => {
	const box = createDualSandbox();
	try {
		const chatInitial =
			"export const chatConfig = {\n\tenabled: true,\n\twallpapers: {\n\t\tdefaultOpacity: 0.2,\n\t\tdefaults: { left: '', center: '', right: '', input: '' },\n\t\titems: [],\n\t},\n};\n";
		writeText(path.join(box.repoRoot, "src/config/chatConfig.ts"), chatInitial);
		writeText(path.join(box.contentDir, "config/chatConfig.ts"), chatInitial);
		const fake = createFakeGitFixture(box.repoRoot, {
			"src/config/chatConfig.ts": chatInitial,
		});
		assert.equal(
			syncContentWorkspace({
				repoRoot: box.repoRoot,
				contentDir: box.contentDir,
				git: fake.adapter,
				silent: true,
			}).ok,
			true,
		);

		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);

		// 3A. Upload thumb destination install EBUSY -> WAL rolls back cleanly -> retryUploadId reuses byte-verified files -> zero orphans!
		let failThumbInstallOnce = true;
		let failChatDestInstallOnce = false;
		const bridge = createDevContentBridge({
			repoRoot: box.repoRoot,
			envContentDir: box.contentDir,
			git: fake.adapter,
			now: () => 1767225600000,
			destInstallOptions: {
				linkSyncImpl: (src, dest) => {
					const normDest = dest.replace(/\\/g, "/");
					if (failThumbInstallOnce && normDest.includes("/thumbs/")) {
						failThumbInstallOnce = false;
						throw Object.assign(new Error("EBUSY: thumb dest locked"), {
							code: "EBUSY",
						});
					}
					if (
						failChatDestInstallOnce &&
						normDest.endsWith("/src/config/chatConfig.ts")
					) {
						failChatDestInstallOnce = false;
						throw Object.assign(new Error("EBUSY: chatConfig dest locked"), {
							code: "EBUSY",
						});
					}
					fs.linkSync(src, dest);
				},
			},
		});

		const deterministicEncoder = {
			async encodeMain(
				_buf: Buffer,
				_slot: "left" | "center" | "right" | "input",
				outTempPath: string,
			) {
				fs.writeFileSync(outTempPath, Buffer.from("DETERMINISTIC-MAIN-WEBP"));
			},
			async encodeThumb(_buf: Buffer, outTempPath: string) {
				fs.writeFileSync(outTempPath, Buffer.from("DETERMINISTIC-THUMB-WEBP"));
			},
		};

		// Attempt 1: main syncs, thumb hits EBUSY -> WAL rolls back (status=idle) & returns retryUploadId
		const uploadAttempt1 = await bridge.uploadChatWallpaperToContentSource({
			slot: "center",
			name: "retry-sky.png",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			encoder: deterministicEncoder,
		});
		assert.equal(uploadAttempt1.ok, false);
		assert.ok(!uploadAttempt1.ok && uploadAttempt1.retryUploadId);
		const retryId = !uploadAttempt1.ok
			? (uploadAttempt1.retryUploadId ?? "")
			: "";
		assert.equal(retryId.startsWith("center-"), true);
		assert.equal(
			readMaterializationManifest(manifestPath)?.status,
			"committed",
			"R05-04: thumb EBUSY rollback must leave manifest committed for continuous retry",
		);

		// Invalid/wrong-slot retryUploadId rejected with 400
		const badRetryIdRes = await bridge.uploadChatWallpaperToContentSource({
			slot: "center",
			name: "retry-sky.png",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			retryUploadId: "left-wrong-slot",
			encoder: deterministicEncoder,
		});
		assert.equal(badRetryIdRes.ok, false);
		if (!badRetryIdRes.ok) assert.equal(badRetryIdRes.status, 400);

		const traversalRetryRes = await bridge.uploadChatWallpaperToContentSource({
			slot: "center",
			name: "retry-sky.png",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			retryUploadId: "center-../escape",
			encoder: deterministicEncoder,
		});
		assert.equal(traversalRetryRes.ok, false);
		if (!traversalRetryRes.ok) assert.equal(traversalRetryRes.status, 400);

		// Tamper protection (P1-1): altered content-repo thumb bytes MUST fail-closed 409 (never silently reuse!)
		const contentMainPath = path.join(
			box.contentDir,
			`public/wallpapers/chat/center/${retryId}.webp`,
		);
		const contentThumbPath = path.join(
			box.contentDir,
			`public/wallpapers/chat/center/thumbs/${retryId}.webp`,
		);
		const savedThumbBytes = fs.readFileSync(contentThumbPath);
		fs.writeFileSync(contentThumbPath, Buffer.from("TAMPERED-THUMB-BYTES"));
		const tamperedRetryRes = await bridge.uploadChatWallpaperToContentSource({
			slot: "center",
			name: "retry-sky.png",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			retryUploadId: retryId,
			encoder: deterministicEncoder,
		});
		assert.equal(tamperedRetryRes.ok, false);
		if (!tamperedRetryRes.ok) {
			assert.equal(tamperedRetryRes.status, 409);
			assert.equal(tamperedRetryRes.reason, "source-concurrently-modified");
		}

		// P1-1 mainReused protection: if thumb is missing and thumb install throws, already-materialized contentMainPath MUST NOT be unlinked!
		fs.unlinkSync(contentThumbPath);
		const mainReusedFailThumb = await bridge.uploadChatWallpaperToContentSource(
			{
				slot: "center",
				name: "retry-sky.png",
				dataUrl: "data:image/png;base64,iVBORw0KGgo=",
				retryUploadId: retryId,
				encoder: deterministicEncoder,
				renameSyncImpl: () => {
					throw Object.assign(new Error("EBUSY on thumb install"), {
						code: "EBUSY",
					});
				},
			},
		);
		assert.equal(mainReusedFailThumb.ok, false);
		assert.equal(
			fs.existsSync(contentMainPath),
			true,
			"P1-1: thumb failure during retry MUST NOT unlink already-materialized main image",
		);
		fs.writeFileSync(contentThumbPath, savedThumbBytes);

		// Attempt 2: clean continuous retry with retryUploadId converges to 200 with ZERO orphan files
		const uploadAttempt2 = await bridge.uploadChatWallpaperToContentSource({
			slot: "center",
			name: "retry-sky.png",
			dataUrl: "data:image/png;base64,iVBORw0KGgo=",
			retryUploadId: retryId,
			encoder: deterministicEncoder,
		});
		assert.equal(uploadAttempt2.ok, true);
		if (uploadAttempt2.ok) {
			assert.equal(uploadAttempt2.item.id, retryId);
			assert.equal(uploadAttempt2.mainSyncResult.action, "skipped-identical");
			assert.equal(uploadAttempt2.thumbSyncResult.action, "copied");
		}
		const centerFiles = fs
			.readdirSync(path.join(box.contentDir, "public/wallpapers/chat/center"))
			.filter((n) => n.endsWith(".webp"));
		const thumbFiles = fs
			.readdirSync(
				path.join(box.contentDir, "public/wallpapers/chat/center/thumbs"),
			)
			.filter((n) => n.endsWith(".webp"));
		assert.deepEqual(centerFiles, [`${retryId}.webp`]);
		assert.deepEqual(thumbFiles, [`${retryId}.webp`]);

		// 3B. saveChatWallpapersConfigToContentSource destination install EBUSY -> WAL rolls back cleanly -> continuous retry with SAME baseVersion+baseWallpapers converges to 200!
		const chatBaseline = bridge.readChatWallpapersFromContentSource();
		assert.equal(chatBaseline.ok, true);
		const uploadedItem = uploadAttempt2.ok ? uploadAttempt2.item : null;
		assert.ok(uploadedItem);
		const nextChatPayload = {
			defaultOpacity: 0.25,
			defaults: { left: "", center: uploadedItem.id, right: "", input: "" },
			items: [uploadedItem],
		};

		failChatDestInstallOnce = true;
		const saveAttempt1 = await bridge.saveChatWallpapersConfigToContentSource(
			nextChatPayload,
			{
				baseVersion: chatBaseline.ok ? chatBaseline.version : "",
				baseWallpapers: chatBaseline.ok
					? chatBaseline.wallpapers
					: { items: [] },
			},
		);
		assert.equal(saveAttempt1.ok, false);
		assert.equal(saveAttempt1.status, 409);
		assert.equal(
			readMaterializationManifest(manifestPath)?.status,
			"committed",
			"R05-04: chatConfig dest EBUSY rollback must leave manifest committed",
		);
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/chatConfig.ts"),
				"utf8",
			),
			chatInitial,
			"main repo shadow must be restored cleanly after EBUSY",
		);

		// Continuous retry with ORIGINAL baseVersion + baseWallpapers converges idempotently to 200!
		const saveAttempt2 = await bridge.saveChatWallpapersConfigToContentSource(
			nextChatPayload,
			{
				baseVersion: chatBaseline.ok ? chatBaseline.version : "",
				baseWallpapers: chatBaseline.ok
					? chatBaseline.wallpapers
					: { items: [] },
			},
		);
		assert.equal(saveAttempt2.ok, true);
		if (saveAttempt2.ok) {
			assert.equal(saveAttempt2.syncResult.action, "copied");
			assert.equal(saveAttempt2.wallpapers.items.length, 1);
			assert.equal(saveAttempt2.wallpapers.items[0]?.id, uploadedItem.id);
		}
		assert.equal(
			fs.readFileSync(
				path.join(box.repoRoot, "src/config/chatConfig.ts"),
				"utf8",
			),
			fs.readFileSync(
				path.join(box.contentDir, "config/chatConfig.ts"),
				"utf8",
			),
		);

		// External concurrent modification during retry MUST fail-closed 409 (never silently overwrite!)
		const v2Read = bridge.readChatWallpapersFromContentSource();
		assert.equal(v2Read.ok, true);
		failChatDestInstallOnce = true;
		const saveAttempt3Fail =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.4,
					defaults: { left: "", center: uploadedItem.id, right: "", input: "" },
					items: [{ ...uploadedItem, opacity: 0.4 }],
				},
				{
					baseVersion: v2Read.ok ? v2Read.version : "",
					baseWallpapers: v2Read.ok ? v2Read.wallpapers : { items: [] },
				},
			);
		assert.equal(saveAttempt3Fail.ok, false);
		// External editor alters contentDir/config/chatConfig.ts defaultOpacity to 0.75 before client retries!
		const srcChatFile = path.join(box.contentDir, "config/chatConfig.ts");
		const extEdited = fs
			.readFileSync(srcChatFile, "utf8")
			.replace("defaultOpacity: 0.4,", "defaultOpacity: 0.75,");
		writeText(srcChatFile, extEdited);
		const retryAfterExtEdit =
			await bridge.saveChatWallpapersConfigToContentSource(
				{
					defaultOpacity: 0.4,
					defaults: { left: "", center: uploadedItem.id, right: "", input: "" },
					items: [{ ...uploadedItem, opacity: 0.4 }],
				},
				{
					baseVersion: v2Read.ok ? v2Read.version : "",
					baseWallpapers: v2Read.ok ? v2Read.wallpapers : { items: [] },
				},
			);
		assert.equal(retryAfterExtEdit.ok, false);
		if (!retryAfterExtEdit.ok) {
			assert.equal(retryAfterExtEdit.status, 409);
			assert.equal(retryAfterExtEdit.reason, "config-version-conflict");
			assert.equal(
				retryAfterExtEdit.conflicts?.includes("defaultOpacity"),
				true,
			);
		}
		assert.equal(fs.readFileSync(srcChatFile, "utf8"), extEdited);

		// 3C. astro.config.mjs API contract check (incl. IPv6 "[::1]" origin P2-2) + symlink read 409 (P2-1)
		const astroCfg = fs.readFileSync(
			path.join(process.cwd(), "astro.config.mjs"),
			"utf8",
		);
		for (const token of [
			"readChatWallpapersFromContentSource",
			"baseVersion",
			"basePresets",
			"baseWallpapers",
			"retryUploadId",
			"currentVersion",
			"currentPresets",
			"currentWallpapers",
			"conflictingKeys",
			"conflicts",
			'"[::1]"',
		]) {
			assert.equal(
				astroCfg.includes(token),
				true,
				`astro.config.mjs must wire ${token}`,
			);
		}

		// P2-1: symlink/junction inside contentDir/config MUST fail-closed 409 symlink-not-supported on GET read instead of silently falling back to main-template-readonly
		const symBox = createDualSandbox();
		try {
			const extDir = path.join(path.dirname(symBox.contentDir), "ext-config");
			fs.mkdirSync(extDir, { recursive: true });
			writeText(path.join(extDir, "chatConfig.ts"), chatInitial);
			writeText(
				path.join(extDir, "backgroundWallpaper.ts"),
				'export const backgroundWallpaper = { wallpaperHuePresets: { "a.webp": 10 } };\n',
			);
			fs.symlinkSync(
				extDir,
				path.join(symBox.contentDir, "config"),
				process.platform === "win32" ? "junction" : "dir",
			);
			const symBridge = createDevContentBridge({
				repoRoot: symBox.repoRoot,
				envContentDir: symBox.contentDir,
				git: createFakeGitFixture(symBox.repoRoot, {}).adapter,
			});
			const symChatRead = symBridge.readChatWallpapersFromContentSource();
			assert.equal(symChatRead.ok, false);
			if (!symChatRead.ok) {
				assert.equal(symChatRead.status, 409);
				assert.equal(symChatRead.reason, "symlink-not-supported");
			}
			const symHueRead = symBridge.readWallpaperHuePresetsFromContentSource();
			assert.equal(symHueRead.ok, false);
			if (!symHueRead.ok) {
				assert.equal(symHueRead.status, 409);
				assert.equal(symHueRead.reason, "symlink-not-supported");
			}
		} finally {
			symBox.cleanup();
		}
	} finally {
		box.cleanup();
	}
});
