import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { compile } from "svelte/compiler";
import ts from "typescript";
import type { SearchResult } from "../../src/global";
import {
	createPagefindClient,
	createPagefindSearchController,
	getSharedPagefindClient,
	isPagefindInstanceReady,
	isSearchPanelInteractionActive,
	type PagefindEventTargetLike,
	type PagefindLoadStatus,
	type PagefindSearchSnapshot,
	type PagefindWindowLike,
	resolveSearchPanelVisibility,
} from "../../src/utils/pagefind-client";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

function createDeferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function createFakeDocument(): PagefindEventTargetLike & {
	dispatch: (type: string) => void;
	listenerCount: (type: string) => number;
	totalListeners: () => number;
} {
	const map = new Map<string, Set<EventListenerOrEventListenerObject>>();
	return {
		addEventListener(type, listener) {
			let set = map.get(type);
			if (!set) {
				set = new Set();
				map.set(type, set);
			}
			set.add(listener);
		},
		removeEventListener(type, listener) {
			map.get(type)?.delete(listener);
		},
		dispatch(type) {
			const evt = { type } as Event;
			for (const listener of Array.from(map.get(type) ?? [])) {
				if (typeof listener === "function") {
					listener(evt);
				} else {
					listener.handleEvent(evt);
				}
			}
		},
		listenerCount(type) {
			return map.get(type)?.size ?? 0;
		},
		totalListeners() {
			let count = 0;
			for (const set of map.values()) {
				count += set.size;
			}
			return count;
		},
	};
}

function createFakeTimers() {
	let nextId = 1;
	const tasks = new Map<number, { fn: () => void; ms: number }>();
	return {
		setTimeoutFn(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
			const id = nextId++;
			tasks.set(id, { fn, ms });
			return id as unknown as ReturnType<typeof setTimeout>;
		},
		clearTimeoutFn(id: ReturnType<typeof setTimeout>): void {
			tasks.delete(id as unknown as number);
		},
		get activeCount(): number {
			return tasks.size;
		},
		flushAll(): void {
			for (const [id, task] of Array.from(tasks.entries())) {
				tasks.delete(id);
				task.fn();
			}
		},
	};
}

function makeResult(url: string, title: string, excerpt: string): SearchResult {
	return {
		url,
		meta: { title },
		excerpt,
	};
}

async function flushMicrotasks(rounds = 6): Promise<void> {
	for (let i = 0; i < rounds; i += 1) {
		await Promise.resolve();
	}
}

describe("F12: Unified Pagefind Client & Search Controller Reliability", () => {
	it("treats initial pagefindloaderror as error (never ready), retries automatically when user keeps typing, and executes query with the latest keyword once ready", async () => {
		const doc = createFakeDocument();
		const timers = createFakeTimers();
		let loadCalls = 0;
		const searchedQueries: string[] = [];
		const load1 = createDeferred<void>();
		const load2 = createDeferred<void>();

		const win: PagefindWindowLike = {
			__loadPagefind() {
				loadCalls += 1;
				if (loadCalls === 1) {
					// Mirrors Navbar.astro contract: catches internally, clears slots, dispatches pagefindloaderror, resolves undefined
					return load1.promise.then(() => {
						win.__pagefindLoadPromise = undefined;
						win.__pagefindLoading = undefined;
						doc.dispatch("pagefindloaderror");
					});
				}
				return load2.promise.then(() => {
					win.pagefind = {
						async search(query: string) {
							searchedQueries.push(query);
							return {
								results: [
									{
										data: async () =>
											makeResult(
												`/posts/${query}/`,
												`Result for ${query}`,
												`Matched <mark>${query}</mark>`,
											),
									},
								],
							};
						},
					};
					doc.dispatch("pagefindready");
				});
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		let currentKeyword = "";
		const snapshots: PagefindSearchSnapshot[] = [];

		const controller = createPagefindSearchController({
			client,
			getKeyword: () => currentKeyword,
			debounceMs: 300,
			onStateChange: (s) => snapshots.push(s),
			setTimeoutFn: timers.setTimeoutFn,
			clearTimeoutFn: timers.clearTimeoutFn,
		});

		try {
			// User types initial query "ast" -> triggers load #1
			currentKeyword = "ast";
			controller.scheduleSearch(currentKeyword);
			assert.equal(loadCalls, 1);
			assert.equal(client.getStatus(), "loading");
			assert.equal(client.isReady(), false);

			// Load #1 fails via pagefindloaderror -> MUST become "error", NEVER "ready"
			load1.resolve();
			await flushMicrotasks();
			assert.equal(client.getStatus(), "error");
			assert.equal(client.isReady(), false);
			assert.equal(controller.getState().loadStatus, "error");
			assert.equal(controller.getState().results.length, 0);
			assert.equal(searchedQueries.length, 0);

			// User continues typing "astro" -> automatically triggers load #2 (retry)
			currentKeyword = "astro";
			controller.scheduleSearch(currentKeyword);
			assert.equal(loadCalls, 2);
			assert.equal(client.getStatus(), "loading");

			// While retry #2 is still in flight, user types even newer keyword "astro 7"
			currentKeyword = "astro 7";
			controller.scheduleSearch(currentKeyword);
			// Must reuse in-flight retry #2 without starting load #3
			assert.equal(loadCalls, 2);

			// Retry #2 succeeds -> must automatically run search with the LATEST keyword ("astro 7")
			load2.resolve();
			await flushMicrotasks();

			assert.equal(client.getStatus(), "ready");
			assert.equal(client.isReady(), true);
			assert.deepEqual(searchedQueries, ["astro 7"]);
			assert.equal(controller.getState().loadStatus, "ready");
			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().results.length, 1);
			assert.equal(
				controller.getState().results[0].meta.title,
				"Result for astro 7",
			);
			assert.ok(snapshots.some((s) => s.loadStatus === "error"));
			assert.ok(
				snapshots.some(
					(s) => s.loadStatus === "ready" && s.results.length === 1,
				),
			);
		} finally {
			controller.dispose();
			client.dispose();
		}
	});

	it("immediately transitions to error (never stuck in loading) when window.__loadPagefind is missing in PROD, and recovers if loader appears on retry", async () => {
		const doc = createFakeDocument();
		const win: PagefindWindowLike = {};
		const client = createPagefindClient({ isDev: false, win, doc });
		const seenStatuses: PagefindLoadStatus[] = [];
		const unsub = client.subscribe((s) => seenStatuses.push(s));

		try {
			assert.equal(client.getStatus(), "idle");
			const first = await client.ensureLoaded();
			assert.equal(first, "error");
			assert.equal(client.getStatus(), "error");
			assert.equal(client.isReady(), false);
			assert.deepEqual(seenStatuses, ["error"]);

			// Repeated ensureLoaded while loader is still missing stays "error" immediately
			const second = await client.ensureLoaded();
			assert.equal(second, "error");
			assert.equal(client.getStatus(), "error");

			// If loader later becomes available, retry recovers cleanly
			win.__loadPagefind = async () => {
				win.pagefind = {
					async search() {
						return {
							results: [
								{
									data: async () =>
										makeResult("/ok/", "Recovered", "<mark>ok</mark>"),
								},
							],
						};
					},
				};
				doc.dispatch("pagefindready");
			};
			const third = await client.retry();
			assert.equal(third, "ready");
			assert.equal(client.isReady(), true);
			assert.deepEqual(seenStatuses, ["error", "loading", "ready"]);
		} finally {
			unsub();
			client.dispose();
		}
	});

	it("cleans up Page A subscriptions and timers on unmount, detaches DOM listeners when zero subscribers remain, and succeeds cleanly on Page B", async () => {
		const doc = createFakeDocument();
		const timersA = createFakeTimers();
		const timersB = createFakeTimers();
		let attempt = 0;

		const win: PagefindWindowLike = {
			__loadPagefind() {
				attempt += 1;
				if (attempt === 1) {
					return Promise.reject(new Error("Network offline on Page A"));
				}
				return Promise.resolve().then(() => {
					win.pagefind = {
						async search(query: string) {
							return {
								results: [
									{
										data: async () =>
											makeResult(
												`/b/${query}`,
												`Page B ${query}`,
												`<mark>${query}</mark>`,
											),
									},
								],
							};
						},
					};
					doc.dispatch("pagefindready");
				});
			},
		};

		const sharedClient = createPagefindClient({ isDev: false, win, doc });

		// Mount Page A consumer
		const keywordA = "page-a";
		const eventsA: PagefindSearchSnapshot[] = [];
		const controllerA = createPagefindSearchController({
			client: sharedClient,
			getKeyword: () => keywordA,
			onStateChange: (s) => eventsA.push(s),
			setTimeoutFn: timersA.setTimeoutFn,
			clearTimeoutFn: timersA.clearTimeoutFn,
		});

		assert.equal(doc.listenerCount("pagefindready"), 1);
		assert.equal(doc.listenerCount("pagefindloaderror"), 1);

		// Fail on Page A
		await controllerA.runSearchNow(keywordA);
		await flushMicrotasks();
		assert.equal(sharedClient.getStatus(), "error");
		assert.equal(controllerA.getState().loadStatus, "error");
		const eventsABeforeLeave = eventsA.length;

		// Leave Page A -> dispose unsubscribes & clears timers; zero subscribers => DOM listeners detached
		controllerA.dispose();
		assert.equal(timersA.activeCount, 0);
		assert.equal(doc.totalListeners(), 0);

		// Mount Page B consumer on the same shared client
		const keywordB = "page-b";
		const eventsB: PagefindSearchSnapshot[] = [];
		const controllerB = createPagefindSearchController({
			client: sharedClient,
			getKeyword: () => keywordB,
			onStateChange: (s) => eventsB.push(s),
			setTimeoutFn: timersB.setTimeoutFn,
			clearTimeoutFn: timersB.clearTimeoutFn,
		});

		try {
			assert.equal(doc.listenerCount("pagefindready"), 1);
			assert.equal(doc.listenerCount("pagefindloaderror"), 1);

			// Page B retries and succeeds
			await controllerB.retry();
			await flushMicrotasks();

			assert.equal(sharedClient.getStatus(), "ready");
			assert.equal(controllerB.getState().loadStatus, "ready");
			assert.equal(controllerB.getState().results.length, 1);
			assert.equal(
				controllerB.getState().results[0].meta.title,
				"Page B page-b",
			);
			// Page A's disposed consumer must receive ZERO late notifications
			assert.equal(eventsA.length, eventsABeforeLeave);

			// Unmounting Page B leaves zero DOM listeners on document
			controllerB.dispose();
			assert.equal(doc.totalListeners(), 0);
		} finally {
			controllerB.dispose();
			sharedClient.dispose();
		}

		// Also verify external pagefindready convergence on Page B after Page A failure & unmount
		const doc2 = createFakeDocument();
		const win2: PagefindWindowLike = {};
		const client2 = createPagefindClient({
			isDev: false,
			win: win2,
			doc: doc2,
		});
		const pageAErrors: PagefindLoadStatus[] = [];
		const unsubA2 = client2.subscribe((s) => pageAErrors.push(s));
		assert.equal(await client2.ensureLoaded(), "error");
		unsubA2();
		assert.equal(doc2.totalListeners(), 0);

		const keywordC = "from-external-ready";
		const controllerC = createPagefindSearchController({
			client: client2,
			getKeyword: () => keywordC,
			onStateChange: () => {},
		});
		try {
			await controllerC.runSearchNow(keywordC);
			assert.equal(controllerC.getState().loadStatus, "error");
			// External inline script finishes loading window.pagefind and dispatches pagefindready
			win2.pagefind = {
				async search(q: string) {
					return {
						results: [
							{
								data: async () =>
									makeResult(`/ext/${q}`, `Ext ${q}`, `<mark>${q}</mark>`),
							},
						],
					};
				},
			};
			doc2.dispatch("pagefindready");
			await flushMicrotasks();
			assert.equal(controllerC.getState().loadStatus, "ready");
			assert.equal(controllerC.getState().results.length, 1);
			assert.equal(
				controllerC.getState().results[0].meta.title,
				"Ext from-external-ready",
			);
			assert.deepEqual(pageAErrors, ["error"]);
		} finally {
			controllerC.dispose();
			client2.dispose();
		}
	});

	it("discards stale out-of-order slow queries (a resolves after ab, or after input cleared) and recovers from runtime query errors on retry", async () => {
		const doc = createFakeDocument();
		const timers = createFakeTimers();
		const pendingSearches = new Map<
			string,
			ReturnType<typeof createDeferred<SearchResult[]>>
		>();
		let shouldThrowQueryError = false;

		const win: PagefindWindowLike = {
			pagefind: {
				async search(query: string) {
					if (shouldThrowQueryError) {
						throw new Error("Chunk fetch failed");
					}
					const deferred = createDeferred<SearchResult[]>();
					pendingSearches.set(query, deferred);
					const items = await deferred.promise;
					return {
						results: items.map((item) => ({
							data: async () => item,
						})),
					};
				},
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		let keyword = "";
		const controller = createPagefindSearchController({
			client,
			getKeyword: () => keyword,
			debounceMs: 300,
			onStateChange: () => {},
			setTimeoutFn: timers.setTimeoutFn,
			clearTimeoutFn: timers.clearTimeoutFn,
		});

		try {
			assert.equal(client.getStatus(), "ready");

			// 1. Start slow query "a"
			keyword = "a";
			controller.scheduleSearch(keyword);
			timers.flushAll();
			assert.ok(pendingSearches.has("a"));
			assert.equal(controller.getState().isSearching, true);

			// 2. Start newer query "ab" before "a" finishes
			keyword = "ab";
			controller.scheduleSearch(keyword);
			timers.flushAll();
			assert.ok(pendingSearches.has("ab"));

			// 3. Newer "ab" resolves FIRST
			pendingSearches
				.get("ab")
				?.resolve([makeResult("/ab/", "Match AB", "<mark>ab</mark>")]);
			await flushMicrotasks();
			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().results.length, 1);
			assert.equal(controller.getState().results[0].url, "/ab/");

			// 4. Stale slow "a" resolves LATER -> MUST be discarded, NEVER overwriting "ab"
			pendingSearches
				.get("a")
				?.resolve([makeResult("/a/", "Stale A", "<mark>a</mark>")]);
			await flushMicrotasks();
			assert.equal(controller.getState().results.length, 1);
			assert.equal(controller.getState().results[0].url, "/ab/");

			// 5. Start slow query "abc", then user clears input before it resolves
			keyword = "abc";
			controller.scheduleSearch(keyword);
			timers.flushAll();
			assert.ok(pendingSearches.has("abc"));

			keyword = "";
			controller.scheduleSearch("");
			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().results.length, 0);

			pendingSearches
				.get("abc")
				?.resolve([makeResult("/abc/", "Zombie ABC", "<mark>abc</mark>")]);
			await flushMicrotasks();
			assert.equal(controller.getState().results.length, 0);
			assert.equal(controller.getState().isSearching, false);

			// 6. Runtime search error sets searchError=true and retry() recovers
			shouldThrowQueryError = true;
			keyword = "retry-me";
			await controller.runSearchNow(keyword);
			await flushMicrotasks();
			assert.equal(controller.getState().searchError, true);
			assert.equal(controller.getState().results.length, 0);

			shouldThrowQueryError = false;
			const retryPromise = controller.retry();
			await flushMicrotasks();
			pendingSearches
				.get("retry-me")
				?.resolve([
					makeResult("/retry/", "Recovered Query", "<mark>retry</mark>"),
				]);
			await retryPromise;
			await flushMicrotasks();
			assert.equal(controller.getState().searchError, false);
			assert.equal(controller.getState().results.length, 1);
			assert.equal(controller.getState().results[0].url, "/retry/");
		} finally {
			controller.dispose();
			client.dispose();
		}
	});

	it("shares a single in-flight promise across concurrent ensureLoaded() calls, handles DEV mode & shared singleton cleanly", async () => {
		const doc = createFakeDocument();
		let loaderInvocations = 0;
		const gate = createDeferred<void>();

		const win: PagefindWindowLike = {
			__loadPagefind() {
				loaderInvocations += 1;
				return gate.promise.then(() => {
					win.pagefind = {
						async search() {
							return { results: [] };
						},
					};
					doc.dispatch("pagefindready");
				});
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		const p1 = client.ensureLoaded();
		const p2 = client.ensureLoaded();
		const p3 = client.ensureLoaded();

		assert.strictEqual(p1, p2);
		assert.strictEqual(p2, p3);
		assert.equal(loaderInvocations, 1);
		assert.equal(client.getStatus(), "loading");

		gate.resolve();
		const results = await Promise.all([p1, p2, p3]);
		assert.deepEqual(results, ["ready", "ready", "ready"]);
		assert.equal(isPagefindInstanceReady(win), true);

		// Already-ready subsequent call does not re-invoke loader
		assert.equal(await client.ensureLoaded(), "ready");
		assert.equal(loaderInvocations, 1);
		client.dispose();

		// Reusing an already-in-flight window.__pagefindLoadPromise started by inline script
		const inlineGate = createDeferred<void>();
		const inlineDoc = createFakeDocument();
		const inlineWin: PagefindWindowLike = {
			__pagefindLoadPromise: inlineGate.promise.then(() => {
				inlineWin.pagefind = {
					async search() {
						return { results: [] };
					},
				};
				inlineDoc.dispatch("pagefindready");
			}),
		};
		const inlineClient = createPagefindClient({
			isDev: false,
			win: inlineWin,
			doc: inlineDoc,
		});
		const inlineP1 = inlineClient.ensureLoaded();
		const inlineP2 = inlineClient.ensureLoaded();
		assert.strictEqual(inlineP1, inlineP2);
		assert.equal(inlineClient.getStatus(), "loading");
		inlineGate.resolve();
		assert.equal(await inlineP1, "ready");
		inlineClient.dispose();

		// DEV mode is immediately ready without DOM listeners or loader calls
		let devLoaderCalls = 0;
		const devDoc = createFakeDocument();
		const devClient = createPagefindClient({
			isDev: true,
			win: {
				__loadPagefind() {
					devLoaderCalls += 1;
				},
			},
			doc: devDoc,
		});
		const unsubDev = devClient.subscribe(() => {});
		assert.equal(devClient.getStatus(), "ready");
		assert.equal(devClient.isReady(), true);
		assert.equal(await devClient.ensureLoaded(), "ready");
		assert.equal(devLoaderCalls, 0);
		assert.equal(devDoc.totalListeners(), 0);
		unsubDev();
		devClient.dispose();

		// Shared client singleton via globalThis[Symbol.for("lengxi.pagefindClient.v1")]
		const sharedSymbol = Symbol.for("lengxi.pagefindClient.v1");
		const holder = globalThis as Record<symbol, unknown>;
		const prevWin = (globalThis as Record<string, unknown>).window;
		const hadWin = "window" in globalThis;
		const prevShared = holder[sharedSymbol];
		try {
			delete holder[sharedSymbol];
			(globalThis as Record<string, unknown>).window = {};
			const s1 = getSharedPagefindClient();
			const s2 = getSharedPagefindClient();
			assert.strictEqual(s1, s2);
			assert.strictEqual(holder[sharedSymbol], s1);
			s1.dispose();
		} finally {
			if (prevShared === undefined) {
				delete holder[sharedSymbol];
			} else {
				holder[sharedSymbol] = prevShared;
			}
			if (hadWin) {
				(globalThis as Record<string, unknown>).window = prevWin;
			} else {
				delete (globalThis as Record<string, unknown>).window;
			}
		}
	});

	it("compiles Search.svelte and AdvancedSearch.svelte with 0 errors and 0 warnings, and preserves modifier-key click, Swup deferred close, and F12 retry wiring", () => {
		const searchPath = path.join(
			ROOT_DIR,
			"src/components/controls/Search.svelte",
		);
		const advancedPath = path.join(
			ROOT_DIR,
			"src/components/pages/AdvancedSearch.svelte",
		);
		const searchSrc = fs.readFileSync(searchPath, "utf8");
		const advancedSrc = fs.readFileSync(advancedPath, "utf8");

		// 1. Compile both Svelte components for client & server with 0 errors and 0 warnings
		for (const [label, src] of [
			["src/components/controls/Search.svelte", searchSrc],
			["src/components/pages/AdvancedSearch.svelte", advancedSrc],
		] as const) {
			for (const generate of ["client", "server"] as const) {
				const compiled = compile(src, { filename: label, generate });
				assert.equal(
					compiled.warnings.length,
					0,
					`${label} [${generate}] emitted unexpected Svelte warnings: ${compiled.warnings.map((w) => w.code).join(", ")}`,
				);
			}
		}

		// 2. Search.svelte regression & F12 wiring guards
		assert.ok(
			searchSrc.includes("getSharedPagefindClient") &&
				searchSrc.includes("createPagefindSearchController"),
			"Search.svelte must consume the shared pagefind-client state machine.",
		);
		assert.equal(
			/pagefindloaderror[\s\S]*initializePagefind/.test(searchSrc),
			false,
			"Search.svelte must NEVER treat pagefindloaderror as initialized/ready.",
		);
		assert.match(
			searchSrc,
			/event\.metaKey\s*\|\|\s*event\.ctrlKey\s*\|\|\s*event\.shiftKey\s*\|\|\s*event\.altKey\s*\|\|\s*event\.button\s*!==\s*0/,
			"Search.svelte must preserve modifier keys and middle-click open-in-new-tab.",
		);
		assert.match(
			searchSrc,
			/setTimeout\([\s\S]*?closeSearchPanel\(\)[\s\S]*?,\s*0\)/,
			"Search.svelte must keep 0ms deferred panel close for Swup 4 click delegation.",
		);
		assert.ok(
			searchSrc.includes("FLOATING_PANEL_CLOSE_EVENT") &&
				searchSrc.includes("swup:content:replace") &&
				searchSrc.includes("resolveSearchPanelVisibility(") &&
				searchSrc.includes("getSearchUrl(activeKeyword)") &&
				searchSrc.includes('type="button"') &&
				searchSrc.includes("handleRetry") &&
				searchSrc.includes('role="alert"'),
			"Search.svelte must preserve floating-panel/Swup cleanup, use resolveSearchPanelVisibility and activeKeyword, and render an accessible Retry button on failure.",
		);

		// 3. AdvancedSearch.svelte F12 wiring & cleanup guards
		assert.ok(
			advancedSrc.includes("getSharedPagefindClient") &&
				advancedSrc.includes("createPagefindSearchController"),
			"AdvancedSearch.svelte must consume the shared pagefind-client state machine.",
		);
		assert.ok(
			advancedSrc.includes("controller.dispose()") &&
				advancedSrc.includes("event.currentTarget") &&
				advancedSrc.includes('data-clarity-mask="true"') &&
				advancedSrc.includes('type="button"') &&
				advancedSrc.includes("handleRetry") &&
				advancedSrc.includes('role="alert"'),
			"AdvancedSearch.svelte must dispose controller on unmount, sync keyword from event.currentTarget, preserve data-clarity-mask, and render an accessible Retry button on failure.",
		);
	});

	it("P1-3: pure read-only isReady()/getStatus() never swallow ready notifications for sibling shared-client consumers", async () => {
		const doc = createFakeDocument();
		const loadGate = createDeferred<void>();
		const win: PagefindWindowLike = {
			__loadPagefind() {
				return loadGate.promise;
			},
		};
		const sharedClient = createPagefindClient({ isDev: false, win, doc });

		const statusesA: PagefindLoadStatus[] = [];
		const statusesB: PagefindLoadStatus[] = [];
		const unsubA = sharedClient.subscribe((s) => statusesA.push(s));

		const keywordB = "astro";
		const controllerB = createPagefindSearchController({
			client: sharedClient,
			getKeyword: () => keywordB,
			onStateChange: (snap) => statusesB.push(snap.loadStatus),
		});

		try {
			// Consumer B starts waiting on ?q=astro while Pagefind is loading
			await controllerB.runSearchNow(keywordB);
			assert.equal(controllerB.getState().loadStatus, "loading");
			assert.equal(controllerB.getState().hasPendingQuery, true);

			// Inline script mounts window.pagefind BEFORE dispatching pagefindready
			win.pagefind = {
				async search(query: string) {
					return {
						results: [
							{
								data: async () =>
									makeResult(
										`/posts/${query}/`,
										`Found ${query}`,
										`<mark>${query}</mark>`,
									),
							},
						],
					};
				},
			};

			// Sibling consumer A queries pure getters BEFORE pagefindready event fires
			assert.equal(sharedClient.isReady(), true);
			assert.equal(sharedClient.getStatus(), "ready");

			// Now pagefindready arrives -> MUST still broadcast "ready" to consumer B!
			doc.dispatch("pagefindready");
			loadGate.resolve();
			await flushMicrotasks();

			assert.ok(statusesA.includes("ready"));
			assert.ok(statusesB.includes("ready"));
			assert.equal(controllerB.getState().loadStatus, "ready");
			assert.equal(controllerB.getState().hasPendingQuery, false);
			assert.equal(controllerB.getState().results.length, 1);
			assert.equal(controllerB.getState().results[0].meta.title, "Found astro");
		} finally {
			unsubA();
			controllerB.dispose();
			sharedClient.dispose();
		}

		// Also verify ensureLoaded() broadcasts "ready" when window.pagefind appeared without dispatching event
		const doc2 = createFakeDocument();
		const win2: PagefindWindowLike = {};
		const client2 = createPagefindClient({
			isDev: false,
			win: win2,
			doc: doc2,
		});
		const seen2: PagefindLoadStatus[] = [];
		const unsub2 = client2.subscribe((s) => seen2.push(s));
		try {
			assert.equal(await client2.ensureLoaded(), "error");
			win2.pagefind = {
				async search() {
					return { results: [] };
				},
			};
			// Pure getters read "ready" without mutating internal status
			assert.equal(client2.isReady(), true);
			assert.equal(client2.getStatus(), "ready");
			assert.deepEqual(seen2, ["error"]);
			// Calling ensureLoaded() transitions internal status and broadcasts "ready"
			assert.equal(await client2.ensureLoaded(), "ready");
			assert.deepEqual(seen2, ["error", "ready"]);
		} finally {
			unsub2();
			client2.dispose();
		}
	});

	it("P1-1: clicking Retry on desktop with empty keyword keeps search panel open while loading, closes only after succeeding empty, and stays open on repeated error", () => {
		// 1. Desktop empty input fails while focused -> panel opens with error
		assert.equal(
			resolveSearchPanelVisibility({
				isDesktop: true,
				hasKeyword: false,
				loadStatus: "error",
				isSearching: false,
				searchError: false,
				isRetrying: false,
				hasPendingQuery: false,
				panelOpen: false,
				inputFocused: true,
				userInitiated: false,
			}),
			"open",
		);

		// 2. User clicks Retry inside open panel (input blurs, loadStatus="loading", isRetrying=true, hasKeyword=false)
		// Panel MUST stay open showing loading indicator — NEVER self-close!
		assert.equal(
			resolveSearchPanelVisibility({
				isDesktop: true,
				hasKeyword: false,
				loadStatus: "loading",
				isSearching: false,
				searchError: false,
				isRetrying: true,
				hasPendingQuery: false,
				panelOpen: true,
				inputFocused: false,
				userInitiated: false,
			}),
			"open",
		);

		// 3. Retry fails again (isRetrying=false, loadStatus="error", panelOpen=true) -> stays open showing error
		assert.equal(
			resolveSearchPanelVisibility({
				isDesktop: true,
				hasKeyword: false,
				loadStatus: "error",
				isSearching: false,
				searchError: false,
				isRetrying: false,
				hasPendingQuery: false,
				panelOpen: true,
				inputFocused: false,
				userInitiated: false,
			}),
			"open",
		);

		// 4. Retry succeeds with empty desktop input (isRetrying=false, loadStatus="ready", hasKeyword=false) -> closes cleanly
		assert.equal(
			resolveSearchPanelVisibility({
				isDesktop: true,
				hasKeyword: false,
				loadStatus: "ready",
				isSearching: false,
				searchError: false,
				isRetrying: false,
				hasPendingQuery: false,
				panelOpen: true,
				inputFocused: false,
				userInitiated: false,
			}),
			"close",
		);

		// 5. On mobile with empty input, retry succeeding keeps panel open so mobile input remains usable
		assert.equal(
			resolveSearchPanelVisibility({
				isDesktop: false,
				hasKeyword: false,
				loadStatus: "ready",
				isSearching: false,
				searchError: false,
				isRetrying: false,
				hasPendingQuery: false,
				panelOpen: true,
				inputFocused: false,
				userInitiated: false,
			}),
			"keep",
		);
	});

	it("P1-2: after user closes panel via Esc/outside click with leftover draft keyword, late background pagefindready/pagefindloaderror NEVER reopens panel or flashes no-results", async () => {
		const doc = createFakeDocument();
		const load1 = createDeferred<void>();
		const win: PagefindWindowLike = {
			__loadPagefind() {
				return load1.promise;
			},
		};
		const client = createPagefindClient({ isDev: false, win, doc });
		let searchExecutions = 0;
		const draftKeyword = "leftover-draft";
		let latestSnap = null as PagefindSearchSnapshot | null;

		const controller = createPagefindSearchController({
			client,
			getKeyword: () => draftKeyword,
			onStateChange: (s) => {
				latestSnap = s;
			},
		});

		try {
			// User types keyword while Pagefind is loading
			controller.scheduleSearch(draftKeyword);
			assert.equal(controller.getState().loadStatus, "loading");
			assert.equal(controller.getState().hasPendingQuery, true);

			// User presses Escape / clicks outside -> FLOATING_PANEL_CLOSE_EVENT triggers cancelPending()
			// Leftover draft keyword remains in the input (hasKeyword=true), panel is closed, input is unfocused (or focus-returned)
			controller.cancelPending();
			assert.equal(controller.getState().hasPendingQuery, false);
			assert.equal(controller.getState().isSearching, false);

			assert.equal(
				isSearchPanelInteractionActive({
					panelOpen: false,
					inputFocused: false,
					isRetrying: false,
					isSearching: controller.getState().isSearching,
					hasPendingQuery: controller.getState().hasPendingQuery,
					userInitiated: false,
				}),
				false,
			);

			// Background pagefindloaderror arrives late -> MUST keep closed
			doc.dispatch("pagefindloaderror");
			await flushMicrotasks();
			assert.equal(latestSnap?.loadStatus, "error");
			assert.equal(
				resolveSearchPanelVisibility({
					isDesktop: true,
					hasKeyword: true,
					loadStatus: controller.getState().loadStatus,
					isSearching: controller.getState().isSearching,
					searchError: controller.getState().searchError,
					isRetrying: false,
					hasPendingQuery: controller.getState().hasPendingQuery,
					panelOpen: false,
					inputFocused: false,
					userInitiated: false,
				}),
				"keep",
			);

			// Later background pagefindready arrives -> MUST NOT execute stale query AND MUST keep panel closed (no "No results" flash!)
			win.pagefind = {
				async search() {
					searchExecutions += 1;
					return { results: [] };
				},
			};
			doc.dispatch("pagefindready");
			load1.resolve();
			await flushMicrotasks();

			assert.equal(searchExecutions, 0);
			assert.equal(controller.getState().loadStatus, "ready");
			assert.equal(
				resolveSearchPanelVisibility({
					isDesktop: true,
					hasKeyword: true,
					loadStatus: controller.getState().loadStatus,
					isSearching: controller.getState().isSearching,
					searchError: controller.getState().searchError,
					isRetrying: false,
					hasPendingQuery: controller.getState().hasPendingQuery,
					panelOpen: false,
					inputFocused: false,
					userInitiated: false,
				}),
				"keep",
			);
			// Same on mobile when panel is closed
			assert.equal(
				resolveSearchPanelVisibility({
					isDesktop: false,
					hasKeyword: true,
					loadStatus: "ready",
					isSearching: false,
					searchError: false,
					isRetrying: false,
					hasPendingQuery: false,
					panelOpen: false,
					inputFocused: false,
					userInitiated: false,
				}),
				"keep",
			);
		} finally {
			controller.dispose();
			client.dispose();
		}
	});

	it("returns isolated non-cached instances from getSharedPagefindClient() in SSR (typeof window === 'undefined') without polluting globalThis", () => {
		const sharedSymbol = Symbol.for("lengxi.pagefindClient.v1");
		const holder = globalThis as Record<symbol, unknown>;
		const hadWin = "window" in globalThis;
		const prevWin = (globalThis as Record<string, unknown>).window;
		const prevShared = holder[sharedSymbol];

		try {
			delete holder[sharedSymbol];
			delete (globalThis as Record<string, unknown>).window;
			assert.equal(typeof window, "undefined");

			const ssr1 = getSharedPagefindClient();
			const ssr2 = getSharedPagefindClient();
			assert.notStrictEqual(ssr1, ssr2);
			assert.equal(holder[sharedSymbol], undefined);
			ssr1.dispose();
			ssr2.dispose();
		} finally {
			if (prevShared === undefined) {
				delete holder[sharedSymbol];
			} else {
				holder[sharedSymbol] = prevShared;
			}
			if (hadWin) {
				(globalThis as Record<string, unknown>).window = prevWin;
			} else {
				delete (globalThis as Record<string, unknown>).window;
			}
		}
	});

	it("R3 P1-1: controller-owned snapshot.isRetrying stays true across every pre-settlement retry snapshot so desktop empty-input panel NEVER flickers closed", async () => {
		const doc = createFakeDocument();
		let attempt = 0;
		const retry2Gate = createDeferred<void>();
		const retry3Gate = createDeferred<void>();

		const win: PagefindWindowLike = {
			__loadPagefind() {
				attempt += 1;
				if (attempt === 1) {
					return Promise.resolve().then(() => {
						doc.dispatch("pagefindloaderror");
					});
				}
				if (attempt === 2) {
					// Second attempt fails again
					return retry2Gate.promise.then(() => {
						doc.dispatch("pagefindloaderror");
					});
				}
				// Third attempt succeeds
				return retry3Gate.promise.then(() => {
					win.pagefind = {
						async search() {
							return { results: [] };
						},
					};
					doc.dispatch("pagefindready");
				});
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		let panelOpen = false;
		let inputFocused = true;
		const trace: Array<{
			loadStatus: PagefindLoadStatus;
			isRetrying: boolean;
			decision: "open" | "close" | "keep";
		}> = [];

		const controller = createPagefindSearchController({
			client,
			getKeyword: () => "",
			onStateChange: (snapshot) => {
				const decision = resolveSearchPanelVisibility({
					isDesktop: true,
					hasKeyword: false,
					loadStatus: snapshot.loadStatus,
					isSearching: snapshot.isSearching,
					searchError: snapshot.searchError,
					isRetrying: snapshot.isRetrying,
					hasPendingQuery: snapshot.hasPendingQuery,
					panelOpen,
					inputFocused,
					userInitiated: false,
				});
				if (decision === "open") panelOpen = true;
				if (decision === "close") panelOpen = false;
				trace.push({
					loadStatus: snapshot.loadStatus,
					isRetrying: snapshot.isRetrying,
					decision,
				});
			},
		});

		try {
			// Initial failure while desktop input is focused opens error panel
			assert.equal(await controller.requestLoad(), "error");
			assert.equal(panelOpen, true);
			// Clicking Retry button inside panel blurs desktop input before retry() runs
			inputFocused = false;
			trace.length = 0;

			// Click Retry #1 (attempt 2, fails again)
			const retryFailPromise = controller.retry();
			// Before async completion: every emitted snapshot MUST have isRetrying === true and decision === "open" (zero "close" flicker!)
			assert.ok(trace.length >= 2);
			assert.equal(
				trace.every((step) => step.isRetrying && step.decision === "open"),
				true,
				`Expected all in-flight retry snapshots to keep isRetrying=true & decision=open, got: ${JSON.stringify(trace)}`,
			);
			assert.equal(panelOpen, true);

			retry2Gate.resolve();
			assert.equal(await retryFailPromise, "error");
			await flushMicrotasks();
			assert.equal(controller.getState().isRetrying, false);
			assert.equal(controller.getState().loadStatus, "error");
			assert.equal(panelOpen, true);

			// Click Retry #2 (attempt 3, succeeds with empty desktop input)
			trace.length = 0;
			const retryOkPromise = controller.retry();
			assert.ok(trace.length >= 2);
			assert.equal(
				trace.every((step) => step.isRetrying && step.decision === "open"),
				true,
				`Expected all in-flight retry snapshots to keep isRetrying=true & decision=open, got: ${JSON.stringify(trace)}`,
			);
			assert.equal(panelOpen, true);

			retry3Gate.resolve();
			assert.equal(await retryOkPromise, "ready");
			await flushMicrotasks();
			assert.equal(controller.getState().isRetrying, false);
			assert.equal(controller.getState().loadStatus, "ready");
			assert.equal(panelOpen, false);
			assert.equal(trace[trace.length - 1]?.decision, "close");
		} finally {
			controller.dispose();
			client.dispose();
		}
	});

	it("R3 P1-2: single Escape with desktopInteractionActive cleared before cancelPending NEVER bounces panel open even when focus stays on desktop input without focus-return attribute", async () => {
		const doc = createFakeDocument();
		const timers = createFakeTimers();
		const loadGate = createDeferred<void>();
		let searchCalls = 0;

		const win: PagefindWindowLike = {
			__loadPagefind() {
				return loadGate.promise;
			},
		};
		const client = createPagefindClient({ isDev: false, win, doc });

		const draftKeyword = "astro";
		let panelOpen = true;
		let desktopInteractionActive = true;
		const postCloseDecisions: Array<"open" | "close" | "keep"> = [];
		let recordingAfterEsc = false;

		const controller = createPagefindSearchController({
			client,
			getKeyword: () => draftKeyword,
			debounceMs: 300,
			setTimeoutFn: timers.setTimeoutFn,
			clearTimeoutFn: timers.clearTimeoutFn,
			onStateChange: (snapshot) => {
				const decision = resolveSearchPanelVisibility({
					isDesktop: true,
					hasKeyword: Boolean(draftKeyword.trim()),
					loadStatus: snapshot.loadStatus,
					isSearching: snapshot.isSearching,
					searchError: snapshot.searchError,
					isRetrying: snapshot.isRetrying,
					hasPendingQuery: snapshot.hasPendingQuery,
					panelOpen,
					// Mirrors Search.svelte: explicit desktopInteractionActive instead of bare document.activeElement
					inputFocused: desktopInteractionActive,
					userInitiated: false,
				});
				if (recordingAfterEsc) {
					postCloseDecisions.push(decision);
				}
				if (decision === "open") panelOpen = true;
				if (decision === "close") panelOpen = false;
			},
		});

		try {
			// User typed "astro" while Pagefind is loading
			controller.scheduleSearch(draftKeyword);
			assert.equal(controller.getState().loadStatus, "loading");
			assert.equal(controller.getState().hasPendingQuery, true);

			// User presses Escape once:
			// floating-panel-utils closes panel, leaves focus on #search-input-desktop (with data-floating-panel-focus-return already gone),
			// and dispatches FLOATING_PANEL_CLOSE_EVENT -> cancelPendingSearch clears desktopInteractionActive BEFORE controller.cancelPending().
			panelOpen = false;
			recordingAfterEsc = true;
			desktopInteractionActive = false;
			controller.cancelPending();

			assert.equal(panelOpen, false);
			assert.equal(controller.getState().hasPendingQuery, false);
			assert.equal(controller.getState().isRetrying, false);

			// Late pagefindloaderror arrives while focus is still on desktop input
			doc.dispatch("pagefindloaderror");
			await flushMicrotasks();
			assert.equal(panelOpen, false);

			// Late pagefindready arrives while focus is still on desktop input
			win.pagefind = {
				async search() {
					searchCalls += 1;
					return { results: [] };
				},
			};
			doc.dispatch("pagefindready");
			loadGate.resolve();
			await flushMicrotasks();

			assert.equal(panelOpen, false);
			assert.equal(searchCalls, 0);
			assert.ok(postCloseDecisions.length >= 2);
			assert.equal(
				postCloseDecisions.every((d) => d === "keep"),
				true,
				`Expected every post-Escape snapshot to return "keep", got: ${JSON.stringify(postCloseDecisions)}`,
			);
		} finally {
			controller.dispose();
			client.dispose();
		}

		// Also verify wiring of explicit interaction flags, snapshot.isRetrying, P2-1 offsetParent check, and P2-2 strict activeKeyword in Search.svelte & AdvancedSearch.svelte
		const searchSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/controls/Search.svelte"),
			"utf8",
		);
		const advancedSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/pages/AdvancedSearch.svelte"),
			"utf8",
		);
		assert.ok(
			searchSrc.includes("desktopInteractionActive") &&
				searchSrc.includes("mobileInteractionActive") &&
				searchSrc.includes("desktopInputEl.offsetParent !== null") &&
				searchSrc.includes("isRetrying = snapshot.isRetrying") &&
				searchSrc.includes(
					'activeInputMode === "desktop" ? keywordDesktop : keywordMobile',
				),
			"Search.svelte must wire explicit interaction flags, <1024px layout check, snapshot.isRetrying, and strict per-mode activeKeyword.",
		);
		assert.equal(
			searchSrc.includes("isSearchInputFocused"),
			false,
			"Search.svelte must not rely on bare document.activeElement focus check for panel reopening.",
		);
		assert.ok(
			advancedSrc.includes("isRetrying = snapshot.isRetrying"),
			"AdvancedSearch.svelte must consume controller-owned snapshot.isRetrying.",
		);
	});

	it("R3 P2-3: when window.pagefind mounts without dispatching pagefindready, consumer A runSearchNow()/retry() syncs shared client status and wakes waiting sibling consumer B", async () => {
		// Case 1: consumer A calls runSearchNow()
		{
			const doc = createFakeDocument();
			const win: PagefindWindowLike = {};
			const sharedClient = createPagefindClient({ isDev: false, win, doc });
			const queried: string[] = [];

			const keywordB = "sibling-b";
			const controllerB = createPagefindSearchController({
				client: sharedClient,
				getKeyword: () => keywordB,
				onStateChange: () => {},
			});
			const keywordA = "consumer-a";
			const controllerA = createPagefindSearchController({
				client: sharedClient,
				getKeyword: () => keywordA,
				onStateChange: () => {},
			});

			try {
				await controllerB.runSearchNow(keywordB);
				assert.equal(controllerB.getState().loadStatus, "error");
				assert.equal(controllerB.getState().hasPendingQuery, true);

				// External script attaches window.pagefind WITHOUT firing pagefindready
				win.pagefind = {
					async search(q: string) {
						queried.push(q);
						return {
							results: [
								{
									data: async () =>
										makeResult(`/${q}/`, `Hit ${q}`, `<mark>${q}</mark>`),
								},
							],
						};
					},
				};

				await controllerA.runSearchNow(keywordA);
				await flushMicrotasks();

				assert.equal(controllerA.getState().loadStatus, "ready");
				assert.equal(controllerA.getState().results.length, 1);
				assert.equal(controllerB.getState().loadStatus, "ready");
				assert.equal(controllerB.getState().results.length, 1);
				assert.equal(
					controllerB.getState().results[0].meta.title,
					"Hit sibling-b",
				);
				assert.deepEqual(
					queried.slice().sort(),
					["consumer-a", "sibling-b"],
					"Each consumer must run its query exactly once (zero duplicate recursion).",
				);
			} finally {
				controllerA.dispose();
				controllerB.dispose();
				sharedClient.dispose();
			}
		}

		// Case 2: consumer A calls retry()
		{
			const doc = createFakeDocument();
			const win: PagefindWindowLike = {};
			const sharedClient = createPagefindClient({ isDev: false, win, doc });

			const keywordB = "retry-wake-b";
			const controllerB = createPagefindSearchController({
				client: sharedClient,
				getKeyword: () => keywordB,
				onStateChange: () => {},
			});
			const controllerA = createPagefindSearchController({
				client: sharedClient,
				getKeyword: () => "",
				onStateChange: () => {},
			});

			try {
				await controllerB.runSearchNow(keywordB);
				assert.equal(controllerB.getState().loadStatus, "error");

				win.pagefind = {
					async search(q: string) {
						return {
							results: [
								{
									data: async () =>
										makeResult(`/${q}/`, `Woke ${q}`, `<mark>${q}</mark>`),
								},
							],
						};
					},
				};

				assert.equal(await controllerA.retry(), "ready");
				await flushMicrotasks();
				assert.equal(controllerA.getState().isRetrying, false);
				assert.equal(controllerB.getState().loadStatus, "ready");
				assert.equal(controllerB.getState().results.length, 1);
				assert.equal(
					controllerB.getState().results[0].meta.title,
					"Woke retry-wake-b",
				);
			} finally {
				controllerA.dispose();
				controllerB.dispose();
				sharedClient.dispose();
			}
		}
	});

	it("K08 + D-7: binds resultKeyword to results, avoids stale A results & no-results flash on A->B->close(<300ms)->reopen, protects desktop 300ms debounce, and avoids duplicate queries/bumps", async () => {
		// 1. Core K08 counterexample: A returns results -> edit to B -> close within 300ms -> reopen & focus/open event
		{
			const doc = createFakeDocument();
			const timers = createFakeTimers();
			const queried: string[] = [];
			const pendingB = createDeferred<SearchResult[]>();

			const win: PagefindWindowLike = {
				pagefind: {
					async search(query: string) {
						queried.push(query);
						if (query === "A") {
							return {
								results: [
									{
										data: async () =>
											makeResult(
												"/posts/a/",
												"Post A",
												"Matched <mark>A</mark>",
											),
									},
								],
							};
						}
						const items = await pendingB.promise;
						return {
							results: items.map((item) => ({ data: async () => item })),
						};
					},
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "mobile";
			let keywordDesktop = "";
			let keywordMobile = "";
			const getActiveKeyword = () =>
				activeMode === "desktop" ? keywordDesktop : keywordMobile;

			let latestSnap = null as PagefindSearchSnapshot | null;
			const controller = createPagefindSearchController({
				client,
				getKeyword: getActiveKeyword,
				debounceMs: 300,
				onStateChange: (s) => {
					latestSnap = s;
				},
				setTimeoutFn: timers.setTimeoutFn,
				clearTimeoutFn: timers.clearTimeoutFn,
			});

			try {
				// Step 1: Mobile searches "A" and gets results bound to resultKeyword="A"
				keywordMobile = "A";
				controller.scheduleSearch(keywordMobile);
				timers.flushAll();
				await flushMicrotasks();

				assert.deepEqual(queried, ["A"]);
				assert.equal(controller.getState().resultKeyword, "A");
				assert.equal(controller.getState().results.length, 1);
				assert.equal(controller.getState().results[0].url, "/posts/a/");

				// Step 2: Edit mobile input to "B", close panel within 300ms BEFORE debounce fires
				keywordMobile = "B";
				controller.scheduleSearch(keywordMobile);
				assert.equal(timers.activeCount, 1);
				// Even while debouncing "B", Search.svelte's visibleResults guard hides A's results & suppresses no-results
				const midSnap = controller.getState();
				const visibleMid =
					midSnap.resultKeyword === getActiveKeyword().trim()
						? midSnap.results
						: [];
				assert.equal(visibleMid.length, 0);
				assert.equal(
					Boolean(getActiveKeyword().trim()) &&
						midSnap.resultKeyword === getActiveKeyword().trim(),
					false,
					"must NOT flash no-results before B has completed",
				);

				// Panel closes before 300ms -> cancelPending cancels timer, keeps resultKeyword="A"
				controller.cancelPending();
				assert.equal(timers.activeCount, 0);
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().resultKeyword, "A");
				assert.deepEqual(queried, ["A"]);

				// Step 3: Reopen panel (togglePanel + FLOATING_PANEL_OPEN_EVENT + handleMobileFocus all call syncCurrentKeyword)
				// Before sync settles, A's results must NEVER be displayed for B and no-results must NOT flash
				const beforeSync = controller.getState();
				assert.deepEqual(
					beforeSync.resultKeyword === keywordMobile.trim()
						? beforeSync.results
						: [],
					[],
					"K08: reopening panel with keyword B must NEVER pair stale A results with B",
				);
				assert.equal(
					beforeSync.resultKeyword === keywordMobile.trim(),
					false,
					"K08: reopening panel with keyword B must NEVER flash no-results before B finishes",
				);

				const sync1 = controller.syncCurrentKeyword();
				// Second & third calls while B is inflight (e.g. FLOATING_PANEL_OPEN_EVENT + focus) MUST be no-ops!
				const sync2 = controller.syncCurrentKeyword();
				const sync3 = controller.syncCurrentKeyword();
				assert.deepEqual(
					queried,
					["A", "B"],
					"reopen must trigger exactly 1 catch-up search for B and deduplicate inflight calls",
				);
				assert.equal(controller.getState().isSearching, true);

				// Resolve B with empty results -> now resultKeyword==="B" so no-results legitimately renders
				pendingB.resolve([]);
				await Promise.all([sync1, sync2, sync3]);
				await flushMicrotasks();

				assert.equal(latestSnap?.resultKeyword, "B");
				assert.equal(latestSnap?.results.length, 0);
				assert.equal(latestSnap?.isSearching, false);
				assert.equal(
					Boolean(keywordMobile.trim()) &&
						controller.getState().resultKeyword === keywordMobile.trim(),
					true,
				);

				// Step 4: Closing and reopening while keyword is STILL matched "B" must NOT issue duplicate query
				controller.cancelPending();
				await controller.syncCurrentKeyword();
				assert.deepEqual(
					queried,
					["A", "B"],
					"reopening with already-matched keyword B must be a no-op",
				);

				// Step 5: Switching viewport to desktop with a different keyword ("D") hides B results and catches up cleanly
				activeMode = "desktop";
				keywordDesktop = "D";
				assert.equal(
					controller.getState().resultKeyword === getActiveKeyword().trim(),
					false,
				);
				const deskSync = controller.syncCurrentKeyword();
				await deskSync;
				await flushMicrotasks();
				assert.deepEqual(queried, ["A", "B", "D"]);
				assert.equal(controller.getState().resultKeyword, "D");

				// reset() clears resultKeyword back to ""
				controller.reset();
				assert.equal(controller.getState().resultKeyword, "");
				assert.equal(controller.getState().results.length, 0);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}

		// 2. Desktop first-char input opens panel (FLOATING_PANEL_OPEN_EVENT -> syncCurrentKeyword) MUST NOT pierce 300ms debounce!
		{
			const doc = createFakeDocument();
			const timers = createFakeTimers();
			const queried: string[] = [];

			const win: PagefindWindowLike = {
				pagefind: {
					async search(query: string) {
						queried.push(query);
						return {
							results: [
								{
									data: async () =>
										makeResult(
											`/posts/${query}/`,
											query,
											`<mark>${query}</mark>`,
										),
								},
							],
						};
					},
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let keyword = "";
			const controller = createPagefindSearchController({
				client,
				getKeyword: () => keyword,
				debounceMs: 300,
				onStateChange: () => {},
				setTimeoutFn: timers.setTimeoutFn,
				clearTimeoutFn: timers.clearTimeoutFn,
			});

			try {
				keyword = "a";
				controller.scheduleSearch(keyword);
				assert.equal(timers.activeCount, 1);
				assert.deepEqual(queried, []);

				// Panel opens on first char -> FLOATING_PANEL_OPEN_EVENT invokes syncCurrentKeyword()
				await controller.syncCurrentKeyword();
				assert.equal(
					queried.length,
					0,
					"syncCurrentKeyword() must NEVER bypass pending 300ms debounce for the same keyword",
				);
				assert.equal(timers.activeCount, 1);

				// First query closed BEFORE results arrive -> reopen must trigger catch-up query without flashing no-results
				controller.cancelPending();
				assert.equal(controller.getState().resultKeyword, "");
				await controller.syncCurrentKeyword();
				await flushMicrotasks();
				assert.deepEqual(queried, ["a"]);
				assert.equal(controller.getState().resultKeyword, "a");
				assert.equal(controller.getState().results.length, 1);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}

		// 3. D-7: when !client.isReady() && hasPendingQueryAfterLoad is already active, syncCurrentKeyword()
		// ensures loading without redundant state churn or extra load/search invocations
		{
			const doc = createFakeDocument();
			const loadGate = createDeferred<void>();
			let loadCalls = 0;
			const queried: string[] = [];

			const win: PagefindWindowLike = {
				__loadPagefind() {
					loadCalls += 1;
					return loadGate.promise.then(() => {
						win.pagefind = {
							async search(q: string) {
								queried.push(q);
								return {
									results: [
										{
											data: async () =>
												makeResult(`/${q}/`, q, `<mark>${q}</mark>`),
										},
									],
								};
							},
						};
						doc.dispatch("pagefindready");
					});
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let emissions = 0;
			const keyword = "pending-d7";
			const controller = createPagefindSearchController({
				client,
				getKeyword: () => keyword,
				onStateChange: () => {
					emissions += 1;
				},
			});

			try {
				controller.scheduleSearch(keyword);
				assert.equal(loadCalls, 1);
				assert.equal(controller.getState().loadStatus, "loading");
				assert.equal(controller.getState().hasPendingQuery, true);

				const emissionsBeforeSync = emissions;
				await controller.syncCurrentKeyword();
				assert.equal(loadCalls, 1);
				assert.equal(
					emissions,
					emissionsBeforeSync,
					"D-7: syncCurrentKeyword while already loading with pending query must not emit redundant transitions",
				);

				loadGate.resolve();
				await flushMicrotasks();
				assert.deepEqual(queried, ["pending-d7"]);
				assert.equal(controller.getState().resultKeyword, "pending-d7");
			} finally {
				controller.dispose();
				client.dispose();
			}
		}

		// 4. Search.svelte K08 wiring verification
		const searchSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/controls/Search.svelte"),
			"utf8",
		);
		assert.ok(
			searchSrc.includes("FLOATING_PANEL_OPEN_EVENT") &&
				searchSrc.includes("handlePanelOpen") &&
				searchSrc.includes("resultKeyword = snapshot.resultKeyword") &&
				searchSrc.includes(
					"visibleResults = resultKeyword === activeKeyword.trim() ? result : []",
				) &&
				searchSrc.includes(
					"activeKeyword.trim() && resultKeyword === activeKeyword.trim()",
				) &&
				searchSrc.includes("syncCurrentKeyword()"),
			"Search.svelte must bind visibleResults & no-results to resultKeyword and wire FLOATING_PANEL_OPEN_EVENT / focus / togglePanel to syncCurrentKeyword().",
		);
	});
});

describe("R05-07 + E-6 + P2-4: Dual-Entry Search Query Ownership & Loading-State Safety", () => {
	it("R05-07 forward & reverse: returning to a cached entry invalidates the other entry's slow query (and debounce), preserving cached results with isSearching=false", async () => {
		// 1. Forward path: Desktop B cached -> Mobile slow A -> return to Desktop B -> release A (both resolve & reject)
		{
			const doc = createFakeDocument();
			const timers = createFakeTimers();
			const pendingSearches = new Map<
				string,
				Array<ReturnType<typeof createDeferred<SearchResult[]>>>
			>();
			const queried: string[] = [];

			const win: PagefindWindowLike = {
				pagefind: {
					async search(query: string) {
						queried.push(query);
						const deferred = createDeferred<SearchResult[]>();
						const list = pendingSearches.get(query) ?? [];
						list.push(deferred);
						pendingSearches.set(query, list);
						const items = await deferred.promise;
						return {
							results: items.map((item) => ({ data: async () => item })),
						};
					},
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "desktop";
			const keywordDesktop = "B";
			let keywordMobile = "";
			const getActiveKeyword = () =>
				activeMode === "desktop" ? keywordDesktop : keywordMobile;

			const controller = createPagefindSearchController({
				client,
				getKeyword: getActiveKeyword,
				getActiveSource: () => activeMode,
				debounceMs: 300,
				onStateChange: () => {},
				setTimeoutFn: timers.setTimeoutFn,
				clearTimeoutFn: timers.clearTimeoutFn,
			});

			try {
				// Step 1: Desktop B resolves and populates cache
				controller.scheduleSearch(keywordDesktop);
				timers.flushAll();
				pendingSearches
					.get("B")
					?.shift()
					?.resolve([makeResult("/posts/b/", "Desktop B", "<mark>B</mark>")]);
				await flushMicrotasks();

				assert.equal(getActiveKeyword(), "B");
				assert.equal(controller.getState().resultKeyword, "B");
				assert.equal(controller.getState().results.length, 1);
				assert.equal(controller.getState().results[0].url, "/posts/b/");
				assert.equal(controller.getState().isSearching, false);

				// Step 2: Switch to mobile and start slow query A
				activeMode = "mobile";
				keywordMobile = "A";
				controller.scheduleSearch(keywordMobile);
				timers.flushAll();
				assert.equal(controller.getState().isSearching, true);
				assert.equal(pendingSearches.get("A")?.length, 1);

				// Step 3: Switch back to desktop focus on B (cache hit) -> MUST invalidate mobile A immediately
				activeMode = "desktop";
				await controller.syncCurrentKeyword();

				assert.equal(getActiveKeyword(), "B");
				assert.equal(controller.getState().resultKeyword, "B");
				assert.equal(controller.getState().results.length, 1);
				assert.equal(controller.getState().results[0].url, "/posts/b/");
				assert.equal(controller.getState().isSearching, false);
				assert.equal(timers.activeCount, 0);

				// Step 4: Release slow mobile query A -> MUST be discarded, leaving B completely intact
				pendingSearches
					.get("A")
					?.shift()
					?.resolve([makeResult("/posts/a/", "Slow A", "<mark>A</mark>")]);
				await flushMicrotasks();

				assert.equal(getActiveKeyword(), "B");
				assert.equal(controller.getState().resultKeyword, "B");
				assert.equal(controller.getState().results.length, 1);
				assert.equal(controller.getState().results[0].url, "/posts/b/");
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().searchError, false);
				assert.equal(timers.activeCount, 0);
				assert.deepEqual(queried, ["B", "A"]);

				// Bonus: Mobile debounce-only A (not yet fired) -> return to Desktop B -> timer cancelled & never runs
				activeMode = "mobile";
				keywordMobile = "A-debounced";
				controller.scheduleSearch(keywordMobile);
				assert.equal(timers.activeCount, 1);
				assert.equal(controller.getState().isSearching, true);

				activeMode = "desktop";
				await controller.syncCurrentKeyword();
				assert.equal(timers.activeCount, 0);
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().resultKeyword, "B");
				timers.flushAll();
				await flushMicrotasks();
				assert.deepEqual(queried, ["B", "A"]);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}

		// 2. Reverse path: Mobile A cached -> Desktop slow B -> return to Mobile A -> release B (resolve & reject)
		{
			const doc = createFakeDocument();
			const timers = createFakeTimers();
			const pendingSearches = new Map<
				string,
				Array<ReturnType<typeof createDeferred<SearchResult[]>>>
			>();

			const win: PagefindWindowLike = {
				pagefind: {
					async search(query: string) {
						const deferred = createDeferred<SearchResult[]>();
						const list = pendingSearches.get(query) ?? [];
						list.push(deferred);
						pendingSearches.set(query, list);
						const items = await deferred.promise;
						return {
							results: items.map((item) => ({ data: async () => item })),
						};
					},
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "mobile";
			let keywordDesktop = "";
			const keywordMobile = "A";
			const getActiveKeyword = () =>
				activeMode === "desktop" ? keywordDesktop : keywordMobile;

			const controller = createPagefindSearchController({
				client,
				getKeyword: getActiveKeyword,
				getActiveSource: () => activeMode,
				debounceMs: 300,
				onStateChange: () => {},
				setTimeoutFn: timers.setTimeoutFn,
				clearTimeoutFn: timers.clearTimeoutFn,
			});

			try {
				// Mobile A completes
				controller.scheduleSearch(keywordMobile);
				timers.flushAll();
				pendingSearches
					.get("A")
					?.shift()
					?.resolve([makeResult("/posts/a/", "Mobile A", "<mark>A</mark>")]);
				await flushMicrotasks();
				assert.equal(controller.getState().resultKeyword, "A");
				assert.equal(controller.getState().results[0]?.url, "/posts/a/");

				// Desktop slow B starts
				activeMode = "desktop";
				keywordDesktop = "B";
				controller.scheduleSearch(keywordDesktop);
				timers.flushAll();
				assert.equal(controller.getState().isSearching, true);

				// Switch back to mobile A (cache hit) -> invalidates desktop B
				activeMode = "mobile";
				await controller.syncCurrentKeyword();
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().resultKeyword, "A");
				assert.equal(controller.getState().results[0]?.url, "/posts/a/");

				// Slow B resolves late -> discarded
				pendingSearches
					.get("B")
					?.shift()
					?.resolve([makeResult("/posts/b/", "Slow B", "<mark>B</mark>")]);
				await flushMicrotasks();

				assert.equal(getActiveKeyword(), "A");
				assert.equal(controller.getState().resultKeyword, "A");
				assert.equal(controller.getState().results.length, 1);
				assert.equal(controller.getState().results[0].url, "/posts/a/");
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().searchError, false);
				assert.equal(timers.activeCount, 0);

				// Also verify slow B rejecting late does NOT set searchError on cached Mobile A
				activeMode = "desktop";
				keywordDesktop = "B-err";
				controller.scheduleSearch(keywordDesktop);
				timers.flushAll();
				activeMode = "mobile";
				await controller.syncCurrentKeyword();
				pendingSearches
					.get("B-err")
					?.shift()
					?.reject(new Error("late desktop failure"));
				await flushMicrotasks();

				assert.equal(controller.getState().resultKeyword, "A");
				assert.equal(controller.getState().results[0]?.url, "/posts/a/");
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().searchError, false);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}
	});

	it("R05-07 empty switch: switching from desktop B (inflight, debouncing, or cached) to an empty mobile entry zeroes state and discards late B responses", async () => {
		const doc = createFakeDocument();
		const timers = createFakeTimers();
		const pendingB = createDeferred<SearchResult[]>();
		const queried: string[] = [];

		const win: PagefindWindowLike = {
			pagefind: {
				async search(query: string) {
					queried.push(query);
					const items = await pendingB.promise;
					return {
						results: items.map((item) => ({ data: async () => item })),
					};
				},
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		let activeMode: "desktop" | "mobile" = "desktop";
		let keywordDesktop = "B";
		const keywordMobile = "";
		const getActiveKeyword = () =>
			activeMode === "desktop" ? keywordDesktop : keywordMobile;

		const controller = createPagefindSearchController({
			client,
			getKeyword: getActiveKeyword,
			getActiveSource: () => activeMode,
			debounceMs: 300,
			onStateChange: () => {},
			setTimeoutFn: timers.setTimeoutFn,
			clearTimeoutFn: timers.clearTimeoutFn,
		});

		try {
			// Desktop B starts inflight slow search
			controller.scheduleSearch(keywordDesktop);
			timers.flushAll();
			assert.equal(controller.getState().isSearching, true);
			assert.deepEqual(queried, ["B"]);

			// Switch to empty mobile entry -> syncCurrentKeyword zeroes state immediately
			activeMode = "mobile";
			await controller.syncCurrentKeyword();
			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().results.length, 0);
			assert.equal(controller.getState().resultKeyword, "");
			assert.equal(controller.getState().searchError, false);
			assert.equal(timers.activeCount, 0);

			// Late B response arrives -> MUST be ignored, never echoed into empty mobile entry
			pendingB.resolve([makeResult("/posts/b/", "Late B", "<mark>B</mark>")]);
			await flushMicrotasks();

			assert.equal(getActiveKeyword(), "");
			assert.equal(controller.getState().results.length, 0);
			assert.equal(controller.getState().resultKeyword, "");
			assert.equal(controller.getState().isSearching, false);

			// Pending debounce on desktop -> switch to empty mobile -> debounce cancelled cleanly
			activeMode = "desktop";
			keywordDesktop = "B-debounce";
			controller.scheduleSearch(keywordDesktop);
			assert.equal(timers.activeCount, 1);

			activeMode = "mobile";
			await controller.syncCurrentKeyword();
			assert.equal(timers.activeCount, 0);
			assert.equal(controller.getState().isSearching, false);
			timers.flushAll();
			await flushMicrotasks();
			assert.deepEqual(queried, ["B"]);
		} finally {
			controller.dispose();
			client.dispose();
		}
	});

	it("R05-07 same-keyword cross-entry: foreign inflight/debounced task for the exact same keyword is invalidated before taking ownership", async () => {
		// Case 1: No cache yet -> mobile slow "astro" inflight -> switch to desktop "astro" -> invalidates mobile requestId and issues desktop query
		{
			const doc = createFakeDocument();
			const timers = createFakeTimers();
			const requests: Array<ReturnType<typeof createDeferred<SearchResult[]>>> =
				[];

			const win: PagefindWindowLike = {
				pagefind: {
					async search() {
						const d = createDeferred<SearchResult[]>();
						requests.push(d);
						const items = await d.promise;
						return {
							results: items.map((item) => ({ data: async () => item })),
						};
					},
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "mobile";
			const keywordDesktop = "astro";
			const keywordMobile = "astro";

			const controller = createPagefindSearchController({
				client,
				getKeyword: () =>
					activeMode === "desktop" ? keywordDesktop : keywordMobile,
				getActiveSource: () => activeMode,
				debounceMs: 300,
				onStateChange: () => {},
				setTimeoutFn: timers.setTimeoutFn,
				clearTimeoutFn: timers.clearTimeoutFn,
			});

			try {
				controller.scheduleSearch(keywordMobile);
				timers.flushAll();
				assert.equal(requests.length, 1);
				assert.equal(controller.getState().isSearching, true);

				// Switch to desktop which has the SAME keyword "astro"
				activeMode = "desktop";
				const syncPromise = controller.syncCurrentKeyword();
				// Foreign mobile inflight MUST NOT deduplicate for desktop: old requestId invalidated & new desktop query issued
				assert.equal(requests.length, 2);

				// Resolve desktop query #2 first, then stale mobile query #1 with conflicting payload
				requests[1].resolve([
					makeResult(
						"/posts/desktop-astro/",
						"Desktop Astro",
						"<mark>astro</mark>",
					),
				]);
				await syncPromise;
				await flushMicrotasks();

				assert.equal(controller.getState().resultKeyword, "astro");
				assert.equal(
					controller.getState().results[0]?.url,
					"/posts/desktop-astro/",
				);
				assert.equal(controller.getState().isSearching, false);

				// Old mobile query #1 resolves late -> MUST be discarded!
				requests[0].resolve([
					makeResult(
						"/posts/stale-mobile-astro/",
						"Stale Mobile Astro",
						"<mark>astro</mark>",
					),
				]);
				await flushMicrotasks();
				assert.equal(
					controller.getState().results[0]?.url,
					"/posts/desktop-astro/",
				);
				assert.equal(controller.getState().isSearching, false);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}

		// Case 2: Cache already has "astro" -> mobile starts slow re-query "astro" -> switch to desktop "astro" -> invalidates foreign requestId & preserves cache
		{
			const doc = createFakeDocument();
			const timers = createFakeTimers();
			const requests: Array<ReturnType<typeof createDeferred<SearchResult[]>>> =
				[];

			const win: PagefindWindowLike = {
				pagefind: {
					async search() {
						const d = createDeferred<SearchResult[]>();
						requests.push(d);
						const items = await d.promise;
						return {
							results: items.map((item) => ({ data: async () => item })),
						};
					},
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "desktop";
			const keywordDesktop = "astro";
			const keywordMobile = "astro";

			const controller = createPagefindSearchController({
				client,
				getKeyword: () =>
					activeMode === "desktop" ? keywordDesktop : keywordMobile,
				getActiveSource: () => activeMode,
				debounceMs: 300,
				onStateChange: () => {},
				setTimeoutFn: timers.setTimeoutFn,
				clearTimeoutFn: timers.clearTimeoutFn,
			});

			try {
				// Populate cached "astro" on desktop
				const firstRun = controller.runSearchNow("astro");
				requests[0].resolve([
					makeResult("/posts/cached/", "Cached Astro", "<mark>astro</mark>"),
				]);
				await firstRun;
				assert.equal(controller.getState().resultKeyword, "astro");

				// Mobile launches a slow re-query for the same keyword "astro"
				activeMode = "mobile";
				const mobileRun = controller.runSearchNow("astro");
				assert.equal(requests.length, 2);
				assert.equal(controller.getState().isSearching, true);

				// Switch back to desktop "astro" -> cache hit MUST still invalidate foreign mobile requestId
				activeMode = "desktop";
				await controller.syncCurrentKeyword();
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().results[0]?.url, "/posts/cached/");

				// Late mobile response with different payload MUST be discarded
				requests[1].resolve([
					makeResult("/posts/foreign/", "Foreign Astro", "<mark>astro</mark>"),
				]);
				await mobileRun;
				await flushMicrotasks();

				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().resultKeyword, "astro");
				assert.equal(controller.getState().results[0]?.url, "/posts/cached/");
			} finally {
				controller.dispose();
				client.dispose();
			}
		}
	});

	it("E-6 double-layer guard: when keyword or active source drifts asynchronously while requestId === searchRequestId, stale resolve/reject resets isSearching=false without overwriting results/resultKeyword/searchError", async () => {
		const doc = createFakeDocument();
		const timers = createFakeTimers();
		const queue: Array<ReturnType<typeof createDeferred<SearchResult[]>>> = [];

		const win: PagefindWindowLike = {
			pagefind: {
				async search() {
					const d = createDeferred<SearchResult[]>();
					queue.push(d);
					const items = await d.promise;
					return {
						results: items.map((item) => ({ data: async () => item })),
					};
				},
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		let activeMode: "desktop" | "mobile" = "desktop";
		let keywordDesktop = "B";
		let keywordMobile = "A";

		const controller = createPagefindSearchController({
			client,
			getKeyword: () =>
				activeMode === "desktop" ? keywordDesktop : keywordMobile,
			getActiveSource: () => activeMode,
			debounceMs: 300,
			onStateChange: () => {},
			setTimeoutFn: timers.setTimeoutFn,
			clearTimeoutFn: timers.clearTimeoutFn,
		});

		try {
			// Seed clean cached result for desktop B
			const seed = controller.runSearchNow("B");
			queue
				.shift()
				?.resolve([makeResult("/posts/b/", "Seed B", "<mark>B</mark>")]);
			await seed;
			assert.equal(controller.getState().resultKeyword, "B");
			assert.equal(controller.getState().results[0]?.url, "/posts/b/");

			// 1. executeQuery resolve with external source drift (same requestId!)
			activeMode = "mobile";
			keywordMobile = "A";
			const runResolve = controller.runSearchNow("A");
			assert.equal(controller.getState().isSearching, true);
			// Drift externally WITHOUT invoking syncCurrentKeyword/cancelPending -> requestId === searchRequestId!
			activeMode = "desktop";
			queue
				.shift()
				?.resolve([makeResult("/posts/a/", "Drifted A", "<mark>A</mark>")]);
			await runResolve;
			await flushMicrotasks();

			assert.equal(
				controller.getState().isSearching,
				false,
				"E-6: isSearching MUST reset to false instead of sticking forever",
			);
			assert.equal(controller.getState().resultKeyword, "B");
			assert.equal(controller.getState().results[0]?.url, "/posts/b/");
			assert.equal(controller.getState().searchError, false);

			// 2. executeQuery reject with external keyword drift (same requestId!)
			activeMode = "mobile";
			keywordMobile = "A-err";
			const runReject = controller.runSearchNow("A-err");
			assert.equal(controller.getState().isSearching, true);
			keywordMobile = "A-changed";
			queue.shift()?.reject(new Error("drifted error"));
			await runReject;
			await flushMicrotasks();

			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().resultKeyword, "B");
			assert.equal(controller.getState().results[0]?.url, "/posts/b/");
			assert.equal(
				controller.getState().searchError,
				false,
				"E-6: drifted error MUST NOT overwrite searchError",
			);

			// 3. scheduleSearch inflight resolve with external source drift (same requestId!)
			activeMode = "mobile";
			keywordMobile = "A-sched";
			controller.scheduleSearch("A-sched");
			timers.flushAll();
			assert.equal(controller.getState().isSearching, true);
			activeMode = "desktop";
			queue
				.shift()
				?.resolve([
					makeResult("/posts/a-sched/", "Drifted Sched", "<mark>A</mark>"),
				]);
			await flushMicrotasks();

			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().resultKeyword, "B");
			assert.equal(controller.getState().results[0]?.url, "/posts/b/");
			assert.equal(controller.getState().searchError, false);

			// 4. scheduleSearch inflight reject with external keyword drift (same requestId!)
			activeMode = "mobile";
			keywordMobile = "A-sched-err";
			controller.scheduleSearch("A-sched-err");
			timers.flushAll();
			assert.equal(controller.getState().isSearching, true);
			keywordMobile = "A-sched-next";
			queue.shift()?.reject(new Error("drifted sched error"));
			await flushMicrotasks();

			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().resultKeyword, "B");
			assert.equal(controller.getState().results[0]?.url, "/posts/b/");
			assert.equal(controller.getState().searchError, false);

			// 5. scheduleSearch pre-debounce source drift (latestSource !== scheduledSource)
			activeMode = "mobile";
			keywordMobile = "A-pre-debounce";
			controller.scheduleSearch("A-pre-debounce");
			assert.equal(controller.getState().isSearching, true);
			activeMode = "desktop";
			keywordDesktop = "B";
			timers.flushAll();
			await flushMicrotasks();

			assert.equal(
				queue.length,
				0,
				"pre-debounce source drift MUST NOT launch a cross-source search",
			);
			assert.equal(controller.getState().isSearching, false);
			assert.equal(controller.getState().resultKeyword, "B");
			assert.equal(controller.getState().results[0]?.url, "/posts/b/");
			assert.equal(controller.getState().searchError, false);
		} finally {
			controller.dispose();
			client.dispose();
		}
	});

	it("P2-4: switching from a non-empty entry to an empty entry while Pagefind is still loading clears hasPendingQueryAfterLoad so pagefindready never executes the stale query", async () => {
		// 1. Desktop "B" triggers load -> switch to empty mobile before pagefindready -> pagefindready arrives -> 0 queries
		{
			const doc = createFakeDocument();
			const loadGate = createDeferred<void>();
			let loadCalls = 0;
			const queried: string[] = [];

			const win: PagefindWindowLike = {
				__loadPagefind() {
					loadCalls += 1;
					return loadGate.promise.then(() => {
						win.pagefind = {
							async search(query: string) {
								queried.push(query);
								return {
									results: [
										{
											data: async () =>
												makeResult(
													`/${query}/`,
													query,
													`<mark>${query}</mark>`,
												),
										},
									],
								};
							},
						};
						doc.dispatch("pagefindready");
					});
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "desktop";
			const keywordDesktop = "B";
			const keywordMobile = "";

			const controller = createPagefindSearchController({
				client,
				getKeyword: () =>
					activeMode === "desktop" ? keywordDesktop : keywordMobile,
				getActiveSource: () => activeMode,
				onStateChange: () => {},
			});

			try {
				controller.scheduleSearch(keywordDesktop);
				assert.equal(loadCalls, 1);
				assert.equal(controller.getState().loadStatus, "loading");
				assert.equal(controller.getState().hasPendingQuery, true);

				// Switch to empty mobile entry before Pagefind becomes ready
				activeMode = "mobile";
				await controller.syncCurrentKeyword();
				assert.equal(controller.getState().hasPendingQuery, false);
				assert.equal(controller.getState().isSearching, false);
				assert.equal(controller.getState().results.length, 0);
				assert.equal(controller.getState().resultKeyword, "");

				// Pagefind finishes loading -> MUST NOT run stale desktop "B"
				loadGate.resolve();
				await flushMicrotasks();

				assert.equal(controller.getState().loadStatus, "ready");
				assert.equal(controller.getState().hasPendingQuery, false);
				assert.equal(controller.getState().isSearching, false);
				assert.deepEqual(queried, []);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}

		// 2. While loading, switching Desktop "B" -> Mobile "A" updates pending ownership so pagefindready queries "A", not "B"
		{
			const doc = createFakeDocument();
			const loadGate = createDeferred<void>();
			let loadCalls = 0;
			const queried: string[] = [];

			const win: PagefindWindowLike = {
				__loadPagefind() {
					loadCalls += 1;
					return loadGate.promise.then(() => {
						win.pagefind = {
							async search(query: string) {
								queried.push(query);
								return {
									results: [
										{
											data: async () =>
												makeResult(
													`/${query}/`,
													query,
													`<mark>${query}</mark>`,
												),
										},
									],
								};
							},
						};
						doc.dispatch("pagefindready");
					});
				},
			};

			const client = createPagefindClient({ isDev: false, win, doc });
			let activeMode: "desktop" | "mobile" = "desktop";
			const keywordDesktop = "B";
			const keywordMobile = "A";

			const controller = createPagefindSearchController({
				client,
				getKeyword: () =>
					activeMode === "desktop" ? keywordDesktop : keywordMobile,
				getActiveSource: () => activeMode,
				onStateChange: () => {},
			});

			try {
				controller.scheduleSearch(keywordDesktop);
				assert.equal(loadCalls, 1);
				assert.equal(controller.getState().hasPendingQuery, true);

				activeMode = "mobile";
				await controller.syncCurrentKeyword();
				assert.equal(loadCalls, 1);
				assert.equal(controller.getState().hasPendingQuery, true);

				loadGate.resolve();
				await flushMicrotasks();

				assert.deepEqual(queried, ["A"]);
				assert.equal(controller.getState().resultKeyword, "A");
				assert.equal(controller.getState().hasPendingQuery, false);
				assert.equal(controller.getState().isSearching, false);
			} finally {
				controller.dispose();
				client.dispose();
			}
		}
	});

	it("Search.svelte compiles cleanly for client & server (0 errors, 0 warnings) and wires getActiveSource + focus-first unconditional handlePanelOpen", () => {
		const searchPath = path.join(
			ROOT_DIR,
			"src/components/controls/Search.svelte",
		);
		const searchSrc = fs.readFileSync(searchPath, "utf8");

		// 1. Svelte 5 dual-target compile check
		for (const generate of ["client", "server"] as const) {
			const compiled = compile(searchSrc, {
				filename: "src/components/controls/Search.svelte",
				generate,
			});
			assert.equal(
				compiled.warnings.length,
				0,
				`Search.svelte [${generate}] emitted warnings: ${compiled.warnings.map((w) => w.code).join(", ")}`,
			);
			assert.ok(compiled.js.code.length > 0);
		}

		// 2. getActiveSource wiring to activeInputMode
		assert.match(
			searchSrc,
			/createPagefindSearchController\(\{[\s\S]*?getKeyword:\s*getActiveKeyword,[\s\S]*?getActiveSource:\s*\(\)\s*=>\s*activeInputMode,/,
			"Search.svelte must wire getActiveSource: () => activeInputMode into createPagefindSearchController.",
		);

		// 3. handlePanelOpen focus precedence (mobileInputEl / desktopInputEl before isDesktopViewportActive fallback)
		//    and unconditional syncCurrentKeyword() before empty-idle requestLoad()
		const handlePanelOpenMatch = searchSrc.match(
			/const handlePanelOpen = \(\): void => \{[\s\S]*?\n\};/,
		);
		assert.ok(handlePanelOpenMatch, "handlePanelOpen must exist");
		const handlePanelOpenSrc = handlePanelOpenMatch[0];
		assert.match(
			handlePanelOpenSrc,
			/document\.activeElement/,
			"handlePanelOpen must inspect document.activeElement first.",
		);
		assert.match(
			handlePanelOpenSrc,
			/mobileInputEl\s*&&\s*activeEl\s*===\s*mobileInputEl[\s\S]*?desktopInputEl\s*&&\s*activeEl\s*===\s*desktopInputEl[\s\S]*?isDesktopViewportActive\(\)/,
			"handlePanelOpen must prioritize mobileInputEl and desktopInputEl focus over isDesktopViewportActive() fallback.",
		);
		assert.match(
			handlePanelOpenSrc,
			/const prevMode = activeInputMode;[\s\S]*?if\s*\(\s*loadStatus\s*===\s*"error"\s*\)\s*\{\s*return;\s*\}\s*if\s*\(\s*searchError\s*&&\s*prevMode\s*===\s*nextMode\s*&&\s*getActiveKeyword\(\)\.trim\(\)\.length\s*>\s*0\s*\)\s*\{\s*return;\s*\}\s*void searchController\?\.syncCurrentKeyword\(\);\s*if\s*\(\s*!getActiveKeyword\(\)\.trim\(\)\s*&&\s*loadStatus\s*===\s*"idle"\s*\)\s*\{\s*void searchController\?\.requestLoad\(\);\s*\}/,
			"handlePanelOpen must separate loadStatus==='error' from same-entry non-empty searchError so cross-entry or empty-keyword opens always call syncCurrentKeyword() before empty-idle requestLoad().",
		);

		// 4. P1-2: open-panel breakpoint resize sync listener & unmount cleanup + handleRetry focus/visibility ownership
		assert.ok(
			searchSrc.includes("isMobileViewportActive") &&
				searchSrc.includes("handleViewportBreakpointSync") &&
				searchSrc.includes(
					'window.addEventListener("resize", handleViewportBreakpointSync',
				) &&
				searchSrc.includes(
					'window.removeEventListener("resize", handleViewportBreakpointSync)',
				),
			"Search.svelte must register and clean up open-panel breakpoint resize sync via isMobileViewportActive + handleViewportBreakpointSync.",
		);
	});

	it("executes real Search.svelte handlers against production pagefind-client: enforces R05-07 dual-entry arbitration, E-6 handlePanelOpen focus precedence & unconditional empty sync, P2-4 pending-load cancellation, modifier clicks, and Swup cleanup", async () => {
		const searchPath = path.join(
			ROOT_DIR,
			"src/components/controls/Search.svelte",
		);
		const searchSrc = fs.readFileSync(searchPath, "utf8");
		const scriptMatch = searchSrc.match(
			/<script lang="ts">([\s\S]*?)<\/script>/,
		);
		assert.ok(scriptMatch, 'Search.svelte <script lang="ts"> must exist');

		// Strip module imports & reactive `$:` lines, keep 100% of real component state & handler code
		const strippedScript = scriptMatch[1]
			.replace(/^\s*import[\s\S]*?from\s+["'][^"']+["'];\s*$/gm, "")
			.replace(/^\s*\$:[\s\S]*?;\s*$/gm, "")
			.replace(/import\.meta\.env\.DEV/g, "false");

		const wrappedTs = `${strippedScript}
return {
	mount: () => {
		if (!mountedCallback) throw new Error("onMount was not registered");
		return mountedCallback();
	},
	setElements: (desktop: HTMLInputElement | null, mobile: HTMLInputElement | null) => {
		desktopInputEl = desktop;
		mobileInputEl = mobile;
	},
	setDesktopKeyword: (val: string) => { keywordDesktop = val; },
	setMobileKeyword: (val: string) => { keywordMobile = val; },
	togglePanel,
	handleDesktopFocus,
	handleMobileFocus,
	handlePanelOpen,
	handleRetry,
	handleResultClick,
	search,
	cancelPendingSearch,
	closeSearchPanel,
	getSnapshot: () => {
		const activeKeyword = activeInputMode === "desktop" ? keywordDesktop : keywordMobile;
		const visibleResults = resultKeyword === activeKeyword.trim() ? result : [];
		return {
			activeInputMode,
			keywordDesktop,
			keywordMobile,
			activeKeyword,
			result,
			resultKeyword,
			visibleResults,
			isSearching,
			hasPendingQuery,
			loadStatus,
			searchError,
			isRetrying,
			desktopInteractionActive,
			mobileInteractionActive,
		};
	},
};`;

		const transpiled = ts.transpileModule(wrappedTs, {
			compilerOptions: {
				target: ts.ScriptTarget.ES2022,
				module: ts.ModuleKind.ESNext,
			},
		}).outputText;

		type MockClassList = {
			classes: Set<string>;
			contains: (c: string) => boolean;
			add: (c: string) => void;
			remove: (c: string) => void;
			toggle: (c: string) => boolean;
		};

		const createClassList = (initial: string[] = []): MockClassList => {
			const classes = new Set(initial);
			return {
				classes,
				contains: (c) => classes.has(c),
				add: (c) => {
					classes.add(c);
				},
				remove: (c) => {
					classes.delete(c);
				},
				toggle: (c) => {
					if (classes.has(c)) {
						classes.delete(c);
						return false;
					}
					classes.add(c);
					return true;
				},
			};
		};

		const createHarness = (opts: { initiallyReady: boolean }) => {
			const timers = createFakeTimers();
			const docTarget = createFakeDocument();
			const winTarget = createFakeDocument();
			const panelTarget = createFakeDocument();
			const panelClassList = createClassList(["float-panel-closed"]);
			const panelEl = {
				id: "search-panel",
				classList: panelClassList,
				addEventListener: panelTarget.addEventListener,
				removeEventListener: panelTarget.removeEventListener,
			};
			const desktopEl = {
				id: "search-input-desktop",
				offsetParent: {} as object | null,
				hasAttribute: () => false,
			} as unknown as HTMLInputElement;
			const mobileEl = {
				id: "search-input-mobile",
				offsetParent: null as object | null,
				hasAttribute: () => false,
			} as unknown as HTMLInputElement;

			let activeElement: unknown = null;
			const fakeDocument = {
				get activeElement() {
					return activeElement;
				},
				getElementById(id: string) {
					if (id === "search-panel") return panelEl;
					if (id === "search-input-desktop") return desktopEl;
					return null;
				},
				addEventListener: docTarget.addEventListener,
				removeEventListener: docTarget.removeEventListener,
			};

			const pendingSearches = new Map<
				string,
				Array<ReturnType<typeof createDeferred<SearchResult[]>>>
			>();
			const queried: string[] = [];
			const loadGate = createDeferred<void>();
			let loadCalls = 0;

			const makePagefind = () => ({
				async search(query: string) {
					queried.push(query);
					const d = createDeferred<SearchResult[]>();
					const list = pendingSearches.get(query) ?? [];
					list.push(d);
					pendingSearches.set(query, list);
					const items = await d.promise;
					return {
						results: items.map((item) => ({ data: async () => item })),
					};
				},
			});

			const win: PagefindWindowLike & {
				swup?: object;
				addEventListener: PagefindEventTargetLike["addEventListener"];
				removeEventListener: PagefindEventTargetLike["removeEventListener"];
			} = opts.initiallyReady
				? {
						pagefind: makePagefind(),
						addEventListener: winTarget.addEventListener,
						removeEventListener: winTarget.removeEventListener,
					}
				: {
						__loadPagefind() {
							loadCalls += 1;
							return loadGate.promise.then(() => {
								win.pagefind = makePagefind();
								docTarget.dispatch("pagefindready");
							});
						},
						addEventListener: winTarget.addEventListener,
						removeEventListener: winTarget.removeEventListener,
					};

			const client = createPagefindClient({
				isDev: false,
				win,
				doc: docTarget,
			});

			const navigatedUrls: string[] = [];

			class MockHTMLElement {}
			Object.setPrototypeOf(desktopEl, MockHTMLElement.prototype);
			Object.setPrototypeOf(mobileEl, MockHTMLElement.prototype);

			const factory = new Function(
				"document",
				"window",
				"HTMLElement",
				"setTimeout",
				"clearTimeout",
				"I18nKey",
				"i18n",
				"navigateToPage",
				"FLOATING_PANEL_CLOSE_EVENT",
				"FLOATING_PANEL_OPEN_EVENT",
				"createPagefindSearchController",
				"getSharedPagefindClient",
				"resolveSearchPanelVisibility",
				"formatUrl",
				"getSearchUrl",
				`let mountedCallback = null;
const onMount = (fn) => { mountedCallback = fn; };
${transpiled}`,
			);

			const api = factory(
				fakeDocument,
				win,
				MockHTMLElement,
				timers.setTimeoutFn,
				timers.clearTimeoutFn,
				{},
				() => "",
				(u: string) => navigatedUrls.push(u),
				"floating-panel:close",
				"floating-panel:open",
				(
					controllerOpts: Parameters<typeof createPagefindSearchController>[0],
				) =>
					createPagefindSearchController({
						...controllerOpts,
						setTimeoutFn: timers.setTimeoutFn,
						clearTimeoutFn: timers.clearTimeoutFn,
					}),
				() => client,
				resolveSearchPanelVisibility,
				(u: string) => u,
				(q: string) => `/search/?q=${encodeURIComponent(q)}`,
			) as {
				mount: () => (() => void) | undefined;
				setElements: (
					d: HTMLInputElement | null,
					m: HTMLInputElement | null,
				) => void;
				setDesktopKeyword: (val: string) => void;
				setMobileKeyword: (val: string) => void;
				togglePanel: () => void;
				handleDesktopFocus: (e: { currentTarget: unknown }) => void;
				handleMobileFocus: () => void;
				handlePanelOpen: () => void;
				handleRetry: () => void;
				handleResultClick: (
					e: {
						metaKey: boolean;
						ctrlKey: boolean;
						shiftKey: boolean;
						altKey: boolean;
						button: number;
						preventDefault: () => void;
					},
					url: string,
				) => void;
				search: (keyword: string, isDesktop: boolean) => Promise<void>;
				cancelPendingSearch: () => void;
				closeSearchPanel: () => void;
				getSnapshot: () => {
					activeInputMode: "desktop" | "mobile";
					keywordDesktop: string;
					keywordMobile: string;
					activeKeyword: string;
					result: SearchResult[];
					resultKeyword: string;
					visibleResults: SearchResult[];
					isSearching: boolean;
					hasPendingQuery: boolean;
					loadStatus: PagefindLoadStatus;
					searchError: boolean;
					isRetrying: boolean;
					desktopInteractionActive: boolean;
					mobileInteractionActive: boolean;
				};
			};

			api.setElements(desktopEl, mobileEl);
			const unmount = api.mount();

			return {
				api,
				timers,
				docTarget,
				winTarget,
				panelTarget,
				panelClassList,
				desktopEl,
				mobileEl,
				setActiveElement: (el: unknown) => {
					activeElement = el;
				},
				setDesktopVisible: (visible: boolean) => {
					(
						desktopEl as unknown as { offsetParent: object | null }
					).offsetParent = visible ? {} : null;
				},
				setMobileVisible: (visible: boolean) => {
					(
						mobileEl as unknown as { offsetParent: object | null }
					).offsetParent = visible ? {} : null;
				},
				win,
				client,
				pendingSearches,
				queried,
				loadGate,
				getLoadCalls: () => loadCalls,
				navigatedUrls,
				cleanup: () => {
					unmount?.();
					client.dispose();
				},
			};
		};

		// Scenario A: Real Search.svelte handlers running R05-07 + E-6 handlePanelOpen focus precedence + modifier/Swup clicks
		{
			const h = createHarness({ initiallyReady: true });
			try {
				// 1. Desktop completes search for "B"
				h.setActiveElement(h.desktopEl);
				h.api.handleDesktopFocus({ currentTarget: h.desktopEl });
				h.api.setDesktopKeyword("B");
				await h.api.search("B", true);
				h.timers.flushAll();
				h.pendingSearches
					.get("B")
					?.shift()
					?.resolve([makeResult("/posts/b/", "Post B", "<mark>B</mark>")]);
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().resultKeyword, "B");
				assert.equal(h.api.getSnapshot().visibleResults[0]?.url, "/posts/b/");
				assert.equal(h.api.getSnapshot().isSearching, false);

				// 2. Path 1 (Cache-hit R05-07): Mobile starts slow query "A" while cache still holds "B"
				// (e.g. mobile input already had draft or direct input event triggers search("A", false))
				h.setActiveElement(h.mobileEl);
				h.api.setMobileKeyword("A");
				await h.api.search("A", false);
				h.timers.flushAll();
				assert.equal(h.api.getSnapshot().isSearching, true);
				assert.equal(h.api.getSnapshot().resultKeyword, "B");

				// 3. Switch back to desktop focus B (cache hit) + panel open event -> invalidates slow A immediately without re-querying B
				h.setActiveElement(h.desktopEl);
				h.api.handleDesktopFocus({ currentTarget: h.desktopEl });
				h.panelTarget.dispatch("floating-panel:open");
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().isSearching, false);
				assert.equal(h.api.getSnapshot().resultKeyword, "B");
				assert.equal(h.api.getSnapshot().visibleResults[0]?.url, "/posts/b/");

				// Release slow A late -> discarded!
				h.pendingSearches
					.get("A")
					?.shift()
					?.resolve([makeResult("/posts/a/", "Slow A", "<mark>A</mark>")]);
				await flushMicrotasks();

				const afterR0507 = h.api.getSnapshot();
				assert.equal(afterR0507.activeInputMode, "desktop");
				assert.equal(afterR0507.activeKeyword, "B");
				assert.equal(afterR0507.resultKeyword, "B");
				assert.equal(afterR0507.visibleResults.length, 1);
				assert.equal(afterR0507.visibleResults[0].url, "/posts/b/");
				assert.equal(afterR0507.isSearching, false);
				assert.equal(h.timers.activeCount, 0);
				assert.deepEqual(h.queried, ["B", "A"]);

				// 3b. Path 2 (Empty-focus -> type slow A2 -> return to Desktop B):
				// Focusing an empty mobile input zeroes prior cache, then slow A2 is invalidated when Desktop B re-queries
				h.api.setMobileKeyword("");
				h.setActiveElement(h.mobileEl);
				h.api.handleMobileFocus();
				assert.equal(h.api.getSnapshot().resultKeyword, "");
				assert.equal(h.api.getSnapshot().result.length, 0);

				h.api.setMobileKeyword("A2");
				await h.api.search("A2", false);
				h.timers.flushAll();
				assert.equal(h.api.getSnapshot().isSearching, true);

				h.setActiveElement(h.desktopEl);
				h.api.handleDesktopFocus({ currentTarget: h.desktopEl });
				// Slow A2 resolves BEFORE Desktop B catch-up finishes -> MUST be discarded!
				h.pendingSearches
					.get("A2")
					?.shift()
					?.resolve([makeResult("/posts/a2/", "Slow A2", "<mark>A2</mark>")]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().resultKeyword, "");
				assert.equal(h.api.getSnapshot().isSearching, true);

				// Desktop B catch-up finishes -> results belong to B
				h.pendingSearches
					.get("B")
					?.shift()
					?.resolve([makeResult("/posts/b/", "Post B", "<mark>B</mark>")]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().resultKeyword, "B");
				assert.equal(h.api.getSnapshot().visibleResults[0]?.url, "/posts/b/");
				assert.equal(h.api.getSnapshot().isSearching, false);

				// 4. E-6 handlePanelOpen focus precedence + unconditional empty sync:
				// Desktop viewport is visible (offsetParent !== null), desktop starts slow "B2",
				// yet document.activeElement === mobileEl with empty keywordMobile=""!
				h.setDesktopVisible(true);
				h.api.setDesktopKeyword("B2");
				await h.api.search("B2", true);
				h.timers.flushAll();
				assert.equal(h.api.getSnapshot().isSearching, true);

				h.api.setMobileKeyword("");
				h.setActiveElement(h.mobileEl);
				h.panelTarget.dispatch("floating-panel:open");
				await flushMicrotasks();

				assert.equal(
					h.api.getSnapshot().activeInputMode,
					"mobile",
					"E-6: handlePanelOpen must honor focused mobileInputEl even when desktop viewport is active",
				);
				assert.equal(h.api.getSnapshot().mobileInteractionActive, true);
				assert.equal(h.api.getSnapshot().desktopInteractionActive, false);
				assert.equal(h.api.getSnapshot().isSearching, false);
				assert.equal(h.api.getSnapshot().resultKeyword, "");
				assert.equal(h.api.getSnapshot().result.length, 0);

				// Late desktop "B2" resolves -> MUST be discarded!
				h.pendingSearches
					.get("B2")
					?.shift()
					?.resolve([makeResult("/posts/b2/", "Late B2", "<mark>B2</mark>")]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().result.length, 0);
				assert.equal(h.api.getSnapshot().isSearching, false);

				// When neither input is focused, handlePanelOpen falls back to isDesktopViewportActive()
				h.setActiveElement(null);
				h.setDesktopVisible(true);
				h.panelTarget.dispatch("floating-panel:open");
				assert.equal(h.api.getSnapshot().activeInputMode, "desktop");
				h.setDesktopVisible(false);
				h.panelTarget.dispatch("floating-panel:open");
				assert.equal(h.api.getSnapshot().activeInputMode, "mobile");

				// 5. Modifier/middle-click passes through; Swup click defers closeSearchPanel by 0ms; swup:content:replace cleans up
				h.setDesktopVisible(true);
				h.api.setDesktopKeyword("keep");
				h.panelClassList.remove("float-panel-closed");
				let prevented = false;
				h.api.handleResultClick(
					{
						metaKey: false,
						ctrlKey: true,
						shiftKey: false,
						altKey: false,
						button: 0,
						preventDefault: () => {
							prevented = true;
						},
					},
					"/posts/b/",
				);
				assert.equal(prevented, false);
				assert.equal(h.panelClassList.contains("float-panel-closed"), false);
				assert.equal(h.api.getSnapshot().keywordDesktop, "keep");

				h.win.swup = {};
				h.api.handleResultClick(
					{
						metaKey: false,
						ctrlKey: false,
						shiftKey: false,
						altKey: false,
						button: 0,
						preventDefault: () => {
							prevented = true;
						},
					},
					"/posts/b/",
				);
				assert.equal(prevented, false);
				// Deferred 0ms close: still open synchronously so Swup document delegation can intercept <a>!
				assert.equal(h.panelClassList.contains("float-panel-closed"), false);
				h.timers.flushAll();
				assert.equal(h.panelClassList.contains("float-panel-closed"), true);
				assert.equal(h.api.getSnapshot().keywordDesktop, "");
			} finally {
				h.cleanup();
				assert.equal(h.docTarget.totalListeners(), 0);
				assert.equal(h.panelTarget.totalListeners(), 0);
				assert.equal(h.winTarget.totalListeners(), 0);
			}
		}

		// Scenario B: Real Search.svelte handlers running P2-4 (unready load -> desktop "B" -> mobile toggle/open with empty "" -> pagefindready does NOT query "B")
		{
			const h = createHarness({ initiallyReady: false });
			try {
				h.setDesktopVisible(true);
				h.setActiveElement(h.desktopEl);
				h.api.setDesktopKeyword("B");
				await h.api.search("B", true);
				assert.equal(h.getLoadCalls(), 1);
				assert.equal(h.api.getSnapshot().loadStatus, "loading");
				assert.equal(h.api.getSnapshot().hasPendingQuery, true);

				// Switch to mobile empty entry before pagefindready via real togglePanel + handlePanelOpen
				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.setActiveElement(null);
				h.api.setMobileKeyword("");
				h.panelClassList.add("float-panel-closed");
				h.api.togglePanel();
				h.panelTarget.dispatch("floating-panel:open");
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().activeInputMode, "mobile");
				assert.equal(h.api.getSnapshot().hasPendingQuery, false);

				// Now Pagefind finishes loading -> MUST NOT execute stale desktop "B"
				h.loadGate.resolve();
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().loadStatus, "ready");
				assert.deepEqual(h.queried, []);
			} finally {
				h.cleanup();
				assert.equal(h.docTarget.totalListeners(), 0);
				assert.equal(h.panelTarget.totalListeners(), 0);
				assert.equal(h.winTarget.totalListeners(), 0);
			}
		}

		// Scenario C (R-C05-B2A-SEARCH P1-1): handlePanelOpen() cross-entry searchError recovery vs same-entry non-empty guard
		{
			const h = createHarness({ initiallyReady: true });
			try {
				// 1. Desktop queries "FAIL_D" and errors -> searchError = true
				h.setDesktopVisible(true);
				h.setMobileVisible(false);
				h.setActiveElement(h.desktopEl);
				h.api.setDesktopKeyword("FAIL_D");
				await h.api.search("FAIL_D", true);
				h.timers.flushAll();
				h.pendingSearches.get("FAIL_D")?.shift()?.reject(new Error("boom"));
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().searchError, true);
				assert.equal(h.api.getSnapshot().activeInputMode, "desktop");
				assert.deepEqual(h.queried, ["FAIL_D"]);

				// 2. Reopening on the SAME entry (desktop) with the SAME non-empty keyword MUST NOT auto-retry loop
				h.panelClassList.add("float-panel-closed");
				h.panelTarget.dispatch("floating-panel:close");
				h.panelClassList.remove("float-panel-closed");
				h.panelTarget.dispatch("floating-panel:open");
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().searchError, true);
				assert.deepEqual(h.queried, ["FAIL_D"]);

				// 3. Switch to <1024px mobile with EMPTY input via FLOATING_PANEL_OPEN_EVENT -> MUST clear searchError cleanly
				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.setActiveElement(null);
				h.api.setMobileKeyword("");
				h.panelTarget.dispatch("floating-panel:open");
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().activeInputMode, "mobile");
				assert.equal(h.api.getSnapshot().searchError, false);
				assert.equal(h.api.getSnapshot().isSearching, false);
				assert.equal(h.api.getSnapshot().result.length, 0);
				assert.deepEqual(h.queried, ["FAIL_D"]);

				// 4. Desktop errors again -> switch to <1024px mobile with non-empty "OK_M" via FLOATING_PANEL_OPEN_EVENT -> MUST clear error & query "OK_M"
				h.setDesktopVisible(true);
				h.setMobileVisible(false);
				h.setActiveElement(h.desktopEl);
				h.api.setDesktopKeyword("FAIL_D2");
				await h.api.search("FAIL_D2", true);
				h.timers.flushAll();
				h.pendingSearches.get("FAIL_D2")?.shift()?.reject(new Error("boom2"));
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().searchError, true);

				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.setActiveElement(null);
				h.api.setMobileKeyword("OK_M");
				h.panelTarget.dispatch("floating-panel:open");
				assert.equal(h.api.getSnapshot().activeInputMode, "mobile");
				assert.equal(h.api.getSnapshot().searchError, false);
				assert.equal(h.api.getSnapshot().isSearching, true);

				h.pendingSearches
					.get("OK_M")
					?.shift()
					?.resolve([
						makeResult("/posts/ok-m/", "Mobile OK", "<mark>OK_M</mark>"),
					]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().searchError, false);
				assert.equal(h.api.getSnapshot().resultKeyword, "OK_M");
				assert.equal(
					h.api.getSnapshot().visibleResults[0]?.url,
					"/posts/ok-m/",
				);
			} finally {
				h.cleanup();
				assert.equal(h.docTarget.totalListeners(), 0);
				assert.equal(h.panelTarget.totalListeners(), 0);
				assert.equal(h.winTarget.totalListeners(), 0);
			}
		}

		// Scenario D (R-C05-B2A-SEARCH P1-2): open-panel 1024px breakpoint resize sync (narrow & widen) + handleRetry() ownership after widen
		{
			const h = createHarness({ initiallyReady: true });
			try {
				// 1. Open panel on desktop with slow "DESK_SLOW" -> narrow <1024px (mobile empty) -> resize switches to mobile, zeroes state & discards late desktop response
				h.setDesktopVisible(true);
				h.setMobileVisible(false);
				h.setActiveElement(h.desktopEl);
				h.api.setDesktopKeyword("DESK_SLOW");
				await h.api.search("DESK_SLOW", true);
				h.timers.flushAll();
				assert.equal(h.panelClassList.contains("float-panel-closed"), false);
				assert.equal(h.api.getSnapshot().isSearching, true);

				h.api.setMobileKeyword("");
				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.setActiveElement(null);
				h.winTarget.dispatch("resize");
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().activeInputMode, "mobile");
				assert.equal(h.api.getSnapshot().isSearching, false);
				assert.equal(h.api.getSnapshot().resultKeyword, "");
				assert.equal(h.api.getSnapshot().result.length, 0);
				assert.equal(h.panelClassList.contains("float-panel-closed"), false);

				// Late desktop "DESK_SLOW" arrives -> MUST be discarded!
				h.pendingSearches
					.get("DESK_SLOW")
					?.shift()
					?.resolve([
						makeResult("/posts/desk-slow/", "Late Desk", "<mark>DESK</mark>"),
					]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().result.length, 0);
				assert.equal(h.api.getSnapshot().resultKeyword, "");
				assert.equal(h.api.getSnapshot().isSearching, false);

				// 2. Focus-first guard: while mobileInputEl is focused (or visible), resize MUST NOT flip to desktop
				h.setActiveElement(h.mobileEl);
				h.setDesktopVisible(true);
				h.setMobileVisible(false);
				h.winTarget.dispatch("resize");
				assert.equal(
					h.api.getSnapshot().activeInputMode,
					"mobile",
					"resize must preserve mobile mode when mobileInputEl still holds focus",
				);

				// 3. Open panel on mobile with slow "MOB_SLOW" -> widen >=1024px with EMPTY desktop -> switches to desktop, discards late mobile, AND closes empty desktop panel
				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.api.setMobileKeyword("MOB_SLOW");
				await h.api.search("MOB_SLOW", false);
				h.timers.flushAll();
				assert.equal(h.api.getSnapshot().isSearching, true);

				h.api.setDesktopKeyword("");
				h.setActiveElement(null);
				h.setMobileVisible(false);
				h.setDesktopVisible(true);
				h.winTarget.dispatch("resize");
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().activeInputMode, "desktop");
				assert.equal(h.api.getSnapshot().isSearching, false);
				assert.equal(h.api.getSnapshot().resultKeyword, "");
				assert.equal(
					h.panelClassList.contains("float-panel-closed"),
					true,
					"widening to desktop with empty desktop keyword must cleanly close the floating panel",
				);

				h.pendingSearches
					.get("MOB_SLOW")
					?.shift()
					?.resolve([
						makeResult("/posts/mob-slow/", "Late Mob", "<mark>MOB</mark>"),
					]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().result.length, 0);

				// 4. Widen >=1024px with NON-EMPTY desktop "DESK_KEEP" -> switches to desktop, queries "DESK_KEEP" and keeps panel open
				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.panelClassList.remove("float-panel-closed");
				h.api.setMobileKeyword("MOB_OLD");
				await h.api.search("MOB_OLD", false);
				h.timers.flushAll();

				h.api.setDesktopKeyword("DESK_KEEP");
				h.setActiveElement(null);
				h.setMobileVisible(false);
				h.setDesktopVisible(true);
				h.winTarget.dispatch("resize");

				h.pendingSearches
					.get("MOB_OLD")
					?.shift()
					?.resolve([
						makeResult("/posts/mob-old/", "Old Mob", "<mark>OLD</mark>"),
					]);
				h.pendingSearches
					.get("DESK_KEEP")
					?.shift()
					?.resolve([
						makeResult("/posts/desk-keep/", "Desk Keep", "<mark>KEEP</mark>"),
					]);
				await flushMicrotasks();

				assert.equal(h.api.getSnapshot().activeInputMode, "desktop");
				assert.equal(h.api.getSnapshot().resultKeyword, "DESK_KEEP");
				assert.equal(
					h.api.getSnapshot().visibleResults[0]?.url,
					"/posts/desk-keep/",
				);
				assert.equal(h.panelClassList.contains("float-panel-closed"), false);

				// 5. handleRetry() after mobile error + viewport widen >=1024px:
				// Even if activeInputMode stayed "mobile" (e.g. mobile had focus during widen before Retry click blurred it),
				// clicking Retry on desktop viewport switches to visible desktop entry and retries desktop keyword (NOT hidden mobile!)
				h.setDesktopVisible(false);
				h.setMobileVisible(true);
				h.setActiveElement(h.mobileEl);
				h.api.setMobileKeyword("FAIL_MOB");
				await h.api.search("FAIL_MOB", false);
				h.timers.flushAll();
				h.pendingSearches
					.get("FAIL_MOB")
					?.shift()
					?.reject(new Error("mob fail"));
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().searchError, true);
				assert.equal(h.api.getSnapshot().activeInputMode, "mobile");

				// Widen to desktop (>=1024px): mobile input hidden, desktop visible with "DESK_RETRY", user clicks Retry button (activeElement != mobileEl)
				h.api.setDesktopKeyword("DESK_RETRY");
				h.setMobileVisible(false);
				h.setDesktopVisible(true);
				h.setActiveElement(null);
				const queriedCountBeforeRetry = h.queried.length;
				h.api.handleRetry();

				assert.equal(h.api.getSnapshot().activeInputMode, "desktop");
				assert.deepEqual(h.queried.slice(queriedCountBeforeRetry), [
					"DESK_RETRY",
				]);

				h.pendingSearches
					.get("DESK_RETRY")
					?.shift()
					?.resolve([
						makeResult(
							"/posts/desk-retry/",
							"Desk Retry",
							"<mark>RETRY</mark>",
						),
					]);
				await flushMicrotasks();
				assert.equal(h.api.getSnapshot().searchError, false);
				assert.equal(h.api.getSnapshot().resultKeyword, "DESK_RETRY");
				assert.equal(
					h.api.getSnapshot().visibleResults[0]?.url,
					"/posts/desk-retry/",
				);
			} finally {
				h.cleanup();
				assert.equal(h.docTarget.totalListeners(), 0);
				assert.equal(h.panelTarget.totalListeners(), 0);
				assert.equal(h.winTarget.totalListeners(), 0);
			}
		}
	});

	it("P2-1: retry() with an empty active keyword clears prior hasPendingQueryAfterLoad so hasPendingQuery never lingers true", async () => {
		const doc = createFakeDocument();
		let attempt = 0;
		const retryGate = createDeferred<void>();
		const queried: string[] = [];

		const win: PagefindWindowLike = {
			__loadPagefind() {
				attempt += 1;
				if (attempt === 1) {
					return Promise.resolve().then(() => {
						doc.dispatch("pagefindloaderror");
					});
				}
				return retryGate.promise.then(() => {
					win.pagefind = {
						async search(query: string) {
							queried.push(query);
							return { results: [] };
						},
					};
					doc.dispatch("pagefindready");
				});
			},
		};

		const client = createPagefindClient({ isDev: false, win, doc });
		let keyword = "stale-before-empty-retry";
		const controller = createPagefindSearchController({
			client,
			getKeyword: () => keyword,
			onStateChange: () => {},
		});

		try {
			// Initial non-empty query fails to load -> hasPendingQuery is true
			controller.scheduleSearch(keyword);
			await flushMicrotasks();
			assert.equal(controller.getState().loadStatus, "error");
			assert.equal(controller.getState().hasPendingQuery, true);

			// Active keyword becomes empty before clicking Retry
			keyword = "";
			const retryPromise = controller.retry();
			assert.equal(
				controller.getState().hasPendingQuery,
				false,
				"P2-1: retry() with empty keyword must immediately clear hasPendingQueryAfterLoad",
			);
			assert.equal(controller.getState().isRetrying, true);

			retryGate.resolve();
			assert.equal(await retryPromise, "ready");
			await flushMicrotasks();
			assert.equal(controller.getState().hasPendingQuery, false);
			assert.equal(controller.getState().isRetrying, false);
			assert.deepEqual(queried, []);
		} finally {
			controller.dispose();
			client.dispose();
		}
	});
});
