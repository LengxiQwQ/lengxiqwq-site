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
	computeGitHeadCacheKeyForRepo,
	createGitRepoAdapter,
	DEFAULT_MANIFEST_REL_PATH,
	type GitRepoAdapter,
	hasSymlinkSegment,
	inspectContentWorkspace,
	installExclusive,
	isIgnoredSystemFile,
	readMaterializationManifest,
	recordSkippedNoSourceLifecycle,
	resetContentWorkspace,
	resolveBoundDevContentSource,
	resolveConfiguredContentSource,
	returnCapturedPreimage,
	SYNC_TEMP_PREFIX,
	sha256File,
	stageCopyWithSha256,
	syncContentWorkspace,
	validateBaselineHead,
	writeManifestAtomic,
} from "../../scripts/content-materialization";
import {
	createDevContentBridge,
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
					const err = new Error("EBUSY: copy fail") as NodeJS.ErrnoException;
					err.code = "EBUSY";
					throw err;
				},
			});
			assert.equal(copyFailWatch.ok, false);
			assert.equal(copyFailWatch.reason, "file-locked");
			const walInProg = readMaterializationManifest(
				path.join(walBox.repoRoot, DEFAULT_MANIFEST_REL_PATH),
			);
			assert.equal(walInProg?.status, "in-progress");
			assert.equal(walInProg?.pendingOps?.length, 1);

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

test("F01 (R03): cross-process op.lock blocks live PID & corrupt payload fail-closed, and safely reclaims dead PID via rename", () => {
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

		// 3. Dead PID (real exited child process) is atomically reclaimed via rename and sync succeeds cleanly
		const exitedChild = spawnSync(process.execPath, ["-e", ""]);
		assert.ok(exitedChild.pid && exitedChild.pid > 0);
		writeText(
			lockPath,
			JSON.stringify({
				pid: exitedChild.pid,
				token: "dead-process-token",
				startedAt: new Date(0).toISOString(),
			}),
		);
		const deadReclaimSync = syncContentWorkspace({
			repoRoot: box.repoRoot,
			contentDir: box.contentDir,
			git: fake.adapter,
			silent: true,
		});
		assert.equal(deadReclaimSync.ok, true);
		assert.equal(
			fs.existsSync(lockPath),
			false,
			"op.lock must be released in finally after reclaiming stale lock",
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

test("R-C03-B1A P1-3: acquireOperationLock enforces strict whitelist dead-lock reclaim and atomic publish", () => {
	const box = createDualSandbox();
	try {
		const manifestPath = path.join(box.repoRoot, DEFAULT_MANIFEST_REL_PATH);
		const lockPath = path.join(box.repoRoot, ".temp-content-sync/op.lock");

		// 1. 0-byte lock file -> strict fail-closed without deleting op.lock
		writeText(lockPath, "");
		const emptyLockRes = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(emptyLockRes.ok, false);
		if (!emptyLockRes.ok) {
			assert.equal(emptyLockRes.reason, "operation-locked");
		}
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), "");

		// 2. Half-written JSON lock file -> strict fail-closed without deleting op.lock
		writeText(lockPath, '{"pid": 123, "tok');
		const halfLockRes = acquireOperationLock(box.repoRoot, manifestPath);
		assert.equal(halfLockRes.ok, false);
		assert.equal(fs.existsSync(lockPath), true);
		assert.equal(fs.readFileSync(lockPath, "utf8"), '{"pid": 123, "tok');

		// 3. Reclaim race: dead lock at op.lock gets replaced by 0-byte file right before rename ->
		//    MUST NOT delete; MUST restore via installExclusive and return operation-locked!
		const deadChild = spawnSync(process.execPath, ["-e", ""]);
		assert.ok(deadChild.pid && deadChild.pid > 0);
		writeText(
			lockPath,
			JSON.stringify({
				pid: deadChild.pid,
				token: "dead-tok-1",
				startedAt: new Date(0).toISOString(),
			}),
		);
		const raceEmptyRes = acquireOperationLock(box.repoRoot, manifestPath, {
			renameSyncImpl(oldPath, newPath) {
				// Simulate concurrent writer replacing op.lock with an incomplete 0-byte file right before rename
				fs.writeFileSync(oldPath, "", "utf8");
				fs.renameSync(oldPath, newPath);
			},
		});
		assert.equal(raceEmptyRes.ok, false);
		if (!raceEmptyRes.ok) {
			assert.equal(raceEmptyRes.reason, "operation-locked");
		}
		assert.equal(
			fs.existsSync(lockPath),
			true,
			"claimed 0-byte lock must be restored to op.lock, never deleted",
		);
		assert.equal(fs.readFileSync(lockPath, "utf8"), "");

		// 4. Reclaim race: dead lock gets replaced by another live PID right before rename ->
		//    MUST restore live lock to op.lock and fail closed!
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
		const raceLiveRes = acquireOperationLock(box.repoRoot, manifestPath, {
			renameSyncImpl(oldPath, newPath) {
				fs.writeFileSync(oldPath, livePayload, "utf8");
				fs.renameSync(oldPath, newPath);
			},
		});
		assert.equal(raceLiveRes.ok, false);
		if (!raceLiveRes.ok) {
			assert.equal(raceLiveRes.reason, "operation-locked");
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
			await noSourceBridge.saveWallpaperHuePresetsToContentSource({
				"demo.webp": 240,
			});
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
			await noSourceBridge.saveChatWallpapersConfigToContentSource({
				defaultOpacity: 0.3,
				defaults: { center: "x" },
				items: [],
			});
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
		const saveHue = await bridge.saveWallpaperHuePresetsToContentSource({
			"new-bg.webp": 215,
		});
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
		const mainChatPath = path.join(box.repoRoot, "src/config/chatConfig.ts");
		const dirtyChat = `${chatContent}// local user edit\n`;
		writeText(mainChatPath, dirtyChat);
		const dirtySave = await bridge.saveChatWallpapersConfigToContentSource({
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
		});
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
		const cleanSave = await bridge.saveChatWallpapersConfigToContentSource({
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
		});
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
		const [uploadRes, hueRes, watchRes] = await Promise.all([
			bridge.uploadChatWallpaperToContentSource({
				slot: "center",
				name: "Summer Sky.png",
				dataUrl: "data:image/png;base64,iVBORw0KGgo=",
				encoder,
			}),
			bridge.saveWallpaperHuePresetsToContentSource({ "a.webp": 210 }),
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
		const specialSaveChat =
			await bridge.saveChatWallpapersConfigToContentSource({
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
			});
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

		const specialSaveHue = await bridge.saveWallpaperHuePresetsToContentSource({
			"bg-$&-$$.webp": 240,
		});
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
		const badWpRes = await bridge.saveWallpaperHuePresetsToContentSource({
			"x.webp": 100,
		});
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
			await bridge.saveChatWallpapersConfigToContentSource({
				defaultOpacity: 0.2,
				defaults: {},
				items: [],
			});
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
