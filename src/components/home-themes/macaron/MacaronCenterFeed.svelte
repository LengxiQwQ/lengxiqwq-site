<script lang="ts">
import { onMount, untrack } from "svelte";
import { siteConfig } from "@/config";
import { PAGE_SIZE as CLASSIC_FALLBACK_PAGE_SIZE } from "@/constants/constants";
import {
	alignViewportToPostAnchor,
	buildHomeFeedFilterSig,
	consumePendingThemeSwitchAnchor,
	getCurrentHomeFeedNavigation,
	getHomeFeedFamilyPage,
	getHomeFeedState,
	type HomeFeedHistoryEntry,
	type HomeFeedSortMode,
	type HomeFeedViewMode,
	peekPendingThemeSwitchAnchor,
	saveHomeFeedHistoryEntry,
	setHomeFeedAnchorPostId,
	setHomeFeedFamilyPage,
	updateHomeFeedState,
} from "@/core/homeFeedState";
import {
	getCommittedPathname,
	getCurrentPageInstanceId,
	isRouteThemeSyncedForCurrentPage,
} from "@/core/selectionStore";
import { getHomeThemeMeta } from "../registry";
import { getStoredHomeTheme } from "../state";
import { CURATED_EMPTY_STICKER } from "./curatedStickers";
import {
	createInterruptibleAlignScheduler,
	filterAndSortFeedPosts,
	MACARON_FEED_PAGE_SIZE,
	type MacaronFeedAlignTarget,
	mapClassicRoutePageToCustomPage,
	resolveClassicPageSize,
	resolveMacaronFeedRestore,
} from "./feedPagination";
import MacaronIcon from "./MacaronIcon.svelte";
import type { MacaronCategory, MacaronPost, MacaronProject } from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	projects: MacaronProject[];
	posts: MacaronPost[];
	categories: MacaronCategory[];
	selectedCategory: string | null;
	selectedTag: string | null;
	restoredHistoryEntry?: HomeFeedHistoryEntry | null;
	feedStateHydrated?: boolean;
	initialPage: number;
	onSelectCategory: (cat: string | null) => void;
	onSelectTag: (tag: string | null) => void;
	onOpenSearch: () => void;
}

let {
	projects,
	posts,
	categories,
	selectedCategory,
	selectedTag,
	restoredHistoryEntry = null,
	feedStateHydrated = false,
	initialPage,
	onSelectCategory,
	onSelectTag,
	onOpenSearch,
}: Props = $props();

const PAGE_SIZE = MACARON_FEED_PAGE_SIZE;
const CLASSIC_PAGE_SIZE = resolveClassicPageSize(
	siteConfig.pagination?.postsPerPage,
	CLASSIC_FALLBACK_PAGE_SIZE,
);

function computeSsrRoutePage(): number {
	const initPosts = untrack(() => posts);
	const initRoutePage = Math.max(1, untrack(() => initialPage) || 1);
	return mapClassicRoutePageToCustomPage({
		classicRoutePage: initRoutePage,
		classicPageSize: CLASSIC_PAGE_SIZE,
		customPageSize: PAGE_SIZE,
		totalPosts: initPosts.length,
	});
}

// 顶层状态严格匹配 SSR 默认输出，水合后再由下方 feedStateHydrated $effect 原子恢复，彻底消除 hydration 失配
let viewMode = $state<HomeFeedViewMode>("list");
let sortBy = $state<HomeFeedSortMode>("latest");
let currentPage = $state(computeSsrRoutePage());
let appliedInitialFeedState = false;
let prevFilterSig: string | null = null;
const anchorAlignScheduler = createInterruptibleAlignScheduler();

const featuredProjects = $derived(projects.slice(0, 2));

function cancelPendingAnchorAlign(): void {
	anchorAlignScheduler.cancel();
}

function scheduleInterruptibleAnchorAlign(
	alignTarget: MacaronFeedAlignTarget,
	expectedPageInstanceId: number,
	expectedFilterSig: string,
): void {
	anchorAlignScheduler.schedule({
		shouldAlign: () =>
			getCurrentPageInstanceId() === expectedPageInstanceId &&
			getHomeThemeMeta(getStoredHomeTheme()).family === "macaron" &&
			buildHomeFeedFilterSig(selectedCategory, selectedTag, sortBy) ===
				expectedFilterSig,
		onAlign: () => {
			alignViewportToPostAnchor(
				alignTarget.postId,
				document,
				alignTarget.relativeOffsetPx,
			);
		},
	});
}

function persistCurrentHistorySnapshot(
	targetPage: number,
	opts?: {
		category?: string | null;
		tag?: string | null;
		sort?: HomeFeedSortMode;
		view?: HomeFeedViewMode;
		anchorPostId?: string | null;
		anchorOffsetPx?: number | null;
	},
): void {
	if (!isRouteThemeSyncedForCurrentPage()) {
		return;
	}
	if (getHomeThemeMeta(getStoredHomeTheme()).family !== "macaron") {
		return;
	}
	const nav = getCurrentHomeFeedNavigation();
	const nextCategory =
		opts?.category !== undefined ? opts.category : selectedCategory;
	const nextTag = opts?.tag !== undefined ? opts.tag : selectedTag;
	const nextSort = opts?.sort !== undefined ? opts.sort : sortBy;
	const nextView = opts?.view !== undefined ? opts.view : viewMode;
	const safePage = Math.max(1, Math.floor(Number(targetPage) || 1));
	let resolvedAnchorId = opts?.anchorPostId;
	if (resolvedAnchorId === undefined) {
		const list = filterAndSortFeedPosts(posts, nextCategory, nextTag, nextSort);
		const maxP = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
		const clamped = Math.min(safePage, maxP);
		resolvedAnchorId = list[(clamped - 1) * PAGE_SIZE]?.id ?? null;
	}
	saveHomeFeedHistoryEntry({
		historyIndex: nav.historyIndex,
		pathname: getCommittedPathname(),
		familyId: "macaron",
		page: safePage,
		selectedCategory: nextCategory,
		selectedTag: nextTag,
		sortBy: nextSort,
		viewMode: nextView,
		anchorPostId: resolvedAnchorId ?? null,
		anchorOffsetPx: opts?.anchorOffsetPx ?? null,
	});
}

onMount(() => {
	// 通知全站 GithubCardManager 对懒加载挂载的马卡龙项目 Star 徽章执行实时刷新
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("lengxi:github-stars-refresh"));
	}
	return () => {
		cancelPendingAnchorAlign();
	};
});

const filteredPosts = $derived(
	filterAndSortFeedPosts(posts, selectedCategory, selectedTag, sortBy),
);

const totalPages = $derived(
	Math.max(1, Math.ceil(filteredPosts.length / PAGE_SIZE)),
);

const paginatedPosts = $derived.by(() => {
	const safePage = Math.min(currentPage, totalPages);
	const start = (safePage - 1) * PAGE_SIZE;
	return filteredPosts.slice(start, start + PAGE_SIZE);
});

// 统一在水合完成后恢复中立首页状态，并在后续用户真正变更筛选或排序时重置回第 1 页
$effect(() => {
	if (!feedStateHydrated) return;
	const sig = buildHomeFeedFilterSig(selectedCategory, selectedTag, sortBy);
	if (!appliedInitialFeedState) {
		if (!isRouteThemeSyncedForCurrentPage()) {
			return;
		}
		if (getHomeThemeMeta(getStoredHomeTheme()).family !== "macaron") {
			return;
		}
		appliedInitialFeedState = true;
		untrack(() => {
			const persisted = getHomeFeedState();
			const currentPageInstId = getCurrentPageInstanceId();
			const pendingAnchor = peekPendingThemeSwitchAnchor();
			const filterSig = buildHomeFeedFilterSig(
				persisted.selectedCategory,
				persisted.selectedTag,
				persisted.sortBy,
			);
			const decision = resolveMacaronFeedRestore({
				posts,
				feed: persisted,
				storedFamilyPage: getHomeFeedFamilyPage("macaron", 1),
				initialRoutePage: Math.max(1, initialPage || 1),
				classicPageSize: CLASSIC_PAGE_SIZE,
				customPageSize: PAGE_SIZE,
				pendingAnchor,
				restoredHistoryEntry,
				currentPageInstanceId: currentPageInstId,
			});
			const effectiveFeed =
				decision.usedHistoryEntry && restoredHistoryEntry
					? restoredHistoryEntry
					: persisted;
			const effectiveFilterSig = buildHomeFeedFilterSig(
				effectiveFeed.selectedCategory,
				effectiveFeed.selectedTag,
				effectiveFeed.sortBy,
			);
			viewMode = effectiveFeed.viewMode;
			sortBy = effectiveFeed.sortBy;
			currentPage = decision.page;
			setHomeFeedFamilyPage("macaron", decision.page);
			prevFilterSig = effectiveFilterSig;
			persistCurrentHistorySnapshot(decision.page, {
				category: effectiveFeed.selectedCategory,
				tag: effectiveFeed.selectedTag,
				sort: effectiveFeed.sortBy,
				view: effectiveFeed.viewMode,
				anchorPostId: decision.alignTarget
					? decision.alignTarget.postId
					: undefined,
				anchorOffsetPx: decision.alignTarget
					? decision.alignTarget.relativeOffsetPx
					: null,
			});
			let verifiedAlignTarget = decision.alignTarget;
			if (decision.matchedPendingAnchor) {
				const consumed = consumePendingThemeSwitchAnchor({
					targetFamily: "macaron",
					pageInstanceId: currentPageInstId,
					filterSig,
				});
				if (!consumed) {
					verifiedAlignTarget = null;
				}
			}
			if (verifiedAlignTarget) {
				scheduleInterruptibleAnchorAlign(
					verifiedAlignTarget,
					currentPageInstId,
					effectiveFilterSig,
				);
			}
		});
		return;
	}
	if (prevFilterSig === null) {
		prevFilterSig = sig;
		return;
	}
	if (sig !== prevFilterSig) {
		prevFilterSig = sig;
		cancelPendingAnchorAlign();
		currentPage = 1;
		untrack(() => {
			const firstId = filteredPosts[0]?.id ?? null;
			setHomeFeedFamilyPage("macaron", 1);
			setHomeFeedAnchorPostId(firstId);
			persistCurrentHistorySnapshot(1, {
				category: selectedCategory,
				tag: selectedTag,
				sort: sortBy,
				view: viewMode,
				anchorPostId: firstId,
				anchorOffsetPx: null,
			});
		});
	}
});

function formatWords(words: number): string {
	if (!words || words <= 0) return "";
	if (words >= 1000) return `${(words / 1000).toFixed(1)}k 字`;
	return `${words} 字`;
}

function handleToggleSort(): void {
	playZakkaSfx("paper");
	cancelPendingAnchorAlign();
	const nextSort: HomeFeedSortMode = sortBy === "latest" ? "words" : "latest";
	sortBy = nextSort;
	updateHomeFeedState({ sortBy: nextSort });
}

function handleSetViewMode(nextView: HomeFeedViewMode): void {
	if (nextView === viewMode) return;
	playZakkaSfx("paper");
	cancelPendingAnchorAlign();
	viewMode = nextView;
	updateHomeFeedState({ viewMode: nextView });
	if (feedStateHydrated) {
		persistCurrentHistorySnapshot(currentPage, {
			view: nextView,
			anchorOffsetPx: null,
		});
	}
}

function goPage(p: number, shouldScroll = true) {
	playZakkaSfx("paper");
	cancelPendingAnchorAlign();
	const nextPage = Math.max(1, Math.min(totalPages, p));
	currentPage = nextPage;
	setHomeFeedFamilyPage("macaron", nextPage);
	const nextFirstPost = filteredPosts[(nextPage - 1) * PAGE_SIZE];
	const nextFirstId = nextFirstPost?.id ?? null;
	setHomeFeedAnchorPostId(nextFirstId);
	if (feedStateHydrated) {
		persistCurrentHistorySnapshot(nextPage, {
			anchorPostId: nextFirstId,
			anchorOffsetPx: null,
		});
	}
	if (shouldScroll) {
		const feedEl = document.getElementById("mj-articles-anchor");
		if (feedEl) {
			const reduced =
				typeof window !== "undefined" &&
				window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			feedEl.scrollIntoView({
				behavior: reduced ? "instant" : "smooth",
				block: "start",
			});
		}
	}
}
</script>

<div class="mj-center-feed">
	<!-- 1. 精选自制项目 -->
	{#if featuredProjects.length > 0}
		<section class="mj-projects-section" aria-label="精选项目">
			<div class="mj-notebook-divider">
				<h2 class="mj-divider-tag">精选项目</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<a href="/projects/" class="mj-divider-more">
					<span>全部项目</span>
					<MacaronIcon name="arrow-right" size={14} />
				</a>
			</div>

			<div class="mj-projects-grid">
				{#each featuredProjects as proj (proj.id)}
					{@const extraLinks = (proj.links || []).filter((l) => !l.disabled && l.kind !== "github" && Boolean(l.url))}
					<article class="mj-journal-sheet mj-project-card">
						<a href={proj.url} class="mj-project-cover">
							{#if proj.image}
								<img src={proj.image} alt={proj.title} loading="eager" decoding="async" />
							{/if}
							<!-- 糖纸穿孔小吊牌状态标 -->
							<span class="mj-hang-tag" class:is-dev={proj.status === "developing"}>
								<i class="mj-hang-hole" aria-hidden="true"></i>
								<span>{proj.statusLabel}</span>
							</span>
						</a>

						<div class="mj-project-body">
							<div class="mj-project-head">
								<a href={proj.url} class="mj-project-title">{proj.title}</a>
								{#if proj.published}
									<time class="mj-project-date mj-tabular">{proj.published}</time>
								{/if}
							</div>

							{#if proj.tags.length > 0}
								<div class="mj-project-tags" aria-label="项目技术与分类标签">
									{#each proj.tags as t (t)}
										<span class="mj-mini-tag">{t}</span>
									{/each}
								</div>
							{/if}

							<p class="mj-project-desc">{proj.description}</p>

							<div class="mj-project-foot">
								<div class="mj-project-links">
									{#if proj.githubUrl && proj.githubRepo}
										<a
											href={proj.githubUrl}
											target="_blank"
											rel="noopener noreferrer"
											data-github-star-repo={proj.githubRepo.toLowerCase()}
											data-build-stars={proj.buildStars}
											aria-label={`${proj.title} GitHub (${proj.githubRepo}) - ${proj.starsText ?? "—"} stars`}
											class="mj-gh-star-pill"
										>
											<span class="mj-gh-star-main">
												<MacaronIcon name="github" size={14} />
												<span>GitHub</span>
											</span>
											<span class="mj-gh-star-sep" aria-hidden="true"></span>
											<span class="mj-gh-star-num">
												<MacaronIcon name="star" size={13} />
												<span class="github-star-count mj-tabular">{proj.starsText ?? "—"}</span>
											</span>
										</a>
									{:else if proj.githubUrl}
										<a
											href={proj.githubUrl}
											target="_blank"
											rel="noopener noreferrer"
											class="mj-proj-ext-pill"
										>
											<MacaronIcon name="github" size={13} />
											<span>GitHub</span>
										</a>
									{/if}

									{#each extraLinks as extLink (`${extLink.label}-${extLink.url}`)}
										<a
											href={extLink.url}
											target="_blank"
											rel="noopener noreferrer"
											class="mj-proj-ext-pill"
											class:is-video={extLink.kind === "video"}
										>
											<MacaronIcon name={extLink.icon ?? "external"} size={13} />
											<span>{extLink.label}</span>
										</a>
									{/each}
								</div>

								<a href={proj.url} class="mj-proj-detail-link">
									<span>详情</span>
									<MacaronIcon name="chevron-right" size={13} />
								</a>
							</div>
						</div>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<!-- 2. 博客文章阅读流（柔毛手工纸 + 手缝虚线框 + 活页打孔与彩色回形针 + 草莓波浪标题线） -->
	<section id="mj-articles-anchor" class="mj-articles-section" aria-label="博客文章">
		<div class="mj-notebook-divider">
			<h2 class="mj-divider-tag tone-mint">文章随笔</h2>
			<span class="mj-divider-line" aria-hidden="true"></span>
			<span class="mj-divider-count mj-tabular">共 {filteredPosts.length} 篇</span>
		</div>

		<div class="mj-journal-sheet is-static mj-filter-strip">
			<div class="mj-filter-pills" role="tablist" aria-label="按分类筛选文章">
				<button
					type="button"
					role="tab"
					aria-selected={selectedCategory === null}
					class="mj-filter-pill"
					class:is-active={selectedCategory === null}
					onclick={() => {
						playZakkaSfx("paper");
						onSelectCategory(null);
					}}
				>
					<span>全部</span>
					<span class="mj-pill-count mj-tabular">{posts.length}</span>
				</button>
				{#each categories as cat (cat.name)}
					<button
						type="button"
						role="tab"
						aria-selected={selectedCategory === cat.name}
						class="mj-filter-pill"
						class:is-active={selectedCategory === cat.name}
						onclick={() => {
							playZakkaSfx("paper");
							onSelectCategory(selectedCategory === cat.name ? null : cat.name);
						}}
					>
						<span>{cat.name}</span>
						<span class="mj-pill-count mj-tabular">{cat.count}</span>
					</button>
				{/each}
			</div>

			<div class="mj-filter-actions">
				<button
					type="button"
					class="mj-mini-action"
					aria-label={sortBy === "latest" ? "切换按字数排序" : "切换按最新排序"}
					onclick={handleToggleSort}
				>
					<MacaronIcon name="sort" size={14} />
					<span>{sortBy === "latest" ? "最新" : "字数"}</span>
				</button>

				<div class="mj-view-switch" role="group" aria-label="切换列表与双列视图">
					<button
						type="button"
						class="mj-view-btn"
						class:is-active={viewMode === "list"}
						aria-label="舒适列表视图"
						onclick={() => handleSetViewMode("list")}
					>
						<MacaronIcon name="list" size={14} />
					</button>
					<button
						type="button"
						class="mj-view-btn"
						class:is-active={viewMode === "grid"}
						aria-label="双列手账视图"
						onclick={() => handleSetViewMode("grid")}
					>
						<MacaronIcon name="grid" size={14} />
					</button>
				</div>

				<button type="button" class="mj-mini-action is-icon" aria-label="搜索文章" onclick={onOpenSearch}>
					<MacaronIcon name="search" size={14} />
				</button>
			</div>
		</div>

		{#if selectedTag}
			<div class="mj-active-filter-bar">
				<span class="mj-active-label">标签筛选：</span>
				<button type="button" class="mj-active-chip is-tag" onclick={() => onSelectTag(null)}>
					<span>#{selectedTag}</span>
					<MacaronIcon name="close" size={12} />
				</button>
			</div>
		{/if}

		{#if paginatedPosts.length === 0}
			<div class="mj-journal-sheet mj-empty-posts">
				<img
					src={CURATED_EMPTY_STICKER}
					alt=""
					width="76"
					height="76"
					loading="lazy"
					decoding="async"
				/>
				<p>这组标签下面还没记笔记，点下方重置即可查看全部文章~</p>
				<button
					type="button"
					class="v01-lace-btn mj-reset-filter-btn"
					onclick={() => {
						onSelectCategory(null);
						onSelectTag(null);
					}}
				>
					查看全部文章
				</button>
			</div>
		{:else}
			<div class="mj-posts-flow" class:is-grid={viewMode === "grid"}>
				{#each paginatedPosts as post, pIdx (post.id)}
					<article class="mj-journal-sheet mj-post-card" class:is-pinned={post.pinned} data-post-id={post.id}>
						<!-- 活页纸左侧 3 枚装订打孔 + 粉色竖向边栏线（融合自 V08） -->
						<span class="mj-post-holes" aria-hidden="true"><i></i><i></i><i></i></span>
						<span class="mj-post-margin-line" aria-hidden="true"></span>

						<!-- 右上角扁平彩色回形针（柔和错色点缀） -->
						<span
							class={`mj-post-paperclip tone-${pIdx % 4}`}
							aria-hidden="true"
						>
							<svg viewBox="0 0 22 30" width="20" height="27" fill="none">
								<path
									d="M7 15V7.5a4.5 4.5 0 0 1 9 0V21a3.2 3.2 0 0 1-6.4 0V9.5a1.8 1.8 0 0 1 3.6 0V19"
									stroke="currentColor"
									stroke-width="2.2"
									stroke-linecap="round"
								/>
							</svg>
						</span>

						<div class="mj-post-main">
							<div class="mj-post-meta-top">
								{#if post.pinned}
									<span class="mj-seal-chip is-dashed">置顶</span>
								{/if}
								{#if post.category}
									<button
										type="button"
										class="mj-post-cat"
										onclick={() => onSelectCategory(post.category)}
									>
										{post.category}
									</button>
								{/if}
								<time class="mj-post-date mj-tabular">{post.published}</time>
								{#if post.words > 0}
									<span class="mj-meta-sep" aria-hidden="true">·</span>
									<span class="mj-post-stat mj-tabular">{formatWords(post.words)}</span>
								{/if}
								{#if post.minutes > 0}
									<span class="mj-meta-sep" aria-hidden="true">·</span>
									<span class="mj-post-stat mj-tabular">约 {post.minutes} 分钟</span>
								{/if}
							</div>

							<h3 class="mj-post-title">
								<a href={post.url} class="mj-post-title-link" class:is-warm={post.pinned}>
									<span class="mj-title-text">{post.title}</span>
									{#if post.password}
										<span class="mj-lock-icon"><MacaronIcon name="lock" size={15} /></span>
									{/if}
								</a>
							</h3>

							{#if post.description}
								<p class="mj-post-excerpt">{post.description}</p>
							{/if}

							<div class="mj-post-foot">
								<div class="mj-post-tags">
									{#each post.tags.slice(0, 4) as tag (tag)}
										<button
											type="button"
											class="mj-washi-tag"
											class:is-selected={selectedTag === tag}
											onclick={() => {
												playZakkaSfx("sticker");
												onSelectTag(selectedTag === tag ? null : tag);
											}}
										>
											#{tag}
										</button>
									{/each}
								</div>
								<a href={post.url} class="mj-read-more">
									<span>阅读全文</span>
									<MacaronIcon name="arrow-right" size={13} />
								</a>
							</div>
						</div>

						{#if post.image}
							<a href={post.url} class="mj-post-cover" aria-label={post.title}>
								<img src={post.image} alt={post.title} loading={pIdx < 2 ? "eager" : "lazy"} decoding="async" />
							</a>
						{/if}
					</article>
				{/each}
			</div>
		{/if}

		<!-- 双层蕾丝虚线圆圈分页条（零实心填充！） -->
		<nav class="mj-pagination" aria-label="文章分页">
			<div class="mj-page-pills">
				<button
					type="button"
					class="mj-page-btn"
					disabled={currentPage <= 1}
					aria-label="上一页"
					onclick={() => goPage(currentPage - 1)}
				>
					<MacaronIcon name="chevron-left" size={15} />
				</button>

				{#each Array.from({ length: totalPages }, (_, i) => i + 1) as p (p)}
					<button
						type="button"
						class="mj-page-btn mj-tabular"
						class:is-current={p === currentPage}
						aria-current={p === currentPage ? "page" : undefined}
						onclick={() => goPage(p)}
					>
						<span class="mj-page-num">{p}</span>
					</button>
				{/each}

				<button
					type="button"
					class="mj-page-btn"
					disabled={currentPage >= totalPages}
					aria-label="下一页"
					onclick={() => goPage(currentPage + 1)}
				>
					<MacaronIcon name="chevron-right" size={15} />
				</button>
			</div>

			<a href="/archive/" class="v01-lace-btn mj-archive-link">
				<span>查看全部归档</span>
				<MacaronIcon name="arrow-right" size={14} />
			</a>
		</nav>
	</section>
</div>

<style>
	.mj-center-feed {
		display: flex;
		flex-direction: column;
		gap: 1.65rem;
		padding-top: 0;
	}

	.mj-divider-count {
		margin-bottom: 0.14rem;
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		color: var(--mj-ink-3);
		white-space: nowrap;
	}

	.mj-page-num {
		position: relative;
		z-index: 1;
	}

	/* =====================================================================
	   精选项目卡 & 文章卡：纯净柔毛手工棉纸（去外围虚线框，虚线仅留给交互按钮）
	   ===================================================================== */
	.mj-projects-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.05rem;
	}

	.mj-project-card {
		position: relative;
		display: flex;
		flex-direction: column;
		padding: 0.9rem;
		border-radius: 8px;
	}

	.mj-project-card:hover,
	.mj-post-card:hover {
		z-index: 6;
	}

	.mj-project-cover {
		position: relative;
		z-index: 2;
		display: block;
		aspect-ratio: 16 / 9;
		border-radius: 8px;
		overflow: hidden;
		background: var(--mj-paper-inset);
		border: 1px solid var(--mj-border);
	}

	.mj-project-cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.38s var(--v01-ease), filter 0.28s ease;
	}

	:global(html.dark) .mj-project-cover img,
	:global(html.dark) .mj-post-cover img {
		filter: brightness(0.9) contrast(1.02);
	}

	:global(html.dark) .mj-project-cover:hover img,
	:global(html.dark) .mj-post-cover:hover img {
		filter: brightness(0.98) contrast(1.01);
	}

	.mj-project-cover:hover img {
		transform: scale(1.04);
	}

	/* 穿孔小吊牌状态标（圆角矩形纸签，非胶囊） */
	.mj-hang-tag {
		position: absolute;
		top: 9px;
		right: 9px;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.16rem 0.5rem 0.16rem 0.4rem;
		border-radius: 6px;
		background-color: var(--mj-paper);
		border: 1px solid color-mix(in srgb, var(--mj-mint) 62%, var(--mj-border));
		box-shadow: 0 2px 6px rgba(48, 34, 28, 0.1);
		color: var(--mj-mint-ink);
		font-size: 0.68rem;
		font-weight: 700;
	}

	.mj-hang-tag.is-dev {
		border-color: color-mix(in srgb, var(--mj-seal) 56%, var(--mj-border));
		color: var(--mj-seal-ink);
	}

	.mj-hang-hole {
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--mj-bg);
		border: 1px solid currentColor;
	}

	.mj-project-body {
		position: relative;
		z-index: 2;
		display: flex;
		flex-direction: column;
		flex: 1;
		padding: 0.8rem 0.3rem 0.2rem;
	}

	.mj-project-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	/* 项目主标题：悬停标题时，手工刺绣平针+十字绣下划线（— × —）由左至右平滑绣出 */
	.mj-project-title {
		position: relative;
		display: inline-block;
		max-width: 100%;
		font-family: var(--mj-font-display);
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--mj-ink);
		text-decoration: none;
		line-height: 1.44;
		padding-bottom: 6px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: color 0.2s ease;
	}

	.mj-project-title::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 6px;
		background-image: var(--ui-wave-accent, var(--v01-wave-accent));
		background-repeat: repeat-x;
		background-size: 18px 6px;
		clip-path: inset(0 100% 0 0);
		opacity: 0.82;
		pointer-events: none;
		transition:
			clip-path 0.52s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.2s ease;
	}

	.mj-project-title:hover,
	.mj-project-title:focus-visible {
		color: var(--mj-accent-ink);
	}

	.mj-project-title:hover::after,
	.mj-project-title:focus-visible::after {
		clip-path: inset(0 0% 0 0);
		opacity: 1;
	}

	.mj-project-date {
		flex-shrink: 0;
		font-family: var(--mj-font-mono);
		font-size: 0.7rem;
		color: var(--mj-ink-3);
	}

	.mj-project-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.34rem;
		margin-top: 0.44rem;
	}

	.mj-mini-tag {
		padding: 0.12rem 0.46rem;
		border-radius: 5px;
		background-color: var(--mj-paper-warm);
		border: 1px solid var(--mj-border);
		color: var(--mj-ink-2);
		font-size: 0.69rem;
		font-weight: 600;
		line-height: 1.3;
		white-space: nowrap;
	}

	.mj-project-desc {
		margin: 0.5rem 0 0.78rem;
		font-size: 0.83rem;
		line-height: 1.64;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		flex: 1;
	}

	.mj-project-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		padding-top: 0.58rem;
		border-top: 1px solid var(--mj-border);
	}

	.mj-project-links {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
	}

	/* 圆角矩形虚线 GitHub Star 与外链按钮（保留适度手账虚线点睛，去胶囊） */
	.mj-gh-star-pill {
		display: inline-flex;
		align-items: stretch;
		border-radius: 8px;
		border: 1.5px dashed var(--mj-stitch-accent);
		background-color: var(--mj-paper);
		color: var(--mj-accent-ink);
		font-size: 0.73rem;
		font-weight: 700;
		text-decoration: none;
		overflow: hidden;
		box-shadow: none;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			transform 0.22s var(--v01-ease);
	}

	.mj-gh-star-pill:hover,
	.mj-gh-star-pill:focus-visible {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-gh-star-pill:active {
		transform: scale(0.97);
	}

	.mj-gh-star-main {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.24rem 0.5rem 0.24rem 0.54rem;
	}

	.mj-gh-star-sep {
		width: 1px;
		border-left: 1px dashed color-mix(in srgb, var(--mj-accent) 42%, transparent);
	}

	.mj-gh-star-num {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		padding: 0.24rem 0.52rem 0.24rem 0.46rem;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 45%, var(--mj-paper));
		font-family: var(--mj-font-mono);
		font-weight: 700;
	}

	.mj-proj-ext-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		padding: 0.24rem 0.58rem;
		border-radius: 8px;
		border: 1.5px dashed var(--mj-stitch-card);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 600;
		text-decoration: none;
		box-shadow: none;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease,
			transform 0.22s var(--v01-ease);
	}

	.mj-proj-ext-pill:hover,
	.mj-proj-ext-pill:focus-visible {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-proj-ext-pill:active {
		transform: scale(0.97);
	}

	.mj-proj-detail-link {
		display: inline-flex;
		align-items: center;
		gap: 0.1rem;
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
		text-decoration: none;
		margin-left: auto;
		transition: gap 0.22s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-proj-detail-link:hover,
	.mj-proj-detail-link:focus-visible {
		gap: 0.28rem;
	}

	/* 筛选索引条 */
	.mj-articles-section {
		scroll-margin-top: calc(var(--mj-nav-h, 66px) + 1.2rem);
	}

	.mj-filter-strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.58rem 0.82rem;
		margin-bottom: 1.15rem;
	}

	.mj-filter-pills {
		position: relative;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.38rem;
	}

	/* 分类筛选切换：选中项用柔和虚线边框直观高亮，无需再弹出多余筛选行 */
	.mj-filter-pill {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		height: 1.98rem;
		padding: 0 0.74rem;
		border-radius: 7px;
		border: 1.5px dashed transparent;
		background-color: transparent;
		color: var(--mj-ink-2);
		font-size: 0.81rem;
		font-weight: 600;
		box-shadow: none;
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			border-color 0.18s ease,
			color 0.18s ease,
			transform 0.2s var(--v01-ease);
	}

	.mj-filter-pill:hover,
	.mj-filter-pill:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 56%, var(--mj-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 32%, transparent);
		color: var(--mj-accent-ink);
		transform: scale(1.02);
		box-shadow: none;
	}

	.mj-filter-pill.is-active {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 78%, var(--mj-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 62%, var(--mj-border-strong));
		color: var(--mj-accent-ink);
		font-weight: 700;
		box-shadow: none;
	}

	.mj-filter-pill:active {
		transform: scale(0.97);
	}

	.mj-pill-count {
		font-family: var(--mj-font-mono);
		font-size: 0.69rem;
		opacity: 0.76;
	}

	.mj-filter-actions {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 0.42rem;
	}

	/* 右侧排序、视图切换与搜索键统一采用马卡龙手账虚线边框，与左侧分类筛选融为一体 */
	.mj-mini-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.28rem;
		height: 1.98rem;
		padding: 0 0.66rem;
		border-radius: 7px;
		border: 1.5px dashed var(--mj-stitch-card);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.76rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease,
			transform 0.18s var(--v01-ease);
	}

	.mj-mini-action:hover,
	.mj-mini-action:focus-visible {
		border-color: color-mix(in srgb, var(--mj-accent) 62%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.03);
	}

	.mj-mini-action:active {
		transform: translateY(1px) scale(0.95);
	}

	.mj-mini-action.is-icon {
		width: 1.98rem;
		padding: 0;
		border-radius: 999px;
	}

	.mj-mini-action.is-icon:hover,
	.mj-mini-action.is-icon:focus-visible {
		border-style: dotted;
		border-width: 2px;
	}

	.mj-mini-action.is-icon :global(svg) {
		transition: transform 0.22s cubic-bezier(0.22, 1.4, 0.36, 1);
	}

	.mj-mini-action.is-icon:hover :global(svg) {
		transform: rotate(-12deg) scale(1.1);
	}

	.mj-view-switch {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		height: 1.98rem;
		padding: 2px;
		border-radius: 7px;
		border: 1.5px dashed var(--mj-stitch-card);
		background-color: var(--mj-paper);
		transition: border-color 0.18s ease;
	}

	.mj-view-switch:hover {
		border-color: color-mix(in srgb, var(--mj-accent) 44%, var(--mj-border-strong));
	}

	.mj-view-btn {
		width: 1.72rem;
		height: 1.56rem;
		border-radius: 5px;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		box-shadow: none;
		cursor: pointer;
		transition:
			color 0.18s ease,
			background-color 0.18s ease,
			transform 0.18s var(--v01-ease);
	}

	.mj-view-btn:hover,
	.mj-view-btn:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 58%, var(--mj-paper));
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-view-btn.is-active {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 84%, var(--mj-paper));
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-view-btn:active {
		transform: scale(0.94);
	}

	.mj-active-filter-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
		margin-bottom: 0.85rem;
		padding: 0 0.2rem;
		font-size: 0.78rem;
		color: var(--mj-ink-3);
	}

	.mj-active-chip {
		--btn-ink: var(--mj-accent-ink);
		--btn-soft: var(--mj-accent-soft);
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.6rem;
		border-radius: 6px;
		border: none;
		background-color: var(--btn-soft);
		color: var(--btn-ink);
		font-size: 0.76rem;
		font-weight: 700;
		box-shadow: none;
		cursor: pointer;
		transition:
			opacity 0.18s ease,
			transform 0.22s var(--v01-ease);
	}

	.mj-active-chip:hover,
	.mj-active-chip:focus-visible {
		opacity: 0.88;
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-active-chip:active {
		transform: scale(0.97);
	}

	.mj-active-chip.is-tag {
		--btn-ink: var(--mj-lavender-ink);
		--btn-soft: var(--mj-lavender-soft);
	}

	/* 摊开糖纸文章流（留足回形针呼吸空间，避免卡片上下顶撞） */
	.mj-posts-flow {
		display: flex;
		flex-direction: column;
		gap: 1.38rem;
	}

	.mj-posts-flow.is-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.28rem 1.08rem;
	}

	.mj-post-card {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 216px;
		gap: 1.25rem;
		padding: 1.24rem 1.38rem 1.24rem 2.95rem;
		align-items: stretch;
		contain: style;
	}

	.mj-post-card:not(:has(.mj-post-cover)) {
		grid-template-columns: minmax(0, 1fr);
	}

	.mj-posts-flow.is-grid .mj-post-card {
		display: flex;
		flex-direction: column-reverse;
		gap: 0.9rem;
		padding: 1.05rem 1.15rem 1.18rem 2.75rem;
	}

	.mj-post-card.is-pinned {
		--mj-sheet-bg: color-mix(in srgb, var(--mj-lemon-note) 36%, var(--mj-paper));
	}

	.mj-post-card.is-pinned::before {
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
	}

	/* 左侧活页装订打孔与柔和虚线边栏线（与柔毛纸边和谐共生） */
	.mj-post-holes {
		position: absolute;
		top: 22px;
		bottom: 22px;
		left: 11px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		pointer-events: none;
		z-index: 3;
	}

	.mj-post-holes i {
		display: block;
		width: 11px;
		height: 11px;
		border-radius: 999px;
		background: var(--v01-hole-fill, var(--mj-bg));
		border: 1.25px solid color-mix(in srgb, var(--v01-hole-ring, var(--mj-border-strong)) 88%, transparent);
		box-shadow: inset 0 1px 2px rgba(64, 42, 32, 0.14);
	}

	.mj-post-margin-line {
		position: absolute;
		top: 10px;
		bottom: 10px;
		left: 30px;
		width: 1px;
		background: var(--v01-margin-line);
		pointer-events: none;
		z-index: 3;
	}

	/* 文章卡片右上角扁平彩色回形针（克制露头高度，与上卡留足留白） */
	.mj-post-paperclip {
		position: absolute;
		top: -10px;
		right: 24px;
		z-index: 7;
		display: inline-flex;
		pointer-events: none;
		color: var(--mj-accent);
		transform: rotate(5deg);
		filter: drop-shadow(0 2px 3px rgba(64, 42, 32, 0.14));
	}

	.mj-post-paperclip.tone-1 {
		color: var(--mj-mint);
		transform: rotate(-5deg);
	}

	.mj-post-paperclip.tone-2 {
		color: var(--mj-sky);
		transform: rotate(5deg);
	}

	.mj-post-paperclip.tone-3 {
		color: var(--mj-lavender);
		transform: rotate(-6deg);
	}

	.mj-post-main {
		position: relative;
		z-index: 2;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.mj-post-meta-top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.42rem;
		margin-bottom: 0.52rem;
		font-size: 0.76rem;
		color: var(--mj-ink-3);
	}

	.mj-post-cat {
		padding: 0.12rem 0.52rem;
		border-radius: 5px;
		border: none;
		background-color: var(--mj-sky-soft);
		color: var(--mj-sky-ink);
		font-size: 0.71rem;
		font-weight: 700;
		box-shadow: none;
		cursor: pointer;
		transition:
			transform 0.22s var(--v01-ease),
			background-color 0.18s ease;
	}

	.mj-post-cat:hover,
	.mj-post-cat:focus-visible {
		background-color: color-mix(in srgb, var(--mj-sky) 26%, var(--mj-sky-soft));
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-post-cat:active {
		transform: scale(0.97);
	}

	.mj-meta-sep {
		opacity: 0.48;
	}

	.mj-post-title {
		margin: 0 0 0.54rem;
		font-family: var(--mj-font-display);
		font-size: 1.14rem;
		font-weight: 700;
		line-height: 1.58;
		color: var(--mj-ink);
	}

	/* 文章主标题：逐行原生 inline 刺绣平针+十字绣下划线（— × —），双列/折行时每行精准贴字收尾不溢出空白 */
	.mj-post-title-link {
		display: inline;
		color: inherit;
		text-decoration: none;
		padding: 0 2px 6px;
		box-decoration-break: clone;
		-webkit-box-decoration-break: clone;
		background-image:
			linear-gradient(
				var(--mj-sheet-bg, var(--mj-paper)),
				var(--mj-sheet-bg, var(--mj-paper))
			),
			var(--ui-wave-accent, var(--v01-wave-accent));
		background-repeat: no-repeat, repeat-x;
		background-position: right 100%, left 100%;
		background-size: 100% 6px, 18px 6px;
		transition:
			color 0.2s ease,
			background-size 0.52s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-post-title-link.is-warm {
		background-image:
			linear-gradient(
				var(--mj-sheet-bg, var(--mj-paper)),
				var(--mj-sheet-bg, var(--mj-paper))
			),
			var(--ui-wave-warm, var(--v01-wave-lemon));
	}

	.mj-post-title-link:hover,
	.mj-post-title-link:focus-visible {
		color: var(--mj-accent-ink);
		background-size: 0% 6px, 18px 6px;
	}

	.mj-post-title-link.is-warm:hover,
	.mj-post-title-link.is-warm:focus-visible {
		color: var(--mj-lemon-ink);
	}

	.mj-lock-icon {
		display: inline-flex;
		vertical-align: middle;
		margin-left: 0.26rem;
		color: var(--mj-ink-3);
	}

	.mj-post-excerpt {
		margin: 0 0 0.88rem;
		font-size: 0.92rem;
		line-height: 1.78;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		flex: 1;
	}

	.mj-post-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-top: auto;
	}

	.mj-post-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.42rem;
	}

	.mj-read-more {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
		text-decoration: none;
		padding: 0.08rem 0.22rem 0.2rem;
		transition: gap 0.24s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-read-more::after {
		content: "";
		position: absolute;
		left: 0.12rem;
		right: 0.12rem;
		bottom: 0;
		height: 0;
		border-bottom: 1.5px dotted color-mix(in srgb, var(--mj-accent) 72%, transparent);
		transform: scaleX(0);
		transform-origin: left center;
		opacity: 0;
		transition:
			transform 0.36s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.2s ease;
	}

	.mj-read-more:hover,
	.mj-read-more:focus-visible {
		gap: 0.42rem;
	}

	.mj-read-more:hover::after,
	.mj-read-more:focus-visible::after {
		transform: scaleX(1);
		opacity: 1;
	}

	/* 哑光手账相片框（干净实线白框，列表态锁定统一高度） */
	.mj-post-cover {
		position: relative;
		z-index: 2;
		display: block;
		width: 216px;
		height: 142px;
		align-self: center;
		padding: 5px;
		border-radius: 10px;
		background-color: var(--mj-paper);
		border: 1px solid var(--mj-border);
		box-shadow: 0 4px 10px -5px rgba(72, 48, 36, 0.16);
		overflow: hidden;
		flex-shrink: 0;
	}

	.mj-posts-flow.is-grid .mj-post-cover {
		width: 100%;
		height: auto;
		align-self: stretch;
		aspect-ratio: 16 / 9;
	}

	.mj-post-cover img {
		width: 100%;
		height: 100%;
		border-radius: 6px;
		object-fit: cover;
		display: block;
		transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-post-cover:hover img {
		transform: scale(1.045);
	}

	.mj-empty-posts {
		padding: 2.4rem 1.5rem;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.7rem;
		color: var(--mj-ink-2);
	}

	.mj-empty-posts img {
		filter: var(--mj-sticker-shadow);
	}

	.mj-reset-filter-btn {
		padding: 0.44rem 0.96rem;
		border-radius: 8px;
		color: var(--mj-accent-ink);
		font-size: 0.82rem;
		font-weight: 700;
	}

	/* 底部翻页条：与右侧「查看全部归档」统一的马卡龙虚线圆形翻页键，悬停切点线 */
	.mj-pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-top: 1.45rem;
		padding-top: 0.92rem;
		border-top: 1px dashed var(--mj-border);
	}

	.mj-page-pills {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.44rem;
	}

	.mj-page-btn {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.26rem;
		height: 2.26rem;
		padding: 0;
		border-radius: 999px;
		border: 1.5px dashed var(--mj-stitch-card);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-mono);
		font-size: 0.84rem;
		font-weight: 700;
		box-shadow: none;
		cursor: pointer;
		transition:
			transform 0.18s var(--v01-ease),
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.mj-page-btn:hover:not(:disabled),
	.mj-page-btn:focus-visible:not(:disabled) {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.05);
		box-shadow: none;
	}

	.mj-page-btn:active:not(:disabled) {
		transform: scale(0.94);
	}

	/* 当前页：马卡龙柔彩底 + 强调色虚线圆环（无厚重纯色填充） */
	.mj-page-btn.is-current {
		border: 1.5px dashed color-mix(in srgb, var(--mj-accent) 68%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 82%, var(--mj-paper));
		color: var(--mj-accent-ink);
		font-weight: 800;
		box-shadow: none;
	}

	.mj-page-btn:disabled {
		opacity: 0.34;
		cursor: not-allowed;
	}

	.mj-archive-link {
		gap: 0.34rem;
		padding: 0.44rem 0.92rem;
		border-radius: 8px;
		color: var(--mj-ink-2);
		font-size: 0.8rem;
		font-weight: 700;
		text-decoration: none;
	}

	@media (max-width: 900px) {
		.mj-projects-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 720px) {
		.mj-projects-grid,
		.mj-posts-flow.is-grid {
			grid-template-columns: 1fr;
		}
		.mj-post-card {
			display: flex;
			flex-direction: column-reverse;
			gap: 0.85rem;
			padding: 1rem 1.05rem 1rem 2.55rem;
		}
		.mj-post-cover {
			width: 100%;
			height: auto;
			align-self: stretch;
			aspect-ratio: 16 / 9;
		}
	}
</style>