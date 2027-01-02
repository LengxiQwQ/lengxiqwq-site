import type { SearchResult } from "@/global";

export type PagefindLoadStatus = "idle" | "loading" | "ready" | "error";

export interface PagefindSearchResultItem {
	data: () => Promise<SearchResult>;
}

export interface PagefindSearchResponse {
	results: PagefindSearchResultItem[];
}

export interface PagefindInstance {
	search: (query: string) => Promise<PagefindSearchResponse>;
}

export interface PagefindWindowLike {
	pagefind?: PagefindInstance;
	__loadPagefind?: () => Promise<void> | void;
	__pagefindLoadPromise?: Promise<void>;
	__pagefindLoading?: Promise<void>;
}

export interface PagefindEventTargetLike {
	addEventListener: (
		type: string,
		listener: EventListenerOrEventListenerObject,
	) => void;
	removeEventListener: (
		type: string,
		listener: EventListenerOrEventListenerObject,
	) => void;
}

export interface PagefindClientEnvironment {
	isDev?: boolean;
	win?: PagefindWindowLike | null;
	doc?: PagefindEventTargetLike | null;
}

export type PagefindStatusListener = (status: PagefindLoadStatus) => void;

export interface PagefindClient {
	getStatus: () => PagefindLoadStatus;
	isReady: () => boolean;
	ensureLoaded: () => Promise<PagefindLoadStatus>;
	retry: () => Promise<PagefindLoadStatus>;
	subscribe: (listener: PagefindStatusListener) => () => void;
	search: (query: string) => Promise<SearchResult[]>;
	dispose: () => void;
}

export interface PagefindSearchSnapshot {
	loadStatus: PagefindLoadStatus;
	isSearching: boolean;
	hasPendingQuery: boolean;
	isRetrying: boolean;
	results: SearchResult[];
	resultKeyword: string;
	searchError: boolean;
}

export interface SearchPanelVisibilityInput {
	isDesktop: boolean;
	hasKeyword: boolean;
	loadStatus: PagefindLoadStatus;
	isSearching: boolean;
	searchError: boolean;
	isRetrying: boolean;
	hasPendingQuery: boolean;
	panelOpen: boolean;
	inputFocused: boolean;
	userInitiated: boolean;
}

export type SearchPanelVisibilityDecision = "open" | "close" | "keep";

export function isSearchPanelInteractionActive(
	input: Pick<
		SearchPanelVisibilityInput,
		| "panelOpen"
		| "inputFocused"
		| "isRetrying"
		| "isSearching"
		| "hasPendingQuery"
		| "userInitiated"
	>,
): boolean {
	return Boolean(
		input.userInitiated ||
			input.panelOpen ||
			input.inputFocused ||
			input.isRetrying ||
			input.isSearching ||
			input.hasPendingQuery,
	);
}

export function resolveSearchPanelVisibility(
	input: SearchPanelVisibilityInput,
): SearchPanelVisibilityDecision {
	const active = isSearchPanelInteractionActive(input);

	// 显式重试加载中必须保持面板展开，避免桌面空输入点击重试时同步自闭
	if (input.isRetrying && input.loadStatus === "loading") {
		return "open";
	}

	// 加载失败或查询异常仅在真实活跃交互态下才允许展开/维持面板
	if (input.loadStatus === "error" || input.searchError) {
		return active ? "open" : "keep";
	}

	// 存在关键词且交互活跃时，加载/查询/就绪态展开面板
	if (
		input.hasKeyword &&
		active &&
		(input.isSearching ||
			input.loadStatus === "loading" ||
			input.loadStatus === "ready")
	) {
		return "open";
	}

	// 桌面端空输入且非重试/非错误态时收起面板
	if (input.isDesktop && !input.hasKeyword) {
		return "close";
	}

	return "keep";
}

export interface PagefindSearchControllerOptions {
	client: PagefindClient;
	getKeyword: () => string;
	getActiveSource?: () => string;
	executeSearch?: (keyword: string) => Promise<SearchResult[]>;
	debounceMs?: number;
	onStateChange: (state: PagefindSearchSnapshot) => void;
	setTimeoutFn?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
	clearTimeoutFn?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface PagefindSearchController {
	getState: () => PagefindSearchSnapshot;
	requestLoad: () => Promise<PagefindLoadStatus>;
	retry: () => Promise<PagefindLoadStatus>;
	scheduleSearch: (keyword?: string) => void;
	runSearchNow: (keyword?: string) => Promise<void>;
	syncCurrentKeyword: () => Promise<void>;
	cancelPending: () => void;
	reset: () => void;
	dispose: () => void;
}

const SHARED_CLIENT_KEY = Symbol.for("lengxi.pagefindClient.v1");

function detectDefaultIsDev(): boolean {
	try {
		return Boolean(import.meta.env?.DEV);
	} catch {
		return false;
	}
}

export function isPagefindInstanceReady(
	win: PagefindWindowLike | null | undefined,
): boolean {
	return Boolean(win?.pagefind && typeof win.pagefind.search === "function");
}

export function createPagefindClient(
	env?: PagefindClientEnvironment,
): PagefindClient {
	const isDev = env?.isDev !== undefined ? env.isDev : detectDefaultIsDev();
	const win: PagefindWindowLike | null =
		env && "win" in env
			? (env.win ?? null)
			: typeof window !== "undefined"
				? (window as unknown as PagefindWindowLike)
				: null;
	const doc: PagefindEventTargetLike | null =
		env && "doc" in env
			? (env.doc ?? null)
			: typeof document !== "undefined"
				? document
				: null;

	let status: PagefindLoadStatus =
		isDev || isPagefindInstanceReady(win) ? "ready" : "idle";
	let inflightLoad: Promise<PagefindLoadStatus> | null = null;
	let loadSeq = 0;
	let disposed = false;
	let domListening = false;
	const listeners = new Set<PagefindStatusListener>();

	const notifyListeners = (): void => {
		for (const listener of Array.from(listeners)) {
			listener(status);
		}
	};

	const setStatus = (next: PagefindLoadStatus): void => {
		if (disposed || status === next) return;
		status = next;
		notifyListeners();
	};

	const handleReadyEvent = (): void => {
		if (disposed) return;
		if (!isDev && !isPagefindInstanceReady(win)) return;
		inflightLoad = null;
		loadSeq += 1;
		setStatus("ready");
	};

	const handleErrorEvent = (): void => {
		if (disposed || isDev) return;
		if (isPagefindInstanceReady(win)) {
			inflightLoad = null;
			loadSeq += 1;
			setStatus("ready");
			return;
		}
		inflightLoad = null;
		loadSeq += 1;
		setStatus("error");
	};

	const attachDomListeners = (): void => {
		if (domListening || disposed || isDev || !doc) return;
		doc.addEventListener("pagefindready", handleReadyEvent);
		doc.addEventListener("pagefindloaderror", handleErrorEvent);
		domListening = true;
	};

	const detachDomListeners = (): void => {
		if (!domListening || !doc) return;
		doc.removeEventListener("pagefindready", handleReadyEvent);
		doc.removeEventListener("pagefindloaderror", handleErrorEvent);
		domListening = false;
	};

	const isReady = (): boolean => isDev || isPagefindInstanceReady(win);

	const getStatus = (): PagefindLoadStatus => {
		if (isReady()) {
			return "ready";
		}
		return status;
	};

	const ensureLoaded = (): Promise<PagefindLoadStatus> => {
		if (disposed) {
			return Promise.resolve(status);
		}
		if (isDev || isPagefindInstanceReady(win)) {
			inflightLoad = null;
			setStatus("ready");
			return Promise.resolve("ready");
		}
		if (inflightLoad) {
			return inflightLoad;
		}

		const hasLoader = typeof win?.__loadPagefind === "function";
		const existingPromise =
			win?.__pagefindLoadPromise ?? win?.__pagefindLoading;
		if (!hasLoader && !existingPromise) {
			setStatus("error");
			return Promise.resolve("error");
		}

		const runSeq = ++loadSeq;
		setStatus("loading");

		let settled = false;
		let currentPromise: Promise<PagefindLoadStatus> | null = null;
		const promise = (async (): Promise<PagefindLoadStatus> => {
			try {
				const rawPromise = hasLoader
					? win?.__loadPagefind?.()
					: existingPromise;
				await rawPromise;
			} catch {
				// Final status is determined strictly by actual Pagefind readiness below.
			} finally {
				settled = true;
				if (currentPromise && inflightLoad === currentPromise) {
					inflightLoad = null;
				}
			}
			if (disposed) {
				return status;
			}
			if (runSeq !== loadSeq) {
				return getStatus();
			}
			const nextStatus: PagefindLoadStatus = isPagefindInstanceReady(win)
				? "ready"
				: "error";
			setStatus(nextStatus);
			return nextStatus;
		})();
		currentPromise = promise;

		if (!settled && inflightLoad === null && runSeq === loadSeq) {
			inflightLoad = promise;
		}
		return promise;
	};

	const retry = (): Promise<PagefindLoadStatus> => ensureLoaded();

	const subscribe = (listener: PagefindStatusListener): (() => void) => {
		if (disposed) {
			return (): void => {};
		}
		listeners.add(listener);
		if (listeners.size === 1) {
			attachDomListeners();
		}
		let active = true;
		return (): void => {
			if (!active) return;
			active = false;
			listeners.delete(listener);
			if (listeners.size === 0) {
				detachDomListeners();
			}
		};
	};

	const search = async (query: string): Promise<SearchResult[]> => {
		if (!query.trim()) return [];
		if (isDev) return [];
		if (!isPagefindInstanceReady(win) || !win?.pagefind) {
			throw new Error("Pagefind is not ready");
		}
		const response = await win.pagefind.search(query);
		return Promise.all(response.results.map((item) => item.data()));
	};

	const dispose = (): void => {
		if (disposed) return;
		disposed = true;
		loadSeq += 1;
		inflightLoad = null;
		listeners.clear();
		detachDomListeners();
	};

	return {
		getStatus,
		isReady,
		ensureLoaded,
		retry,
		subscribe,
		search,
		dispose,
	};
}

export function getSharedPagefindClient(): PagefindClient {
	if (typeof window === "undefined") {
		return createPagefindClient({
			isDev: detectDefaultIsDev(),
			win: null,
			doc: null,
		});
	}
	const holder = globalThis as Record<symbol, PagefindClient | undefined>;
	const existing = holder[SHARED_CLIENT_KEY];
	if (existing) {
		return existing;
	}
	const created = createPagefindClient();
	holder[SHARED_CLIENT_KEY] = created;
	return created;
}

export function createPagefindSearchController(
	options: PagefindSearchControllerOptions,
): PagefindSearchController {
	const {
		client,
		getKeyword,
		getActiveSource = (): string => "default",
		executeSearch = (query: string): Promise<SearchResult[]> =>
			client.search(query),
		debounceMs = 300,
		onStateChange,
		setTimeoutFn = (
			fn: () => void,
			ms: number,
		): ReturnType<typeof setTimeout> => setTimeout(fn, ms),
		clearTimeoutFn = (id: ReturnType<typeof setTimeout>): void =>
			clearTimeout(id),
	} = options;

	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let searchRequestId = 0;
	let retrySeq = 0;
	let inflightKeyword: string | null = null;
	let inflightSource: string | null = null;
	let pendingDebounceKeyword: string | null = null;
	let pendingDebounceSource: string | null = null;
	let hasPendingQueryAfterLoad = false;
	let pendingLoadKeyword: string | null = null;
	let pendingLoadSource: string | null = null;
	let isRetryingState = false;
	let disposed = false;

	let state: PagefindSearchSnapshot = {
		loadStatus: client.getStatus(),
		isSearching: false,
		hasPendingQuery: false,
		isRetrying: false,
		results: [],
		resultKeyword: "",
		searchError: false,
	};

	const emitState = (): void => {
		if (disposed) return;
		onStateChange({
			loadStatus: state.loadStatus,
			isSearching: state.isSearching,
			hasPendingQuery: hasPendingQueryAfterLoad,
			isRetrying: isRetryingState,
			results: state.results,
			resultKeyword: state.resultKeyword,
			searchError: state.searchError,
		});
	};

	const updateState = (patch: Partial<PagefindSearchSnapshot>): void => {
		state = {
			...state,
			...patch,
			hasPendingQuery: hasPendingQueryAfterLoad,
			isRetrying: isRetryingState,
		};
		emitState();
	};

	const clearDebounce = (): void => {
		if (debounceTimer !== null) {
			clearTimeoutFn(debounceTimer);
			debounceTimer = null;
		}
		pendingDebounceKeyword = null;
		pendingDebounceSource = null;
	};

	const clearInflight = (): void => {
		inflightKeyword = null;
		inflightSource = null;
	};

	const clearPendingLoad = (): void => {
		hasPendingQueryAfterLoad = false;
		pendingLoadKeyword = null;
		pendingLoadSource = null;
	};

	const executeQuery = async (keyword: string): Promise<void> => {
		if (disposed) return;
		const trimmed = keyword.trim();
		const executedSource = getActiveSource();
		if (!trimmed) {
			clearDebounce();
			clearInflight();
			clearPendingLoad();
			searchRequestId += 1;
			updateState({
				loadStatus: client.getStatus(),
				isSearching: false,
				results: [],
				resultKeyword: "",
				searchError: false,
			});
			return;
		}

		if (!client.isReady()) {
			clearDebounce();
			clearInflight();
			hasPendingQueryAfterLoad = true;
			pendingLoadKeyword = trimmed;
			pendingLoadSource = executedSource;
			searchRequestId += 1;
			const beforeStatus = client.getStatus();
			state = {
				...state,
				loadStatus: beforeStatus,
				isSearching: false,
				searchError: false,
			};
			if (beforeStatus === "idle" || beforeStatus === "error") {
				void client.ensureLoaded();
				if (client.getStatus() === beforeStatus) {
					emitState();
				}
			} else {
				emitState();
			}
			return;
		}

		clearDebounce();
		clearPendingLoad();
		if (state.loadStatus !== "ready") {
			void client.ensureLoaded();
		}
		const requestId = ++searchRequestId;
		inflightKeyword = trimmed;
		inflightSource = executedSource;
		updateState({
			loadStatus: "ready",
			isSearching: true,
			searchError: false,
		});

		try {
			const searchResults = await executeSearch(keyword);
			if (disposed || requestId !== searchRequestId) return;
			clearInflight();
			if (
				getKeyword().trim() !== trimmed ||
				getActiveSource() !== executedSource
			) {
				if (state.isSearching) {
					updateState({ isSearching: false });
				}
				return;
			}
			updateState({
				loadStatus: "ready",
				isSearching: false,
				results: searchResults,
				resultKeyword: trimmed,
				searchError: false,
			});
		} catch (error) {
			if (disposed || requestId !== searchRequestId) return;
			clearInflight();
			if (
				getKeyword().trim() !== trimmed ||
				getActiveSource() !== executedSource
			) {
				if (state.isSearching) {
					updateState({ isSearching: false });
				}
				return;
			}
			console.error("Search error:", error);
			updateState({
				loadStatus: client.getStatus(),
				isSearching: false,
				results: [],
				resultKeyword: "",
				searchError: true,
			});
		}
	};

	const unsubscribe = client.subscribe((nextStatus: PagefindLoadStatus) => {
		if (disposed) return;
		if (nextStatus === "ready") {
			const latest = getKeyword();
			const latestTrimmed = latest.trim();
			const latestSource = getActiveSource();
			const shouldExecutePending =
				hasPendingQueryAfterLoad &&
				Boolean(latestTrimmed) &&
				(pendingLoadSource === null || pendingLoadSource === latestSource);
			clearPendingLoad();
			if (shouldExecutePending) {
				void executeQuery(latest);
				return;
			}
			updateState({
				loadStatus: "ready",
				searchError: false,
			});
			return;
		}
		if (nextStatus === "error") {
			clearDebounce();
			clearInflight();
			searchRequestId += 1;
			updateState({
				loadStatus: "error",
				isSearching: false,
				results: [],
				resultKeyword: "",
			});
			return;
		}
		updateState({
			loadStatus: nextStatus,
			searchError: false,
		});
	});

	const requestLoad = async (): Promise<PagefindLoadStatus> => {
		if (disposed) return state.loadStatus;
		const status = await client.ensureLoaded();
		if (disposed) return state.loadStatus;
		if (status !== state.loadStatus) {
			updateState({
				loadStatus: status,
				...(status === "error"
					? { isSearching: false, results: [], resultKeyword: "" }
					: {}),
			});
		}
		return status;
	};

	const retry = async (): Promise<PagefindLoadStatus> => {
		if (disposed) return state.loadStatus;
		const currentRetrySeq = ++retrySeq;
		isRetryingState = true;
		const latest = getKeyword();
		const retrySource = getActiveSource();
		try {
			if (client.isReady()) {
				clearPendingLoad();
				if (state.loadStatus !== "ready") {
					void client.ensureLoaded();
				}
				updateState({
					loadStatus: "ready",
					searchError: false,
					isRetrying: true,
				});
				if (latest.trim()) {
					await executeQuery(latest);
				} else {
					updateState({
						loadStatus: "ready",
						isSearching: false,
						searchError: false,
						isRetrying: true,
					});
				}
				return "ready";
			}
			if (latest.trim()) {
				hasPendingQueryAfterLoad = true;
				pendingLoadKeyword = latest.trim();
				pendingLoadSource = retrySource;
			} else {
				clearPendingLoad();
			}
			updateState({
				searchError: false,
				isRetrying: true,
			});
			const status = await client.retry();
			if (disposed || retrySeq !== currentRetrySeq) {
				return state.loadStatus;
			}
			if (status === "ready" && hasPendingQueryAfterLoad) {
				const refreshed = getKeyword();
				const refreshedTrimmed = refreshed.trim();
				const refreshedSource = getActiveSource();
				const canExecute =
					Boolean(refreshedTrimmed) &&
					(pendingLoadSource === null || pendingLoadSource === refreshedSource);
				clearPendingLoad();
				if (canExecute) {
					await executeQuery(refreshed);
				}
			} else if (status !== state.loadStatus) {
				updateState({
					loadStatus: status,
					...(status === "error"
						? { isSearching: false, results: [], resultKeyword: "" }
						: {}),
				});
			}
			return status;
		} finally {
			if (!disposed && retrySeq === currentRetrySeq && isRetryingState) {
				isRetryingState = false;
				updateState({ isRetrying: false });
			}
		}
	};

	const scheduleSearch = (explicitKeyword?: string): void => {
		if (disposed) return;
		const keyword =
			explicitKeyword !== undefined ? explicitKeyword : getKeyword();
		const trimmed = keyword.trim();
		const scheduledSource = getActiveSource();
		if (!trimmed) {
			clearDebounce();
			clearInflight();
			clearPendingLoad();
			searchRequestId += 1;
			updateState({
				loadStatus: client.getStatus(),
				isSearching: false,
				results: [],
				resultKeyword: "",
				searchError: false,
			});
			return;
		}

		if (!client.isReady()) {
			clearDebounce();
			clearInflight();
			hasPendingQueryAfterLoad = true;
			pendingLoadKeyword = trimmed;
			pendingLoadSource = scheduledSource;
			searchRequestId += 1;
			const beforeStatus = client.getStatus();
			state = {
				...state,
				loadStatus: beforeStatus,
				isSearching: false,
				searchError: false,
			};
			if (beforeStatus === "idle" || beforeStatus === "error") {
				void client.ensureLoaded();
				if (client.getStatus() === beforeStatus) {
					emitState();
				}
			} else {
				emitState();
			}
			return;
		}

		clearDebounce();
		clearInflight();
		clearPendingLoad();
		if (state.loadStatus !== "ready") {
			void client.ensureLoaded();
		}
		const requestId = ++searchRequestId;
		pendingDebounceKeyword = trimmed;
		pendingDebounceSource = scheduledSource;
		updateState({
			loadStatus: "ready",
			isSearching: true,
			searchError: false,
		});

		debounceTimer = setTimeoutFn(() => {
			debounceTimer = null;
			pendingDebounceKeyword = null;
			pendingDebounceSource = null;
			if (disposed || requestId !== searchRequestId) return;
			const latestKeyword = getKeyword();
			const latestTrimmed = latestKeyword.trim();
			const latestSource = getActiveSource();
			if (latestSource !== scheduledSource) {
				clearInflight();
				if (state.isSearching) {
					updateState({ isSearching: false });
				}
				return;
			}
			if (!latestTrimmed) {
				clearInflight();
				updateState({
					loadStatus: client.getStatus(),
					isSearching: false,
					results: [],
					resultKeyword: "",
					searchError: false,
				});
				return;
			}
			inflightKeyword = latestTrimmed;
			inflightSource = latestSource;
			void (async () => {
				try {
					const searchResults = await executeSearch(latestKeyword);
					if (disposed || requestId !== searchRequestId) return;
					clearInflight();
					if (
						getKeyword().trim() !== latestTrimmed ||
						getActiveSource() !== latestSource
					) {
						if (state.isSearching) {
							updateState({ isSearching: false });
						}
						return;
					}
					updateState({
						loadStatus: "ready",
						isSearching: false,
						results: searchResults,
						resultKeyword: latestTrimmed,
						searchError: false,
					});
				} catch (error) {
					if (disposed || requestId !== searchRequestId) return;
					clearInflight();
					if (
						getKeyword().trim() !== latestTrimmed ||
						getActiveSource() !== latestSource
					) {
						if (state.isSearching) {
							updateState({ isSearching: false });
						}
						return;
					}
					console.error("Search error:", error);
					updateState({
						loadStatus: client.getStatus(),
						isSearching: false,
						results: [],
						resultKeyword: "",
						searchError: true,
					});
				}
			})();
		}, debounceMs);
	};

	const runSearchNow = async (explicitKeyword?: string): Promise<void> => {
		const keyword =
			explicitKeyword !== undefined ? explicitKeyword : getKeyword();
		await executeQuery(keyword);
	};

	const syncCurrentKeyword = async (): Promise<void> => {
		if (disposed) return;
		const rawKeyword = getKeyword();
		const trimmed = rawKeyword.trim();
		const activeSource = getActiveSource();

		if (!trimmed) {
			const hasStaleActivity =
				debounceTimer !== null ||
				pendingDebounceKeyword !== null ||
				pendingDebounceSource !== null ||
				inflightKeyword !== null ||
				inflightSource !== null ||
				hasPendingQueryAfterLoad ||
				state.isSearching ||
				state.searchError ||
				state.results.length > 0 ||
				state.resultKeyword !== "";
			if (hasStaleActivity) {
				clearDebounce();
				clearInflight();
				clearPendingLoad();
				searchRequestId += 1;
				updateState({
					loadStatus: client.getStatus(),
					isSearching: false,
					results: [],
					resultKeyword: "",
					searchError: false,
				});
			}
			return;
		}

		if (
			client.isReady() &&
			state.loadStatus === "ready" &&
			!state.searchError
		) {
			const hasForeignPending =
				(pendingDebounceKeyword !== null &&
					(pendingDebounceKeyword !== trimmed ||
						pendingDebounceSource !== activeSource)) ||
				(inflightKeyword !== null &&
					(inflightKeyword !== trimmed || inflightSource !== activeSource));

			if (state.resultKeyword === trimmed) {
				if (hasForeignPending || state.isSearching) {
					clearDebounce();
					clearInflight();
					clearPendingLoad();
					searchRequestId += 1;
					updateState({
						isSearching: false,
						searchError: false,
					});
				}
				return;
			}

			if (
				(inflightKeyword === trimmed && inflightSource === activeSource) ||
				(pendingDebounceKeyword === trimmed &&
					pendingDebounceSource === activeSource)
			) {
				return;
			}

			if (
				hasForeignPending ||
				debounceTimer !== null ||
				inflightKeyword !== null
			) {
				clearDebounce();
				clearInflight();
				searchRequestId += 1;
			}
			await executeQuery(rawKeyword);
			return;
		}

		// D-7：未就绪态且已挂载待载查询时，归属与词一致则仅确保加载启动，不无意义递增 searchRequestId；
		// 若未就绪期间切换了入口或关键词，则刷新待载归属并废止旧序号
		if (!client.isReady() && hasPendingQueryAfterLoad) {
			const samePendingOwnership =
				pendingLoadKeyword === trimmed && pendingLoadSource === activeSource;
			if (!samePendingOwnership) {
				clearDebounce();
				clearInflight();
				pendingLoadKeyword = trimmed;
				pendingLoadSource = activeSource;
				searchRequestId += 1;
			}
			const beforeStatus = client.getStatus();
			if (beforeStatus === "idle" || beforeStatus === "error") {
				state = {
					...state,
					loadStatus: beforeStatus,
					isSearching: false,
					searchError: false,
				};
				const loadPromise = client.ensureLoaded();
				if (client.getStatus() === beforeStatus) {
					emitState();
				}
				await loadPromise;
			} else if (state.loadStatus !== beforeStatus || state.searchError) {
				updateState({
					loadStatus: beforeStatus,
					isSearching: false,
					searchError: false,
				});
			}
			return;
		}

		await executeQuery(rawKeyword);
	};

	const cancelPending = (): void => {
		clearDebounce();
		clearInflight();
		const hadPending = hasPendingQueryAfterLoad;
		const wasRetrying = isRetryingState;
		clearPendingLoad();
		isRetryingState = false;
		retrySeq += 1;
		searchRequestId += 1;
		if (!disposed && (state.isSearching || hadPending || wasRetrying)) {
			updateState({
				isSearching: false,
				hasPendingQuery: false,
				isRetrying: false,
			});
		}
	};

	const reset = (): void => {
		clearDebounce();
		clearInflight();
		clearPendingLoad();
		isRetryingState = false;
		retrySeq += 1;
		searchRequestId += 1;
		if (!disposed) {
			updateState({
				loadStatus: client.getStatus(),
				isSearching: false,
				hasPendingQuery: false,
				isRetrying: false,
				results: [],
				resultKeyword: "",
				searchError: false,
			});
		}
	};

	const dispose = (): void => {
		if (disposed) return;
		disposed = true;
		clearDebounce();
		clearInflight();
		clearPendingLoad();
		isRetryingState = false;
		retrySeq += 1;
		searchRequestId += 1;
		unsubscribe();
	};

	return {
		getState: (): PagefindSearchSnapshot => ({
			...state,
			hasPendingQuery: hasPendingQueryAfterLoad,
			isRetrying: isRetryingState,
		}),
		requestLoad,
		retry,
		scheduleSearch,
		runSearchNow,
		syncCurrentKeyword,
		cancelPending,
		reset,
		dispose,
	};
}
