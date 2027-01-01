import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { compile } from "svelte/compiler";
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
		let latestSnap: PagefindSearchSnapshot | null = null;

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
});
