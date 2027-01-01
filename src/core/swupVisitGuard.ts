export const SWUP_VISIT_ROLLBACK_EVENT = "lengxi:swup-visit-rollback";

export interface SwupVisitLike {
	from?: { url?: string; hash?: string };
	to?: { url?: string; hash?: string };
	done?: boolean;
}

export interface SwupPageDataLike {
	html?: unknown;
	url?: string;
}

export interface SwupPageLoadArgsLike {
	options?: unknown;
	page?: unknown;
	cache?: boolean;
}

export type VisitFailureOutcome =
	| "ignored-unowned"
	| "ignored-stale"
	| "cleaned-active";

export interface SwupVisitTracker {
	beginVisit: (visit: object) => number;
	isActiveVisit: (visit: unknown) => boolean;
	isOwnedVisit: (visit: unknown) => boolean;
	getCurrentVisitSeq: () => number;
	completeVisit: (visit?: unknown) => void;
	handleFailure: (
		visit: unknown,
		onCleanupActive: (visitSeq: number) => void,
	) => VisitFailureOutcome;
	guardPageLoad: <TPage extends SwupPageDataLike>(
		visit: SwupVisitLike | unknown,
		args: SwupPageLoadArgsLike,
		defaultHandler: (
			v: unknown,
			a: SwupPageLoadArgsLike,
		) => Promise<TPage | undefined> | TPage | undefined,
		fallbackFetch:
			| ((
					url: string,
					options?: unknown,
			  ) => Promise<TPage | undefined> | TPage | undefined)
			| null,
		onCleanupActive: (visitSeq: number) => void,
	) => Promise<TPage>;
	reset: () => void;
}

function isValidPageData<TPage extends SwupPageDataLike>(
	page: TPage | undefined | null,
): page is TPage {
	return Boolean(page && typeof page.html === "string");
}

/**
 * Swup 访问对象归属追踪器（纯核心，零 DOM 依赖，可独立单测）：
 * - 严格按 `visit` 对象身份区分“由用户触发的活动导航 visit”与“@swup/preload-plugin 悬停预取创建的临时 visit”；
 * - 失败的悬停预取绝不会触发活动导航清理或误释放任何模态锁/进度条；
 * - 旧访问 A 晚于新访问 B 失败时，绝不干扰新访问 B 的状态；
 * - 在 `page:load` 外层透传并守卫被预取插件 `.catch(() => {})` 吞错后返回 `undefined` 的边界，
 *   支持单次回退 `fetchPage` 自愈；真实失败时仅清理匹配活动 visit 的自有资源，绝不改写 Swup 内部 `navigating` 标志。
 */
export function createSwupVisitTracker(): SwupVisitTracker {
	let ownedVisits = new WeakSet<object>();
	let activeVisit: object | null = null;
	let visitSeq = 0;

	const isOwnedVisit = (visit: unknown): boolean =>
		Boolean(visit && typeof visit === "object" && ownedVisits.has(visit));

	const isActiveVisit = (visit: unknown): boolean =>
		Boolean(
			visit &&
				typeof visit === "object" &&
				visit === activeVisit &&
				ownedVisits.has(visit),
		);

	const handleFailure = (
		visit: unknown,
		onCleanupActive: (seq: number) => void,
	): VisitFailureOutcome => {
		if (!visit || typeof visit !== "object" || !ownedVisits.has(visit)) {
			return "ignored-unowned";
		}
		ownedVisits.delete(visit);
		if (visit !== activeVisit) {
			return "ignored-stale";
		}
		activeVisit = null;
		onCleanupActive(visitSeq);
		return "cleaned-active";
	};

	return {
		beginVisit(visit: object): number {
			ownedVisits.add(visit);
			activeVisit = visit;
			visitSeq += 1;
			return visitSeq;
		},

		isActiveVisit,
		isOwnedVisit,

		getCurrentVisitSeq(): number {
			return visitSeq;
		},

		completeVisit(visit?: unknown): void {
			if (!visit) {
				activeVisit = null;
				return;
			}
			if (typeof visit === "object") {
				ownedVisits.delete(visit);
				if (visit === activeVisit) {
					activeVisit = null;
				}
			}
		},

		handleFailure,

		async guardPageLoad<TPage extends SwupPageDataLike>(
			visit: SwupVisitLike | unknown,
			args: SwupPageLoadArgsLike,
			defaultHandler: (
				v: unknown,
				a: SwupPageLoadArgsLike,
			) => Promise<TPage | undefined> | TPage | undefined,
			fallbackFetch:
				| ((
						url: string,
						options?: unknown,
				  ) => Promise<TPage | undefined> | TPage | undefined)
				| null,
			onCleanupActive: (seq: number) => void,
		): Promise<TPage> {
			const visitObj = visit as SwupVisitLike | null | undefined;
			const targetUrl = visitObj?.to?.url || "";
			try {
				const primary = await defaultHandler(visit, args);
				if (isValidPageData(primary)) {
					return primary;
				}
				if (visitObj?.done) {
					handleFailure(visit, onCleanupActive);
					return { url: targetUrl, html: "" } as TPage;
				}
				if (targetUrl && fallbackFetch) {
					const baseOpts =
						args?.options && typeof args.options === "object"
							? (args.options as Record<string, unknown>)
							: {};
					const recovered = await fallbackFetch(targetUrl, {
						...baseOpts,
						visit,
					});
					if (isValidPageData(recovered)) {
						if (args && typeof args === "object") {
							args.page = recovered;
							args.cache = false;
						}
						return recovered;
					}
				}
				if (visitObj?.done) {
					handleFailure(visit, onCleanupActive);
					return { url: targetUrl, html: "" } as TPage;
				}
				throw new Error("Swup page:load resolved empty or invalid PageData");
			} catch (err) {
				handleFailure(visit, onCleanupActive);
				// 已中止的旧访问绝不能向 Swup 抛出非 aborted 异常，否则 navigate.ts 会执行 history.back() + location.assign() 劫持新导航
				if (visitObj?.done) {
					return { url: targetUrl, html: "" } as TPage;
				}
				throw err;
			}
		},

		reset(): void {
			ownedVisits = new WeakSet<object>();
			activeVisit = null;
			visitSeq = 0;
		},
	};
}
