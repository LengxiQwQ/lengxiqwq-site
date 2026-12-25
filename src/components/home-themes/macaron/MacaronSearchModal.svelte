<script lang="ts">
import { onMount, tick } from "svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import type { MacaronPost, MacaronProject } from "./types";

interface Props {
	open: boolean;
	posts: MacaronPost[];
	projects: MacaronProject[];
	onClose: () => void;
}

let { open, posts, projects, onClose }: Props = $props();

let query = $state("");
let activeIndex = $state(0);
let inputEl: HTMLInputElement | null = $state(null);
let dialogEl: HTMLDivElement | null = $state(null);
let listEl: HTMLDivElement | null = $state(null);
let previousActiveEl: HTMLElement | null = null;

const QUICK_ROUTES = [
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
];

interface SearchResultItem {
	id: string;
	title: string;
	desc: string;
	url: string;
	kind: string;
	meta?: string;
}

const results = $derived.by<SearchResultItem[]>(() => {
	const q = query.trim().toLowerCase();
	if (!q) {
		const topPosts = posts.slice(0, 4).map((p) => ({
			id: `post-${p.id}`,
			title: p.title,
			desc: p.description,
			url: p.url,
			kind: p.category || "文章",
			meta: p.published,
		}));
		const topProjects = projects.slice(0, 2).map((pr) => ({
			id: `proj-${pr.id}`,
			title: pr.title,
			desc: pr.description,
			url: pr.url,
			kind: "项目",
			meta: pr.statusLabel,
		}));
		return [...topProjects, ...topPosts];
	}

	const matchedProjects = projects
		.filter((pr) => {
			const hay =
				`${pr.title} ${pr.description} ${pr.tags.join(" ")}`.toLowerCase();
			return hay.includes(q);
		})
		.map((pr) => ({
			id: `proj-${pr.id}`,
			title: pr.title,
			desc: pr.description,
			url: pr.url,
			kind: "项目",
			meta: pr.tags.slice(0, 2).join(" · "),
		}));

	const matchedPosts = posts
		.filter((p) => {
			const hay =
				`${p.title} ${p.description} ${p.category} ${p.tags.join(" ")}`.toLowerCase();
			return hay.includes(q);
		})
		.map((p) => ({
			id: `post-${p.id}`,
			title: p.title,
			desc: p.description,
			url: p.url,
			kind: p.category || "文章",
			meta: p.published,
		}));

	const matchedRoutes = QUICK_ROUTES.filter((r) =>
		`${r.title} ${r.desc}`.toLowerCase().includes(q),
	).map((r) => ({
		id: `route-${r.url}`,
		title: r.title,
		desc: r.desc,
		url: r.url,
		kind: r.kind,
	}));

	return [...matchedProjects, ...matchedPosts, ...matchedRoutes];
});

$effect(() => {
	if (typeof document === "undefined") return;
	if (open) {
		previousActiveEl = document.activeElement as HTMLElement | null;
		const prevOverflow = document.documentElement.style.overflow;
		document.documentElement.style.overflow = "hidden";
		activeIndex = 0;
		void tick().then(() => inputEl?.focus());
		return () => {
			document.documentElement.style.overflow = prevOverflow;
		};
	}
	query = "";
	if (previousActiveEl && typeof previousActiveEl.focus === "function") {
		previousActiveEl.focus();
		previousActiveEl = null;
	}
});

$effect(() => {
	if (activeIndex >= results.length) {
		activeIndex = Math.max(0, results.length - 1);
	}
});

// 键盘上下切换时确保当前选中条目自动滚动进列表视口
$effect(() => {
	const idx = activeIndex;
	if (!open || !listEl) return;
	const item = listEl.querySelector<HTMLElement>(
		`[data-result-index="${idx}"]`,
	);
	item?.scrollIntoView({ block: "nearest" });
});

function handleKeydown(e: KeyboardEvent) {
	if (!open) return;
	// 放行中文输入法组合态，避免按回车选词时误跳转
	if (e.isComposing || e.keyCode === 229) return;
	if (e.key === "Escape") {
		e.preventDefault();
		onClose();
	} else if (e.key === "Tab" && dialogEl) {
		const focusables = dialogEl.querySelectorAll<HTMLElement>(
			'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
		);
		if (focusables.length > 0) {
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			if (e.shiftKey && document.activeElement === first) {
				e.preventDefault();
				last.focus();
			} else if (!e.shiftKey && document.activeElement === last) {
				e.preventDefault();
				first.focus();
			}
		}
	} else if (e.key === "ArrowDown") {
		e.preventDefault();
		if (results.length > 0) activeIndex = (activeIndex + 1) % results.length;
	} else if (e.key === "ArrowUp") {
		e.preventDefault();
		if (results.length > 0) {
			activeIndex = (activeIndex - 1 + results.length) % results.length;
		}
	} else if (e.key === "Enter" && results[activeIndex]) {
		e.preventDefault();
		const activeLink = listEl?.querySelector<HTMLAnchorElement>(
			`a[data-result-index="${activeIndex}"]`,
		);
		if (activeLink) {
			activeLink.click();
		} else {
			window.location.href = results[activeIndex].url;
			onClose();
		}
	}
}

onMount(() => {
	document.addEventListener("keydown", handleKeydown);
	return () => document.removeEventListener("keydown", handleKeydown);
});
</script>

{#if open}
	<div class="mj-search-overlay" role="presentation" onclick={onClose}>
		<div
			bind:this={dialogEl}
			class="mj-search-dialog"
			role="dialog"
			aria-modal="true"
			aria-label="站内搜索"
			onclick={(e) => e.stopPropagation()}
		>
			<div class="mj-search-input-row">
				<span class="mj-search-icon"><MacaronIcon name="search" size={17} /></span>
				<div class="mj-search-input-wrap">
					<input
						bind:this={inputEl}
						bind:value={query}
						type="search"
						class="mj-search-input"
						placeholder="搜索文章标题、标签、项目或页面..."
						autocomplete="off"
					/>
				</div>
				{#if query}
					<button
						type="button"
						class="mj-clear-btn"
						aria-label="清空搜索词"
						onclick={() => {
							query = "";
							inputEl?.focus();
						}}
					>
						<MacaronIcon name="close" size={14} />
					</button>
				{/if}
				<button type="button" class="mj-esc-btn" onclick={onClose}>ESC</button>
			</div>

			<div class="mj-search-body">
				<div class="mj-search-meta">
					<span>{query.trim() ? `找到 ${results.length} 条结果` : "推荐阅读"}</span>
					<a href="/search/" class="mj-full-search-link" onclick={onClose}>
						全文搜索
						<MacaronIcon name="arrow-right" size={13} />
					</a>
				</div>

				{#if results.length === 0}
					<div class="mj-search-empty">
						<img
							src="/assets/stickers/miku/miku_思考中.webp"
							alt=""
							width="64"
							height="64"
							class="mj-empty-sticker"
						/>
						<p>没有找到关于「{query}」的内容，换个关键词试试？</p>
					</div>
				{:else}
					<div bind:this={listEl} class="mj-search-list" role="listbox">
						{#each results as item, i (item.id)}
							<a
								href={item.url}
								data-result-index={i}
								class="mj-search-item"
								class:is-active={i === activeIndex}
								role="option"
								aria-selected={i === activeIndex}
								onmouseenter={() => (activeIndex = i)}
								onclick={onClose}
							>
								<div class="mj-search-item-top">
									<span class="mj-kind-pill" class:is-proj={item.kind === "项目"}>{item.kind}</span>
									<span class="mj-search-item-title">{item.title}</span>
									{#if item.meta}
										<span class="mj-search-item-meta mj-tabular">{item.meta}</span>
									{/if}
								</div>
								{#if item.desc}
									<p class="mj-search-item-desc">{item.desc}</p>
								{/if}
							</a>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.mj-search-overlay {
		position: fixed;
		inset: 0;
		z-index: 150;
		background: rgba(34, 24, 28, 0.38);
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding: min(12vh, 5.5rem) 1rem 1.5rem;
	}

	.mj-search-dialog {
		width: min(100%, 38rem);
		max-height: 76vh;
		display: flex;
		flex-direction: column;
		border-radius: 24px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		box-shadow: var(--mj-shadow-float);
		overflow: hidden;
		animation: mjModalIn 0.18s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjModalIn {
		from {
			opacity: 0;
			transform: translateY(-8px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	.mj-search-input-row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.82rem 0.95rem;
		border-bottom: 1.5px dashed var(--mj-border);
		background: var(--mj-paper-warm);
		transition: border-bottom-color 0.18s ease, background-color 0.18s ease;
	}

	.mj-search-input-row:focus-within {
		border-bottom-color: color-mix(in srgb, var(--mj-accent) 52%, var(--mj-border));
	}

	.mj-search-icon {
		display: inline-flex;
		color: var(--mj-accent-ink);
		flex-shrink: 0;
	}

	.mj-search-input-wrap {
		flex: 1;
		min-width: 0;
		height: 1.5rem;
		display: flex;
		align-items: center;
		overflow: hidden;
	}

	.mj-search-input {
		width: 100%;
		border: none;
		outline: none;
		box-shadow: none;
		background: transparent;
		color: var(--mj-ink);
		font-size: 0.875rem;
		line-height: 1.45;
		caret-color: var(--mj-accent);
		appearance: none;
		-webkit-appearance: none;
	}

	.mj-search-input:focus,
	.mj-search-input:focus-visible {
		outline: none !important;
		box-shadow: none !important;
	}

	.mj-search-input::-webkit-search-decoration,
	.mj-search-input::-webkit-search-cancel-button,
	.mj-search-input::-webkit-search-results-button,
	.mj-search-input::-webkit-search-results-decoration {
		-webkit-appearance: none;
		appearance: none;
		display: none;
	}

	/* 触摸/移动设备：真实字号保持 16px 防止 iOS Safari 自动放大，同时用 0.875 缩放保持精致 14px 视觉字号 */
	@media (max-width: 767px), (hover: none) and (pointer: coarse) {
		.mj-search-input {
			font-size: 16px !important;
			width: 114.2857%;
			flex-shrink: 0;
			transform: scale(0.875);
			transform-origin: left center;
		}
	}

	.mj-search-input::placeholder {
		color: var(--mj-ink-3);
	}

	.mj-clear-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.65rem;
		height: 1.65rem;
		border-radius: 999px;
		border: none;
		background: var(--mj-paper-inset);
		color: var(--mj-ink-2);
		cursor: pointer;
	}

	.mj-esc-btn {
		padding: 0.22rem 0.5rem;
		border-radius: 8px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper);
		color: var(--mj-ink-3);
		font-family: var(--mj-font-mono);
		font-size: 0.7rem;
		cursor: pointer;
	}

	.mj-search-body {
		overflow-y: auto;
		padding: 0.75rem 0.9rem 1rem;
	}

	.mj-search-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.15rem 0.35rem 0.6rem;
		font-size: 0.76rem;
		color: var(--mj-ink-3);
	}

	.mj-full-search-link {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		color: var(--mj-accent-ink);
		font-weight: 600;
		text-decoration: none;
	}

	.mj-search-list {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.mj-search-item {
		display: block;
		padding: 0.72rem 0.85rem;
		border-radius: 15px;
		border: 1px solid transparent;
		background: transparent;
		text-decoration: none;
		color: var(--mj-ink);
		transition: background-color 0.14s ease, border-color 0.14s ease;
	}

	.mj-search-item.is-active,
	.mj-search-item:hover {
		background: var(--mj-accent-soft);
		border-color: color-mix(in srgb, var(--mj-accent) 32%, transparent);
	}

	.mj-search-item-top {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.25rem;
	}

	.mj-kind-pill {
		flex-shrink: 0;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
		background: var(--mj-sky-soft);
		color: var(--mj-sky-ink);
		font-size: 0.7rem;
		font-weight: 700;
	}

	.mj-kind-pill.is-proj {
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	.mj-search-item-title {
		font-weight: 700;
		font-size: 0.92rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mj-search-item-meta {
		margin-left: auto;
		flex-shrink: 0;
		font-size: 0.72rem;
		color: var(--mj-ink-3);
	}

	.mj-search-item-desc {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.55;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.mj-search-empty {
		padding: 2rem 1rem;
		text-align: center;
		color: var(--mj-ink-2);
		font-size: 0.88rem;
	}

	.mj-empty-sticker {
		margin: 0 auto 0.65rem;
		border-radius: 16px;
		border: 3px solid #fff;
		box-shadow: var(--mj-shadow-sm);
	}
</style>
