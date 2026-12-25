<script lang="ts">
import { onMount } from "svelte";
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
let currentPage = $state(Math.max(1, initialPage || 1));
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
				{#each featuredProjects as proj, idx (proj.id)}
					{@const extraSiteLink = proj.links?.find((l) => !l.disabled && l.kind === "site")}
					<article class="mj-journal-sheet mj-project-card">
						<span
							class={`mj-tape mj-proj-tape ${idx === 0 ? "mj-tape-pink" : "mj-tape-mint"}`}
							aria-hidden="true"
						></span>

						<a href={proj.url} class="mj-project-cover">
							{#if proj.image}
								<img src={proj.image} alt={proj.title} loading="lazy" decoding="async" />
							{/if}
							<!-- 纸质穿孔小吊牌价签状态标 -->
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

	<!-- 2. 博客文章阅读流（端正、高对比、留白充裕） -->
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
							{p}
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

		<div class="mj-filter-strip">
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

				<button type="button" class="mj-mini-action" aria-label="搜索文章" onclick={onOpenSearch}>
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
					src="/assets/stickers/miku/miku_仰头呆看.webp"
					alt=""
					width="68"
					height="68"
				/>
				<p>这组标签下面还没记笔记，点下方重置即可看全部手账~</p>
				<button
					type="button"
					class="mj-reset-filter-btn"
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
				{#each paginatedPosts as post (post.id)}
					<article class="mj-journal-sheet mj-post-card" class:is-pinned={post.pinned}>
						{#if post.pinned}
							<span class="mj-tape mj-tape-lemon mj-pin-corner-tape" aria-hidden="true"></span>
						{/if}

						<div class="mj-post-main">
							<div class="mj-post-meta-top">
								{#if post.pinned}
									<span class="mj-pinned-seal">置顶</span>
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
								<a href={post.url}>
									{post.title}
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
											class="mj-post-tag"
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

		<!-- 翻页书签条 -->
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
						{p}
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

			<a href="/archive/" class="mj-archive-link">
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

	.mj-top-pager {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		margin-bottom: 0.04rem;
		flex-shrink: 0;
	}

	.mj-top-page-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.68rem;
		height: 1.68rem;
		padding: 0 0.36rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
		transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
	}

	.mj-top-page-btn:hover:not(:disabled) {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-top-page-btn.is-current {
		background: var(--mj-accent-soft);
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
		font-weight: 800;
	}

	.mj-top-page-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	/* 精选项目货架（双列舒展展示，完整呈现标签与 GitHub Star） */
	.mj-projects-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.05rem;
	}

	.mj-project-card {
		display: flex;
		flex-direction: column;
		padding: 0.76rem;
		border-radius: 6px;
	}

	.mj-project-card:hover {
		transform: translateY(-3px);
	}

	/* 胶带错落斜贴：左卡左上斜贴、右卡顶偏右斜贴，告别千篇一律居中贴 */
	.mj-proj-tape {
		top: -9px;
		left: 18px;
		width: 64px;
		height: 17px;
		transform: rotate(-10deg);
	}

	.mj-project-card:nth-child(2n) .mj-proj-tape {
		left: auto;
		right: 22px;
		transform: rotate(9deg);
	}

	.mj-project-cover {
		position: relative;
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
		transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-project-card:hover .mj-project-cover img {
		transform: scale(1.04);
	}

	/* 纸质穿孔货架小吊牌（端正摆放，悬停轻柔微浮，不歪头） */
	.mj-hang-tag {
		position: absolute;
		top: 9px;
		right: 9px;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.18rem 0.52rem 0.18rem 0.4rem;
		border-radius: 3px 8px 8px 3px;
		background: var(--mj-paper);
		border: 1px solid var(--mj-border-strong);
		box-shadow: 0 3px 8px rgba(48, 34, 28, 0.16);
		color: var(--mj-mint-ink);
		font-size: 0.68rem;
		font-weight: 700;
		transition: transform 0.22s ease;
	}

	.mj-project-card:hover .mj-hang-tag {
		transform: translateY(-1.5px);
	}

	.mj-hang-tag.is-dev {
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
		display: flex;
		flex-direction: column;
		flex: 1;
		padding: 0.78rem 0.28rem 0.18rem;
	}

	.mj-project-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.mj-project-title {
		font-family: var(--mj-font-display);
		font-size: 1.04rem;
		font-weight: 700;
		color: var(--mj-ink);
		text-decoration: none;
		line-height: 1.4;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		background-image: linear-gradient(var(--mj-marker), var(--mj-marker));
		background-repeat: no-repeat;
		background-position: 0 82%;
		background-size: 0% 0.44em;
		transition: color 0.18s ease, background-size 0.36s var(--mj-ease-paper);
	}

	.mj-project-card:hover .mj-project-title,
	.mj-project-title:hover {
		color: var(--mj-accent-ink);
		background-size: 100% 0.44em;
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
		gap: 0.32rem;
		margin-top: 0.45rem;
	}

	.mj-mini-tag {
		padding: 0.12rem 0.46rem;
		border-radius: 5px;
		background: var(--mj-paper-warm);
		border: 1px solid var(--mj-border);
		color: var(--mj-ink-2);
		font-size: 0.7rem;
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
		border-top: 1px dashed var(--mj-border);
	}

	.mj-project-links {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
	}

	/* 马卡龙纸品双段式 GitHub Star 徽章（对齐原版结构，支持实时刷新） */
	.mj-gh-star-pill {
		display: inline-flex;
		align-items: stretch;
		border-radius: 8px;
		border: 1px solid color-mix(in srgb, var(--mj-accent) 42%, var(--mj-border));
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.74rem;
		font-weight: 700;
		text-decoration: none;
		overflow: hidden;
		transition:
			border-color 0.16s ease,
			background-color 0.16s ease,
			transform 0.16s ease;
	}

	.mj-gh-star-pill:hover {
		border-color: var(--mj-accent);
		transform: translateY(-1px);
	}

	.mj-gh-star-main {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.24rem 0.52rem 0.24rem 0.55rem;
	}

	.mj-gh-star-sep {
		width: 1px;
		background: color-mix(in srgb, var(--mj-accent) 32%, transparent);
	}

	.mj-gh-star-num {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		padding: 0.24rem 0.52rem;
		background: color-mix(in srgb, var(--mj-accent) 14%, transparent);
		font-family: var(--mj-font-mono);
		font-weight: 700;
	}

	.mj-gh-star-pill:hover .mj-gh-star-num {
		background: color-mix(in srgb, var(--mj-accent) 24%, transparent);
	}

	.mj-proj-ext-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		padding: 0.24rem 0.55rem;
		border-radius: 8px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 600;
		text-decoration: none;
		transition: border-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
	}

	.mj-proj-ext-pill:hover {
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
		transform: translateY(-1px);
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
		transition: gap 0.18s ease;
	}

	.mj-project-card:hover .mj-proj-detail-link {
		gap: 0.24rem;
	}

	/* 筛选索引条 */
	.mj-articles-section {
		scroll-margin-top: calc(var(--mj-nav-h) + 1.2rem);
	}

	.mj-filter-strip {
		position: relative;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.54rem 0.72rem;
		border-radius: 6px;
		background: transparent;
		border: none;
		margin-bottom: 1rem;
	}

	.mj-filter-strip::before {
		content: "";
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: 6px;
		background: var(--mj-paper);
		filter:
			url("#mj-paper-edge")
			drop-shadow(0 2px 7px rgba(84, 58, 42, 0.055));
		pointer-events: none;
	}

	:global(html.dark) .mj-filter-strip::before {
		box-shadow: inset 0 0 0 1px rgba(255, 245, 240, 0.06);
		filter:
			url("#mj-paper-edge")
			drop-shadow(0 3px 10px rgba(4, 2, 10, 0.28));
	}

	.mj-filter-pills {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.32rem;
	}

	/* 恢复文章筛选区原本清爽简洁的按钮样式 */
	.mj-filter-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		height: 1.95rem;
		padding: 0 0.74rem;
		border-radius: 6px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
	}

	.mj-filter-pill:hover {
		background: var(--mj-paper-warm);
		color: var(--mj-ink);
	}

	.mj-filter-pill.is-active {
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		border-color: color-mix(in srgb, var(--mj-accent) 40%, transparent);
	}

	.mj-pill-count {
		font-family: var(--mj-font-mono);
		font-size: 0.69rem;
		opacity: 0.76;
	}

	.mj-filter-actions {
		display: flex;
		align-items: center;
		gap: 0.38rem;
	}

	.mj-mini-action {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		height: 1.95rem;
		padding: 0 0.6rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		font-size: 0.75rem;
		font-weight: 600;
		cursor: pointer;
		transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
	}

	.mj-mini-action:hover {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-view-switch {
		display: inline-flex;
		padding: 2px;
		border-radius: 7px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper-inset);
	}

	.mj-view-btn {
		width: 1.72rem;
		height: 1.65rem;
		border-radius: 5px;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.mj-view-btn.is-active {
		background: var(--mj-paper);
		color: var(--mj-accent-ink);
		box-shadow: var(--mj-shadow-sm);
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
		padding: 0.2rem 0.6rem;
		border-radius: 6px;
		border: 1px solid color-mix(in srgb, var(--mj-accent) 42%, transparent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.76rem;
		font-weight: 600;
		cursor: pointer;
	}

	.mj-active-chip.is-tag {
		background: var(--mj-lavender-soft);
		color: var(--mj-lavender-ink);
		border-color: color-mix(in srgb, var(--mj-lavender) 45%, transparent);
	}

	/* 摊开手账单页文章流 */
	.mj-posts-flow {
		display: flex;
		flex-direction: column;
		gap: 1.05rem;
	}

	.mj-posts-flow.is-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
	}

	.mj-post-card {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 216px;
		gap: 1.25rem;
		padding: 1.25rem 1.35rem;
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
		padding: 1rem 1.1rem 1.15rem;
	}

	.mj-post-card:hover {
		transform: translateY(-2.5px);
	}

	.mj-post-card.is-pinned {
		--mj-sheet-bg: color-mix(in srgb, var(--mj-lemon-note) 32%, var(--mj-paper));
	}

	.mj-pin-corner-tape {
		top: -9px;
		right: 26px;
		width: 62px;
		height: 17px;
		transform: rotate(9deg);
	}

	.mj-post-main {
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

	.mj-pinned-seal {
		padding: 0.08rem 0.42rem;
		border-radius: 4px;
		border: 1.5px dashed var(--mj-seal);
		color: var(--mj-seal-ink);
		font-family: var(--mj-font-display);
		font-size: 0.68rem;
		font-weight: 700;
	}

	.mj-post-cat {
		padding: 0.1rem 0.5rem;
		border-radius: 5px;
		border: none;
		background: var(--mj-sky-soft);
		color: var(--mj-sky-ink);
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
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

	/* 文章标题荧光笔逐行扫过效果（Marker Swipe） */
	.mj-post-title a {
		display: inline;
		color: inherit;
		text-decoration: none;
		padding: 0 2px;
		background-image: linear-gradient(var(--mj-marker), var(--mj-marker));
		background-repeat: no-repeat;
		background-position: 0 78%;
		background-size: 0% 0.46em;
		transition: color 0.18s ease, background-size 0.38s var(--mj-ease-paper);
	}

	.mj-post-card.is-pinned .mj-post-title a {
		background-image: linear-gradient(var(--mj-marker-warm), var(--mj-marker-warm));
		background-size: 100% 0.46em;
	}

	.mj-post-card:hover .mj-post-title a,
	.mj-post-title a:focus-visible {
		color: var(--mj-accent-ink);
		background-size: 100% 0.46em;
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

	/* 马卡龙斜纹和纸小胶带标签（长方形标签端正 0deg 摆放，低饱和五色轮换） */
	.mj-post-tag {
		--tag-bg: var(--mj-pink-soft);
		--tag-ink: var(--mj-pink-ink);
		padding: 0.16rem 0.54rem;
		border-radius: 3px;
		border: 1px dashed transparent;
		background-color: var(--tag-bg);
		background-image: var(--mj-tape-stripes);
		color: var(--tag-ink);
		font-size: 0.72rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			transform 0.2s var(--mj-ease-paper),
			border-color 0.16s ease,
			box-shadow 0.18s ease;
	}

	.mj-post-tag:nth-child(5n + 2) {
		--tag-bg: var(--mj-mint-soft);
		--tag-ink: var(--mj-mint-ink);
	}

	.mj-post-tag:nth-child(5n + 3) {
		--tag-bg: var(--mj-sky-soft);
		--tag-ink: var(--mj-sky-ink);
	}

	.mj-post-tag:nth-child(5n + 4) {
		--tag-bg: var(--mj-lemon-soft);
		--tag-ink: var(--mj-lemon-ink);
	}

	.mj-post-tag:nth-child(5n + 5) {
		--tag-bg: var(--mj-lavender-soft);
		--tag-ink: var(--mj-lavender-ink);
	}

	.mj-post-tag:hover {
		transform: translateY(-1.5px) scale(1.03);
		box-shadow: var(--mj-shadow-sm);
	}

	.mj-post-tag.is-selected {
		border-color: var(--mj-accent);
		box-shadow: var(--mj-shadow-sm);
	}

	.mj-read-more {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
		text-decoration: none;
		padding: 0 2px;
		background-image: linear-gradient(var(--mj-marker), var(--mj-marker));
		background-repeat: no-repeat;
		background-position: 0 82%;
		background-size: 0% 0.42em;
		transition: gap 0.18s ease, background-size 0.32s var(--mj-ease-paper);
	}

	.mj-post-card:hover .mj-read-more {
		gap: 0.42rem;
		background-size: 100% 0.42em;
	}

	/* 贴进手账内页的象牙白边相片框（列表态严格锁定统一高度，避免竖屏封面撑高卡片） */
	.mj-post-cover {
		display: block;
		width: 216px;
		height: 142px;
		align-self: center;
		padding: 4px;
		border-radius: 10px;
		background: #fffdf9;
		border: 1px solid var(--mj-border-strong);
		box-shadow: 0 4px 10px -5px rgba(72, 48, 36, 0.2);
		overflow: hidden;
		flex-shrink: 0;
	}

	:global(html.dark) .mj-post-cover {
		background: #2f2838;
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

	.mj-post-card:hover .mj-post-cover img {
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
		border-radius: 14px;
		border: 3px solid #fff;
		box-shadow: var(--mj-shadow-sm);
	}

	.mj-reset-filter-btn {
		padding: 0.45rem 1rem;
		border-radius: 999px;
		border: 1px solid var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.82rem;
		font-weight: 700;
		cursor: pointer;
		transition: background-color 0.15s ease, transform 0.16s ease;
	}

	.mj-reset-filter-btn:hover {
		transform: translateY(-1px);
	}

	/* 翻页书签条（恢复简洁老样式，去深纯色块与硬底影） */
	.mj-pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-top: 1.35rem;
	}

	.mj-page-pills {
		display: inline-flex;
		align-items: center;
		gap: 0.38rem;
	}

	.mj-page-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 2.2rem;
		height: 2.2rem;
		padding: 0 0.6rem;
		border-radius: 8px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.84rem;
		font-weight: 700;
		cursor: pointer;
		transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
	}

	.mj-page-btn:hover:not(:disabled) {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-page-btn.is-current {
		background: var(--mj-accent-soft);
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
		font-weight: 800;
	}

	.mj-page-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.mj-archive-link {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.45rem 0.9rem;
		border-radius: 8px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.8rem;
		font-weight: 600;
		text-decoration: none;
		transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
	}

	.mj-archive-link:hover {
		border-color: var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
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
			padding: 1rem 1.05rem;
		}
		.mj-post-cover {
			width: 100%;
			height: auto;
			align-self: stretch;
			aspect-ratio: 16 / 9;
		}
	}
</style>
