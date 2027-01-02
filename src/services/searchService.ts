import type { SitePostSummary, SiteProject } from "@/themes/contracts";

export interface RemotePostMetaItem {
	id: string;
	title: string;
	description?: string;
	publishedDate?: string;
	published?: number;
	category?: string;
	tags?: string[];
	password?: boolean;
	image?: string;
	url: string;
}

export interface QuickRouteEntry {
	title: string;
	desc: string;
	url: string;
	kind: string;
}

export interface SiteSearchResultItem {
	id: string;
	title: string;
	desc: string;
	url: string;
	kind: string;
	meta?: string;
}

export const SITE_SEARCH_QUICK_ROUTES: readonly QuickRouteEntry[] = [
	{
		title: "互联茶室与点歌台",
		desc: "站内实时闲聊 + Matrix 跨站互联大厅",
		url: "/chat/",
		kind: "页面",
	},
	{
		title: "全部自制项目",
		desc: "Live Photo Box、Playlist Out 与桌面小工具",
		url: "/projects/",
		kind: "页面",
	},
	{
		title: "日常碎碎念",
		desc: "杂货铺的碎片日常与照片打卡",
		url: "/dynamic/",
		kind: "页面",
	},
	{
		title: "旅途相册",
		desc: "布城、巴厘岛、滇池与毛孩子相册",
		url: "/gallery/",
		kind: "页面",
	},
	{
		title: "友情链接",
		desc: "常去串门的宝藏独立博客友邻",
		url: "/friends/",
		kind: "页面",
	},
	{
		title: "留言板",
		desc: "欢迎给冷汐的杂货铺留下一句脚印",
		url: "/guestbook/",
		kind: "页面",
	},
] as const;

let cachedRemotePosts: SitePostSummary[] | null = null;
let inflightRemotePosts: Promise<SitePostSummary[]> | null = null;
const remotePostsFetchGuard: StaleRequestGuard = createStaleRequestGuard();

export function getCachedPostSearchIndex(): SitePostSummary[] | null {
	return cachedRemotePosts;
}

export function clearPostSearchIndexCache(): void {
	remotePostsFetchGuard.invalidate();
	cachedRemotePosts = null;
	inflightRemotePosts = null;
}

/** 公共文章元数据索引拉取器（跨组件共享单例缓存 + 并发去重 + 超时保护 + 过期序号守卫） */
export async function fetchPostSearchIndex(
	forceRetry = false,
): Promise<SitePostSummary[]> {
	if (!forceRetry && cachedRemotePosts) return cachedRemotePosts;
	if (!forceRetry && inflightRemotePosts) return inflightRemotePosts;

	const fetchToken = remotePostsFetchGuard.nextToken();
	const req = fetch("/api/allPostMeta.json", {
		signal: AbortSignal.timeout(6000),
	})
		.then((res) => {
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.json() as Promise<RemotePostMetaItem[]>;
		})
		.then((list) => {
			const mapped: SitePostSummary[] = (Array.isArray(list) ? list : []).map(
				(item) => ({
					id: item.id,
					title: item.title || "",
					description: item.description || "",
					url: item.url || "/",
					published: item.publishedDate || "",
					publishedTs: typeof item.published === "number" ? item.published : 0,
					category: (item.category || "").trim(),
					tags: Array.isArray(item.tags)
						? item.tags
								.filter(
									(tag): tag is string =>
										typeof tag === "string" && tag.trim().length > 0,
								)
								.map((tag) => tag.trim())
						: [],
					image: item.image || "",
					pinned: false,
					words: 0,
					minutes: 0,
					password: Boolean(item.password),
				}),
			);
			if (remotePostsFetchGuard.isCurrent(fetchToken)) {
				cachedRemotePosts = mapped;
			}
			if (inflightRemotePosts === req) {
				inflightRemotePosts = null;
			}
			return mapped;
		})
		.catch((err) => {
			if (inflightRemotePosts === req) {
				inflightRemotePosts = null;
			}
			throw err;
		});

	inflightRemotePosts = req;
	return req;
}

/** 纯函数：基于站点文章元数据、项目与快捷路由执行本地筛选（保留原手账范围与排序） */
export function querySiteMetadataSearch(input: {
	query: string;
	posts: readonly SitePostSummary[];
	projects: readonly SiteProject[];
	quickRoutes?: readonly QuickRouteEntry[];
}): SiteSearchResultItem[] {
	const {
		query,
		posts,
		projects,
		quickRoutes = SITE_SEARCH_QUICK_ROUTES,
	} = input;
	const q = query.trim().toLowerCase();

	if (!q) {
		const topPosts: SiteSearchResultItem[] = posts.slice(0, 4).map((p) => ({
			id: `post-${p.id}`,
			title: p.title,
			desc: p.description,
			url: p.url,
			kind: p.category || "文章",
			meta: p.published,
		}));
		const topProjects: SiteSearchResultItem[] = projects
			.slice(0, 2)
			.map((pr) => ({
				id: `proj-${pr.id}`,
				title: pr.title,
				desc: pr.description,
				url: pr.url,
				kind: "项目",
				meta: pr.statusLabel,
			}));
		if (topProjects.length === 0 && topPosts.length === 0) {
			return quickRoutes.slice(0, 4).map((r) => ({
				id: `route-${r.url}`,
				title: r.title,
				desc: r.desc,
				url: r.url,
				kind: r.kind,
			}));
		}
		return [...topProjects, ...topPosts];
	}

	const matchedProjects: SiteSearchResultItem[] = projects
		.filter((pr) =>
			`${pr.title} ${pr.description} ${pr.tags.join(" ")}`
				.toLowerCase()
				.includes(q),
		)
		.map((pr) => ({
			id: `proj-${pr.id}`,
			title: pr.title,
			desc: pr.description,
			url: pr.url,
			kind: "项目",
			meta: pr.tags.slice(0, 2).join(" · "),
		}));

	const matchedPosts: SiteSearchResultItem[] = posts
		.filter((p) =>
			`${p.title} ${p.description} ${p.category} ${p.tags.join(" ")}`
				.toLowerCase()
				.includes(q),
		)
		.map((p) => ({
			id: `post-${p.id}`,
			title: p.title,
			desc: p.description,
			url: p.url,
			kind: p.category || "文章",
			meta: p.published,
		}));

	const matchedRoutes: SiteSearchResultItem[] = quickRoutes
		.filter((r) => `${r.title} ${r.desc}`.toLowerCase().includes(q))
		.map((r) => ({
			id: `route-${r.url}`,
			title: r.title,
			desc: r.desc,
			url: r.url,
			kind: r.kind,
		}));

	return [...matchedProjects, ...matchedPosts, ...matchedRoutes];
}

export interface SearchModalKeydownEventLike {
	key: string;
	defaultPrevented?: boolean;
	isComposing?: boolean;
	keyCode?: number;
	metaKey?: boolean;
	ctrlKey?: boolean;
	shiftKey?: boolean;
	altKey?: boolean;
}

export interface SearchModalKeydownContext {
	open: boolean;
	hasBlockingModal: boolean;
	isTopModal?: boolean;
	targetIsInput: boolean;
	targetInList: boolean;
	resultsLength: number;
	activeIndex: number;
}

export type SearchModalKeydownAction =
	| { kind: "ignore" }
	| { kind: "passthrough" }
	| { kind: "close" }
	| { kind: "trap-tab" }
	| { kind: "move-active"; nextIndex: number; focusResult: boolean }
	| { kind: "navigate-active"; index: number };

/**
 * 纯决策函数：统一裁决全站搜索弹窗的键盘交互（闭合 K09 + K10 栈顶仲裁）：
 * - defaultPrevented / IME 组合 / 上层阻塞模态 / 非栈顶模态一律 "ignore"；
 * - Escape / Tab 交由当前栈顶模态处理；
 * - ArrowDown / ArrowUp 仅在搜索输入框或结果列表内生效，焦点在列表时指示同步移动 DOM 焦点；
 * - Enter 严苛守卫：携带修饰键或焦点位于按钮/链接/非搜索输入框一律 "passthrough"，绝不劫持原生激活与 Swup 委托。
 */
export function resolveSearchModalKeydownAction(
	event: SearchModalKeydownEventLike,
	context: SearchModalKeydownContext,
): SearchModalKeydownAction {
	if (
		!context.open ||
		event.defaultPrevented ||
		event.isComposing ||
		event.keyCode === 229 ||
		context.hasBlockingModal ||
		context.isTopModal === false
	) {
		return { kind: "ignore" };
	}

	if (event.key === "Escape") {
		return { kind: "close" };
	}

	if (event.key === "Tab") {
		return { kind: "trap-tab" };
	}

	if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		if (event.metaKey || event.ctrlKey || event.altKey) {
			return { kind: "passthrough" };
		}
		if (
			(!context.targetIsInput && !context.targetInList) ||
			context.resultsLength <= 0
		) {
			return { kind: "passthrough" };
		}
		const safeActive =
			context.activeIndex >= 0 && context.activeIndex < context.resultsLength
				? context.activeIndex
				: 0;
		const nextIndex =
			event.key === "ArrowDown"
				? (safeActive + 1) % context.resultsLength
				: (safeActive - 1 + context.resultsLength) % context.resultsLength;
		return {
			kind: "move-active",
			nextIndex,
			focusResult: context.targetInList,
		};
	}

	if (event.key === "Enter") {
		const hasModifier = Boolean(
			event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
		);
		if (hasModifier || !context.targetIsInput || context.resultsLength <= 0) {
			return { kind: "passthrough" };
		}
		const safeIndex =
			context.activeIndex >= 0 && context.activeIndex < context.resultsLength
				? context.activeIndex
				: 0;
		return { kind: "navigate-active", index: safeIndex };
	}

	return { kind: "passthrough" };
}

export interface StaleRequestGuard {
	nextToken: () => number;
	isCurrent: (token: number) => boolean;
	invalidate: () => void;
}

/** 通用防过期异步任务守卫（用于搜索、取色、切图、切页防旧结果覆盖新状态） */
export function createStaleRequestGuard(): StaleRequestGuard {
	let seq = 0;
	return {
		nextToken(): number {
			seq += 1;
			return seq;
		},
		isCurrent(token: number): boolean {
			return token === seq;
		},
		invalidate(): void {
			seq += 1;
		},
	};
}
