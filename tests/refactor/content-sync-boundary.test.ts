import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
	applySinglePathWatcherEvent,
	createGitRepoAdapter,
	DEFAULT_MANIFEST_REL_PATH,
	type GitRepoAdapter,
	inspectContentWorkspace,
	readMaterializationManifest,
	recordSkippedNoSourceLifecycle,
	resetContentWorkspace,
	sha256File,
	syncContentWorkspace,
	writeManifestAtomic,
} from "../../scripts/content-materialization";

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
