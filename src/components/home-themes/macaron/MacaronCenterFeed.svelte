<script lang="ts">
import { onMount, untrack } from "svelte";
import { CURATED_EMPTY_STICKER } from "./curatedStickers";
import MacaronIcon from "./MacaronIcon.svelte";
import type { MacaronCategory, MacaronPost, MacaronProject } from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	projects: MacaronProject[];
	posts: MacaronPost[];
	categories: MacaronCategory[];
	selectedCategory: string | null;
	selectedTag: string | null;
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
	initialPage,
	onSelectCategory,
	onSelectTag,
	onOpenSearch,
}: Props = $props();

const PAGE_SIZE = 6;

let viewMode = $state<"list" | "grid">("list");
let sortBy = $state<"latest" | "words">("latest");
let currentPage = $state(Math.max(1, untrack(() => initialPage) || 1));
let prevFilterSig: string | null = null;

const featuredProjects = $derived(projects.slice(0, 2));

onMount(() => {
	// 通知全站 GithubCardManager 对懒加载挂载的马卡龙项目 Star 徽章执行实时刷新
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("lengxi:github-stars-refresh"));
	}
});

const filteredPosts = $derived.by(() => {
	let list = posts;
	if (selectedCategory) {
		list = list.filter((p) => p.category === selectedCategory);
	}
	if (selectedTag) {
		list = list.filter((p) => p.tags.includes(selectedTag));
	}
	if (sortBy === "words") {
		return [...list].sort((a, b) => b.words - a.words);
	}
	return list;
});

const totalPages = $derived(
	Math.max(1, Math.ceil(filteredPosts.length / PAGE_SIZE)),
);

const paginatedPosts = $derived.by(() => {
	const safePage = Math.min(currentPage, totalPages);
	const start = (safePage - 1) * PAGE_SIZE;
	return filteredPosts.slice(start, start + PAGE_SIZE);
});

// 仅在筛选或排序真正变化时重置回第 1 页，保留 /2/ 等分页路由的初始页码
$effect(() => {
	const sig = `${selectedCategory ?? ""}|${selectedTag ?? ""}|${sortBy}`;
	if (prevFilterSig === null) {
		prevFilterSig = sig;
		return;
	}
	if (sig !== prevFilterSig) {
		prevFilterSig = sig;
		currentPage = 1;
	}
});

function formatWords(words: number): string {
	if (!words || words <= 0) return "";
	if (words >= 1000) return `${(words / 1000).toFixed(1)}k 字`;
	return `${words} 字`;
}

function goPage(p: number, shouldScroll = true) {
	playZakkaSfx("paper");
	currentPage = Math.max(1, Math.min(totalPages, p));
	if (shouldScroll) {
		const feedEl = document.getElementById("mj-articles-anchor");
		if (feedEl) {
			feedEl.scrollIntoView({ behavior: "smooth", block: "start" });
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
					{@const extraSiteLink = proj.links?.find((l) => !l.disabled && l.kind === "site")}
					<article class="mj-journal-sheet mj-project-card">
						<!-- 对角相纸取景框 L 角标（左上粉彩 + 右下薄荷，悬停静置点亮不缩放） -->
						<div class="mj-viewfinder" aria-hidden="true">
							<svg class="mj-vf-corner is-tl" viewBox="0 0 18 18" width="15" height="15">
								<path d="M2 14V3.5A1.5 1.5 0 0 1 3.5 2H14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
							</svg>
							<svg class="mj-vf-corner is-br" viewBox="0 0 18 18" width="15" height="15">
								<path d="M4 16H14.5A1.5 1.5 0 0 0 16 14.5V4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
							</svg>
						</div>

						<a href={proj.url} class="mj-project-cover">
							{#if proj.image}
								<img src={proj.image} alt={proj.title} loading="lazy" decoding="async" />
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

									{#if extraSiteLink}
										<a
											href={extraSiteLink.url}
											target="_blank"
											rel="noopener noreferrer"
											class="mj-proj-ext-pill"
										>
											<MacaronIcon name="external" size={13} />
											<span>{extraSiteLink.label}</span>
										</a>
									{/if}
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

	<!-- 2. 博客文章阅读流（糖纸波点肌理 + 四角相纸取景框 + 草莓波浪标题线 + 双层蕾丝圆圈分页） -->
	<section id="mj-articles-anchor" class="mj-articles-section" aria-label="博客文章">
		<div class="mj-notebook-divider">
			<h2 class="mj-divider-tag tone-mint">文章随笔</h2>
			<span class="mj-divider-line" aria-hidden="true"></span>
			<span class="mj-divider-count mj-tabular">共 {filteredPosts.length} 篇</span>
			{#if totalPages > 1}
				<nav class="mj-top-pager" aria-label="文章顶部分页">
					<button
						type="button"
						class="mj-top-page-btn"
						disabled={currentPage <= 1}
						aria-label="上一页"
						onclick={() => goPage(currentPage - 1, false)}
					>
						<MacaronIcon name="chevron-left" size={13} />
					</button>
					{#each Array.from({ length: totalPages }, (_, i) => i + 1) as p (p)}
						<button
							type="button"
							class="mj-top-page-btn mj-tabular"
							class:is-current={p === currentPage}
							aria-current={p === currentPage ? "page" : undefined}
							onclick={() => goPage(p, false)}
						>
							<span class="mj-page-num">{p}</span>
						</button>
					{/each}
					<button
						type="button"
						class="mj-top-page-btn"
						disabled={currentPage >= totalPages}
						aria-label="下一页"
						onclick={() => goPage(currentPage + 1, false)}
					>
						<MacaronIcon name="chevron-right" size={13} />
					</button>
				</nav>
			{/if}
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
					class="v01-lace-btn mj-mini-action"
					aria-label={sortBy === "latest" ? "切换按字数排序" : "切换按最新排序"}
					onclick={() => {
						playZakkaSfx("paper");
						sortBy = sortBy === "latest" ? "words" : "latest";
					}}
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
						onclick={() => {
							playZakkaSfx("paper");
							viewMode = "list";
						}}
					>
						<MacaronIcon name="list" size={14} />
					</button>
					<button
						type="button"
						class="mj-view-btn"
						class:is-active={viewMode === "grid"}
						aria-label="双列手账视图"
						onclick={() => {
							playZakkaSfx("paper");
							viewMode = "grid";
						}}
					>
						<MacaronIcon name="grid" size={14} />
					</button>
				</div>

				<button type="button" class="v01-lace-btn mj-mini-action is-icon" aria-label="搜索文章" onclick={onOpenSearch}>
					<MacaronIcon name="search" size={14} />
				</button>
			</div>
		</div>

		{#if selectedTag || selectedCategory}
			<div class="mj-active-filter-bar">
				<span class="mj-active-label">当前筛选：</span>
				{#if selectedCategory}
					<button type="button" class="mj-active-chip" onclick={() => onSelectCategory(null)}>
						<span>分类：{selectedCategory}</span>
						<MacaronIcon name="close" size={12} />
					</button>
				{/if}
				{#if selectedTag}
					<button type="button" class="mj-active-chip is-tag" onclick={() => onSelectTag(null)}>
						<span>#{selectedTag}</span>
						<MacaronIcon name="close" size={12} />
					</button>
				{/if}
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
				<p>这组标签下面还没记笔记，点下方重置即可看全部糖纸手账~</p>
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
					<article class="mj-journal-sheet mj-post-card" class:is-pinned={post.pinned}>
						<!-- 活页纸左侧 3 枚装订打孔 + 粉色竖向边栏线（融合自 V08） -->
						<span class="mj-post-holes" aria-hidden="true"><i></i><i></i><i></i></span>
						<span class="mj-post-margin-line" aria-hidden="true"></span>

						<!-- 右上角 V08 扁平彩色回形针（主要用于文章卡片右上角夹纸） -->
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

						<!-- 对角相纸取景框 L 角标（左上粉彩避让装订孔 + 右下薄荷，悬停静置点亮不缩放） -->
						<div class="mj-viewfinder" aria-hidden="true">
							<svg class="mj-vf-corner is-tl" viewBox="0 0 18 18" width="15" height="15">
								<path d="M2 14V3.5A1.5 1.5 0 0 1 3.5 2H14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
							</svg>
							<svg class="mj-vf-corner is-br" viewBox="0 0 18 18" width="15" height="15">
								<path d="M4 16H14.5A1.5 1.5 0 0 0 16 14.5V4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
							</svg>
						</div>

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
								<img src={post.image} alt={post.title} loading="lazy" decoding="async" />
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
		padding-top: 0.45rem;
	}

	.mj-divider-count {
		margin-bottom: 0.14rem;
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		color: var(--mj-ink-3);
		white-space: nowrap;
	}

	/* 顶部分页：双层蕾丝虚线圆圈（零实心色块） */
	.mj-top-pager {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		margin-bottom: 0.04rem;
		flex-shrink: 0;
	}

	.mj-top-page-btn {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.82rem;
		height: 1.82rem;
		padding: 0;
		border-radius: 999px;
		border: 1.5px dashed var(--v01-lace-outer);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink-2);
		font-family: var(--mj-font-mono);
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			transform 0.24s var(--v01-spring),
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.16s ease,
			box-shadow 0.2s ease;
	}

	.mj-top-page-btn::before {
		content: "";
		position: absolute;
		inset: 2px;
		border-radius: 999px;
		border: 1px dotted var(--v01-lace-inner);
		pointer-events: none;
	}

	.mj-top-page-btn:hover:not(:disabled) {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-accent-soft));
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		transform: scale(1.04);
		box-shadow: 0 2px 5px rgba(84, 58, 42, 0.08);
	}

	.mj-top-page-btn.is-current {
		border-style: dotted;
		border-width: 1.8px;
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-paper) 92%, var(--mj-accent-soft));
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		font-weight: 800;
		box-shadow: 0 2px 5px rgba(84, 58, 42, 0.08);
	}

	.mj-top-page-btn:disabled {
		opacity: 0.34;
		cursor: not-allowed;
	}

	.mj-page-num {
		position: relative;
		z-index: 1;
	}

	/* =====================================================================
	   精选项目卡 & 文章卡：默认沉稳不动（顺从全局 data-mj-card-scale 开关）
	   + 四角蕾丝糖点相纸取景框 L-frame + 仅标题悬停触发的手绘草莓波浪线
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
		padding: 0.88rem;
		border-radius: 8px;
		transition: transform 0.36s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-project-card:hover,
	.mj-post-card:hover {
		z-index: 6;
	}

	/* 对角相纸取景框 L-frame（左上粉彩 + 右下薄荷，固定 inset 仅点亮、零缩放零位移） */
	.mj-viewfinder {
		position: absolute;
		inset: 6px;
		pointer-events: none;
		z-index: 4;
		opacity: 0.24;
		transition: opacity 0.24s ease;
	}

	/* 文章活页卡取景框左侧避开装订打孔与边线，贴齐正文区左上角 */
	.mj-post-card .mj-viewfinder {
		inset: 6px 6px 6px 35px;
	}

	.mj-project-card:hover .mj-viewfinder,
	.mj-post-card:hover .mj-viewfinder {
		opacity: 0.96;
	}

	.mj-vf-corner {
		position: absolute;
		display: block;
	}

	.mj-vf-corner.is-tl {
		top: 0;
		left: 0;
		color: var(--mj-pink);
	}

	.mj-vf-corner.is-br {
		bottom: 0;
		right: 0;
		color: var(--mj-mint);
	}

	.mj-project-cover {
		position: relative;
		z-index: 2;
		display: block;
		aspect-ratio: 16 / 9;
		border-radius: 8px;
		overflow: hidden;
		background: var(--mj-paper-inset);
		border: 1.5px dashed var(--v01-lace-inner);
	}

	.mj-project-cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-project-cover:hover img {
		transform: scale(1.04);
	}

	/* 糖纸穿孔小吊牌状态标 */
	.mj-hang-tag {
		position: absolute;
		top: 9px;
		right: 9px;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.18rem 0.54rem 0.18rem 0.42rem;
		border-radius: 999px;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1.5px dashed var(--mj-mint);
		box-shadow: 0 3px 8px rgba(48, 34, 28, 0.14);
		color: var(--mj-mint-ink);
		font-size: 0.68rem;
		font-weight: 700;
	}

	.mj-hang-tag.is-dev {
		border-color: var(--mj-seal);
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

	/* 项目主标题：悬停标题文字时，纤细轻柔的手绘波浪线通过 clip-path 由左至右平滑书写显现 */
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
		padding-bottom: 5px;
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
		height: 5px;
		background-image: var(--v01-wave-accent);
		background-repeat: repeat-x;
		background-size: 18px 5px;
		clip-path: inset(0 100% 0 0);
		opacity: 0.7;
		pointer-events: none;
		transition:
			clip-path 0.56s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.2s ease;
	}

	.mj-project-title:hover,
	.mj-project-title:focus-visible {
		color: var(--mj-accent-ink);
	}

	.mj-project-title:hover::after,
	.mj-project-title:focus-visible::after {
		clip-path: inset(0 0% 0 0);
		opacity: 0.94;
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
		padding: 0.12rem 0.5rem;
		border-radius: 999px;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1px dashed var(--v01-lace-inner);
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
		border-top: 1px dashed var(--v01-lace-inner);
	}

	.mj-project-links {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
	}

	/* 糖纸双层虚线 GitHub Star 徽章 */
	.mj-gh-star-pill {
		display: inline-flex;
		align-items: stretch;
		border-radius: 999px;
		border: 1.5px dashed color-mix(in srgb, var(--mj-accent) 56%, var(--mj-border-strong));
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-accent-ink);
		font-size: 0.73rem;
		font-weight: 700;
		text-decoration: none;
		overflow: hidden;
		transition:
			border-style 0.16s ease,
			border-color 0.16s ease,
			transform 0.24s var(--v01-spring);
	}

	.mj-gh-star-pill:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		transform: scale(1.04);
	}

	.mj-gh-star-main {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.24rem 0.5rem 0.24rem 0.58rem;
	}

	.mj-gh-star-sep {
		width: 1px;
		border-left: 1px dotted color-mix(in srgb, var(--mj-accent) 48%, transparent);
	}

	.mj-gh-star-num {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		padding: 0.24rem 0.56rem 0.24rem 0.46rem;
		background-image: var(--v01-candy-stripe);
		font-family: var(--mj-font-mono);
		font-weight: 700;
	}

	.mj-proj-ext-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		padding: 0.24rem 0.6rem;
		border-radius: 999px;
		border: 1.5px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 600;
		text-decoration: none;
		transition:
			border-style 0.16s ease,
			border-color 0.16s ease,
			color 0.16s ease,
			transform 0.24s var(--v01-spring);
	}

	.mj-proj-ext-pill:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		transform: scale(1.04);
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
		scroll-margin-top: calc(var(--mj-nav-h) + 1.2rem);
	}

	.mj-filter-strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.58rem 0.78rem;
		margin-bottom: 1rem;
	}

	.mj-filter-strip::after {
		content: "";
		position: absolute;
		inset: 4px;
		border-radius: 4px;
		border: 1px dotted var(--v01-lace-inner);
		pointer-events: none;
	}

	.mj-filter-pills {
		position: relative;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.38rem;
	}

	/* 分类筛选胶囊：糖纸波点 + 双层蕾丝虚线，零实心填充块 */
	.mj-filter-pill {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		height: 1.96rem;
		padding: 0 0.78rem;
		border-radius: 999px;
		border: 1.5px dashed transparent;
		background-color: transparent;
		color: var(--mj-ink-2);
		font-size: 0.81rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.16s ease,
			transform 0.24s var(--v01-spring),
			box-shadow 0.2s ease;
	}

	.mj-filter-pill:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		transform: scale(1.04);
	}

	.mj-filter-pill.is-active {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-accent-soft));
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		font-weight: 700;
		box-shadow: 0 2px 5px rgba(84, 58, 42, 0.07);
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
		gap: 0.4rem;
	}

	.mj-mini-action {
		gap: 0.28rem;
		height: 1.98rem;
		padding: 0 0.68rem;
		border-radius: 999px;
		color: var(--mj-ink-2);
		font-size: 0.75rem;
		font-weight: 700;
	}

	.mj-mini-action.is-icon {
		width: 1.98rem;
		padding: 0;
	}

	.mj-view-switch {
		display: inline-flex;
		padding: 2px;
		border-radius: 999px;
		border: 1.5px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
	}

	.mj-view-btn {
		width: 1.72rem;
		height: 1.66rem;
		border-radius: 999px;
		border: 1px dotted transparent;
		background: transparent;
		color: var(--mj-ink-3);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: color 0.16s ease, border-color 0.16s ease;
	}

	.mj-view-btn:hover {
		color: var(--mj-accent-ink);
	}

	.mj-view-btn.is-active {
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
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
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.65rem;
		border-radius: 999px;
		border: 1.5px dashed var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		font-size: 0.76rem;
		font-weight: 700;
		cursor: pointer;
	}

	.mj-active-chip.is-tag {
		border-color: var(--mj-lavender);
		background-image: var(--v01-candy-stripe-lavender), var(--v01-sugar-dots-dense);
		color: var(--mj-lavender-ink);
	}

	/* 摊开糖纸文章流 */
	.mj-posts-flow {
		display: flex;
		flex-direction: column;
		gap: 1.1rem;
	}

	.mj-posts-flow.is-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.05rem;
	}

	.mj-post-card {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 216px;
		gap: 1.25rem;
		padding: 1.22rem 1.35rem 1.22rem 2.95rem;
		align-items: stretch;
		contain: style;
		transition: transform 0.36s cubic-bezier(0.16, 1, 0.3, 1);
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

	/* 融合 V08 左侧活页装订打孔与清晰红粉竖线 */
	.mj-post-holes {
		position: absolute;
		top: 22px;
		bottom: 22px;
		left: 10px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		pointer-events: none;
		z-index: 3;
	}

	.mj-post-holes i {
		display: block;
		width: 12px;
		height: 12px;
		border-radius: 999px;
		background: var(--v01-hole-fill, var(--mj-bg));
		border: 1.6px solid color-mix(in srgb, var(--v01-hole-ring, var(--mj-border-strong)) 94%, var(--mj-ink-3));
		box-shadow: inset 0 1.5px 3px rgba(64, 42, 32, 0.22);
	}

	.mj-post-margin-line {
		position: absolute;
		top: 7px;
		bottom: 7px;
		left: 31px;
		width: 1.5px;
		background: color-mix(in srgb, var(--mj-pink) 42%, transparent);
		pointer-events: none;
		z-index: 3;
	}

	/* 融合 V08 文章卡片右上角彩色回形针 */
	.mj-post-paperclip {
		position: absolute;
		top: -12px;
		right: 26px;
		z-index: 7;
		display: inline-flex;
		pointer-events: none;
		color: var(--mj-accent);
		transform: rotate(6deg);
		filter: drop-shadow(0 2px 3px rgba(64, 42, 32, 0.16));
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
		padding: 0.1rem 0.54rem;
		border-radius: 999px;
		border: 1px dashed var(--mj-sky);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe-sky);
		color: var(--mj-sky-ink);
		font-size: 0.71rem;
		font-weight: 700;
		cursor: pointer;
		transition: transform 0.2s var(--v01-spring), border-style 0.16s ease;
	}

	.mj-post-cat:hover {
		border-style: dotted;
		transform: scale(1.05);
	}

	.mj-meta-sep {
		opacity: 0.48;
	}

	.mj-post-title {
		margin: 0 0 0.54rem;
		font-family: var(--mj-font-display);
		font-size: 1.14rem;
		font-weight: 700;
		line-height: 1.5;
		color: var(--mj-ink);
	}

	/* 文章主标题：悬停标题文字时，纤细轻柔的手绘波浪线通过 clip-path 由左至右平滑书写显现（绝不横向拉伸变形） */
	.mj-post-title-link {
		position: relative;
		display: inline-block;
		max-width: 100%;
		color: inherit;
		text-decoration: none;
		padding: 0 2px 5px;
		transition: color 0.2s ease;
	}

	.mj-post-title-link::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 5px;
		background-image: var(--v01-wave-accent);
		background-repeat: repeat-x;
		background-size: 18px 5px;
		clip-path: inset(0 100% 0 0);
		opacity: 0.7;
		pointer-events: none;
		transition:
			clip-path 0.56s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.2s ease;
	}

	.mj-post-title-link.is-warm::after {
		background-image: var(--v01-wave-lemon);
	}

	.mj-post-title-link:hover,
	.mj-post-title-link:focus-visible {
		color: var(--mj-accent-ink);
	}

	.mj-post-title-link:hover::after,
	.mj-post-title-link:focus-visible::after {
		clip-path: inset(0 0% 0 0);
		opacity: 0.94;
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

	/* 糖纸蕾丝相片框（列表态严格锁定统一高度） */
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
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1.5px dashed var(--v01-lace-inner);
		box-shadow: 0 4px 10px -5px rgba(72, 48, 36, 0.18);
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
		padding: 0.46rem 1.05rem;
		border-radius: 999px;
		color: var(--mj-accent-ink);
		font-size: 0.82rem;
		font-weight: 700;
	}

	/* 底部翻页条：双层蕾丝虚线圆圈 + 当前页草莓虚线光环（零实心填底！） */
	.mj-pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-top: 1.45rem;
		padding-top: 0.92rem;
		border-top: 1.5px dashed var(--v01-lace-outer);
	}

	.mj-page-pills {
		display: inline-flex;
		align-items: center;
		gap: 0.48rem;
	}

	.mj-page-btn {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.34rem;
		height: 2.34rem;
		padding: 0;
		border-radius: 999px;
		border: 1.5px dashed var(--v01-lace-outer);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-mono);
		font-size: 0.86rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			transform 0.24s var(--v01-spring),
			border-color 0.18s ease,
			border-style 0.18s ease,
			background-color 0.18s ease,
			color 0.16s ease,
			box-shadow 0.2s ease;
	}

	.mj-page-btn:hover:not(:disabled) {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-accent-soft));
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		transform: scale(1.04);
		box-shadow: 0 2px 6px rgba(84, 58, 42, 0.08);
	}

	/* 当前页：清透草莓点线边框 + 柔和糖纸斜纹底（零彩色外阴影、零厚重实心块） */
	.mj-page-btn.is-current {
		border-style: dotted;
		border-width: 1.8px;
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-paper) 92%, var(--mj-accent-soft));
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		font-weight: 800;
		box-shadow: 0 2px 6px rgba(84, 58, 42, 0.08);
	}

	.mj-page-btn:disabled {
		opacity: 0.34;
		cursor: not-allowed;
	}

	.mj-archive-link {
		gap: 0.34rem;
		padding: 0.46rem 0.98rem;
		border-radius: 999px;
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
