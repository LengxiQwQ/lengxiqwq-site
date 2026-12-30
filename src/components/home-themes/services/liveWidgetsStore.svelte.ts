import type { CommentConfig } from "@/types/commentConfig";
import { getWorkerApiUrl } from "@/utils/api-config";
import {
	fetchRecentComments,
	type RecentCommentEntry,
} from "@/utils/recent-comments-adapter";

const STATS_CACHE_KEY = "lengxi-receipt-today-stats";
const STATS_CACHE_TTL = 5 * 60 * 1000;
const COMMENTS_CACHE_TTL = 3 * 60 * 1000;

export interface LiveWidgetsState {
	todayVisitors: number | null;
	todayPageviews: number | null;
	visitorsLoading: boolean;
	comments: RecentCommentEntry[];
	commentsLoading: boolean;
	commentsError: boolean;
}

/**
 * 全会话单例动态部件缓存（Waline 最新评论 + Worker 今日访客）
 * 彻底杜绝切主题或 Swup 切页时重复请求外部 API。
 */
export const liveWidgetsState: LiveWidgetsState = $state<LiveWidgetsState>({
	todayVisitors: null,
	todayPageviews: null,
	visitorsLoading: true,
	comments: [],
	commentsLoading: true,
	commentsError: false,
});

let visitorsFetchedAt = 0;
let visitorsInflight: Promise<void> | null = null;
let commentsFetchedAt = 0;
let commentsInflight: Promise<void> | null = null;

export function ensureVisitorStatsLoaded(): void {
	if (typeof window === "undefined") return;
	if (
		visitorsFetchedAt > 0 &&
		Date.now() - visitorsFetchedAt < STATS_CACHE_TTL
	) {
		liveWidgetsState.visitorsLoading = false;
		return;
	}

	// 优先读取 sessionStorage 短期缓存
	try {
		const cachedRaw = sessionStorage.getItem(STATS_CACHE_KEY);
		if (cachedRaw) {
			const cached = JSON.parse(cachedRaw) as {
				uv?: number;
				pv?: number;
				ts?: number;
			};
			if (
				typeof cached.uv === "number" &&
				typeof cached.ts === "number" &&
				Date.now() - cached.ts < STATS_CACHE_TTL
			) {
				liveWidgetsState.todayVisitors = cached.uv;
				liveWidgetsState.todayPageviews =
					typeof cached.pv === "number" ? cached.pv : null;
				liveWidgetsState.visitorsLoading = false;
				visitorsFetchedAt = cached.ts;
				return;
			}
		}
	} catch {}

	if (visitorsInflight) return;

	liveWidgetsState.visitorsLoading = true;
	const workerApiUrl = getWorkerApiUrl();
	visitorsInflight = fetch(`${workerApiUrl}/api/stats/summary`, {
		signal: AbortSignal.timeout(5500),
	})
		.then((res) => (res.ok ? res.json() : null))
		.then((json) => {
			if (!json) return;
			const d = json.data || json;
			let uv: number | null = null;
			let pv: number | null = null;
			if (typeof d.last24hUv === "number") {
				uv = d.last24hUv;
				pv = typeof d.last24hPv === "number" ? d.last24hPv : null;
			} else if (typeof d.today?.uv === "number") {
				uv = d.today.uv;
				pv = typeof d.today.pv === "number" ? d.today.pv : null;
			} else if (Array.isArray(d.chart) && d.chart.length > 0) {
				const latest = d.chart[d.chart.length - 1];
				if (typeof latest?.uv === "number") uv = latest.uv;
				if (typeof latest?.pv === "number") pv = latest.pv;
			} else if (typeof d.uv === "number") {
				uv = d.uv;
				pv = typeof d.pv === "number" ? d.pv : null;
			}
			if (uv !== null) {
				liveWidgetsState.todayVisitors = uv;
				liveWidgetsState.todayPageviews = pv;
				visitorsFetchedAt = Date.now();
				try {
					sessionStorage.setItem(
						STATS_CACHE_KEY,
						JSON.stringify({ uv, pv, ts: visitorsFetchedAt }),
					);
				} catch {}
			}
		})
		.catch(() => {})
		.finally(() => {
			liveWidgetsState.visitorsLoading = false;
			visitorsInflight = null;
		});
}

export function ensureRecentCommentsLoaded(
	commentConfig: CommentConfig,
	authorName?: string,
	force = false,
): void {
	if (typeof window === "undefined") return;
	if (
		!force &&
		commentsFetchedAt > 0 &&
		Date.now() - commentsFetchedAt < COMMENTS_CACHE_TTL
	) {
		liveWidgetsState.commentsLoading = false;
		return;
	}
	if (commentsInflight) return;

	liveWidgetsState.commentsLoading = true;
	liveWidgetsState.commentsError = false;

	commentsInflight = fetchRecentComments(commentConfig, 4, authorName, true)
		.then((list) => {
			liveWidgetsState.comments = list;
			liveWidgetsState.commentsError = false;
			commentsFetchedAt = Date.now();
		})
		.catch(() => {
			liveWidgetsState.commentsError = true;
		})
		.finally(() => {
			liveWidgetsState.commentsLoading = false;
			commentsInflight = null;
		});
}
