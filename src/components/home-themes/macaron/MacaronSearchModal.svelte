<script lang="ts">
import { tick, untrack } from "svelte";
import { hasActiveBlockingModal } from "@/core/overlayCoordinator";
import {
	acquireSiteModalHandle,
	isTopSiteModalHandle,
	type ModalLayerHandle,
	navigateSite,
} from "@/core/siteActions";
import { acquireDocumentScrollLockHandle } from "@/core/siteOverlayState.svelte";
import {
	fetchPostSearchIndex,
	getCachedPostSearchIndex,
	querySiteMetadataSearch,
	resolveSearchModalKeydownAction,
	type SiteSearchResultItem,
} from "@/services/searchService";
import { findFamilyNeutralFallbackControl } from "@/utils/floating-panel-utils";
import { shellDataStore } from "../services/shellDataStore.svelte";
import { CURATED_SEARCH_EMPTY_STICKER } from "./curatedStickers";
import MacaronIcon from "./MacaronIcon.svelte";
import type { MacaronPost, MacaronProject } from "./types";

interface Props {
	open: boolean;
	posts?: MacaronPost[];
	projects?: MacaronProject[];
	onClose: () => void;
}

let { open, posts = [], projects = [], onClose }: Props = $props();

let query = $state("");
let activeIndex = $state(0);
let inputEl: HTMLInputElement | null = $state(null);
let overlayEl: HTMLDivElement | null = $state(null);
let dialogEl: HTMLDivElement | null = $state(null);
let listEl: HTMLDivElement | null = $state(null);
let previousActiveEl: HTMLElement | null = null;
let lastDialogEl: HTMLDivElement | null = null;
let activeModalHandle: ModalLayerHandle | null = null;
let wasOpen = false;
let skipFocusRestore = false;

function isElementVisible(
	el: HTMLElement | null | undefined,
): el is HTMLElement {
	if (
		!el?.isConnected ||
		typeof window === "undefined" ||
		el.closest("[inert]")
	) {
		return false;
	}
	const style = window.getComputedStyle(el);
	return (
		style.display !== "none" &&
		style.visibility !== "hidden" &&
		el.getClientRects().length > 0
	);
}

function getVisibleFocusables(root: HTMLElement): HTMLElement[] {
	return Array.from(
		root.querySelectorAll<HTMLElement>(
			'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
		),
	).filter(isElementVisible);
}

// 子页面未内联全量 posts 时，优先复用 shellDataStore（首页已注水），否则首次打开按需懒加载 /api/allPostMeta.json
const initialCachedPosts = getCachedPostSearchIndex();
let remotePosts = $state<MacaronPost[]>(initialCachedPosts ?? []);
let remoteStatus = $state<"idle" | "loading" | "ready" | "error">(
	initialCachedPosts ? "ready" : "idle",
);

const effectivePosts = $derived(
	posts.length > 0
		? posts
		: shellDataStore.data?.posts?.length
			? shellDataStore.data.posts
			: remotePosts,
);
const effectiveProjects = $derived(
	projects.length > 0 ? projects : (shellDataStore.data?.projects ?? []),
);

let remoteFetchSeq = 0;

function ensureRemotePosts(forceRetry = false) {
	if (posts.length > 0 || shellDataStore.data?.posts?.length) return;
	const cached = getCachedPostSearchIndex();
	if (!forceRetry && cached) {
		remoteFetchSeq += 1;
		remotePosts = cached;
		remoteStatus = "ready";
		return;
	}
	if (!forceRetry && (remoteStatus === "loading" || remoteStatus === "ready")) {
		return;
	}
	const seq = ++remoteFetchSeq;
	remoteStatus = "loading";
	void fetchPostSearchIndex(forceRetry)
		.then((list) => {
			if (seq !== remoteFetchSeq) return;
			remotePosts = list;
			remoteStatus = "ready";
		})
		.catch(() => {
			if (seq !== remoteFetchSeq) return;
			remoteStatus = "error";
		});
}

function closeForNavigation() {
	skipFocusRestore = true;
	previousActiveEl = null;
	onClose();
}

function handleLinkClick(e: MouseEvent) {
	if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
		return;
	}
	setTimeout(closeForNavigation, 0);
}

const results = $derived.by<SiteSearchResultItem[]>(() => {
	// 弹窗关闭时短路，零无效数组过滤与映射开销
	if (!open) return [];
	return querySiteMetadataSearch({
		query,
		posts: effectivePosts,
		projects: effectiveProjects,
	});
});

$effect(() => {
	if (typeof document === "undefined") return;
	if (open) {
		wasOpen = true;
		skipFocusRestore = false;
		untrack(() => ensureRemotePosts());
		previousActiveEl =
			document.activeElement instanceof HTMLElement &&
			document.activeElement !== document.body &&
			document.activeElement !== document.documentElement
				? document.activeElement
				: null;
		const modalRoot = untrack(() => overlayEl ?? dialogEl);
		lastDialogEl = modalRoot;
		const modalHandle = acquireSiteModalHandle(
			"site-search",
			"site-overlay",
			modalRoot,
		);
		activeModalHandle = modalHandle;
		const scrollHandle = acquireDocumentScrollLockHandle(
			"site-search",
			modalRoot,
		);
		activeIndex = 0;
		void tick().then(() => {
			if (!open) return;
			if (isElementVisible(inputEl)) {
				inputEl.focus({ preventScroll: true });
			}
		});
		return () => {
			modalHandle.release();
			if (activeModalHandle === modalHandle) {
				activeModalHandle = null;
			}
			scrollHandle.release();
		};
	}
	query = "";
	if (wasOpen) {
		wasOpen = false;
		if (!skipFocusRestore) {
			if (isElementVisible(previousActiveEl)) {
				previousActiveEl.focus({ preventScroll: true });
			} else {
				const fallbackControl = findFamilyNeutralFallbackControl(lastDialogEl);
				fallbackControl?.focus({ preventScroll: true });
			}
		}
	}
	skipFocusRestore = false;
	previousActiveEl = null;
	lastDialogEl = null;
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
	const target = e.target instanceof Node ? e.target : null;
	const activeNode =
		typeof document !== "undefined" && document.activeElement instanceof Node
			? document.activeElement
			: null;
	const effectiveTarget = target ?? activeNode;
	const action = resolveSearchModalKeydownAction(e, {
		open,
		hasBlockingModal: hasActiveBlockingModal(document),
		isTopModal: activeModalHandle
			? isTopSiteModalHandle(activeModalHandle.id)
			: true,
		targetIsInput: Boolean(inputEl && effectiveTarget === inputEl),
		targetInList: Boolean(
			listEl && effectiveTarget && listEl.contains(effectiveTarget),
		),
		resultsLength: results.length,
		activeIndex,
	});

	if (action.kind === "ignore" || action.kind === "passthrough") {
		return;
	}

	if (action.kind === "close") {
		e.preventDefault();
		onClose();
		return;
	}

	if (action.kind === "trap-tab" && dialogEl) {
		const focusables = getVisibleFocusables(dialogEl);
		if (focusables.length === 0) {
			e.preventDefault();
			if (isElementVisible(dialogEl)) {
				dialogEl.focus({ preventScroll: true });
			}
			return;
		}
		const first = focusables[0];
		const last = focusables[focusables.length - 1];
		const active =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		if (!active || !dialogEl.contains(active) || !focusables.includes(active)) {
			e.preventDefault();
			(e.shiftKey ? last : first).focus({ preventScroll: true });
		} else if (e.shiftKey && active === first) {
			e.preventDefault();
			last.focus({ preventScroll: true });
		} else if (!e.shiftKey && active === last) {
			e.preventDefault();
			first.focus({ preventScroll: true });
		}
		return;
	}

	if (action.kind === "move-active") {
		e.preventDefault();
		activeIndex = action.nextIndex;
		if (action.focusResult && listEl) {
			const nextItem = listEl.querySelector<HTMLElement>(
				`[data-result-index="${action.nextIndex}"]`,
			);
			if (isElementVisible(nextItem)) {
				nextItem.focus({ preventScroll: true });
			}
		}
		return;
	}

	if (action.kind === "navigate-active") {
		const item = results[action.index];
		if (!item) return;
		e.preventDefault();
		const activeHref = item.url;
		closeForNavigation();
		navigateSite(activeHref);
	}
}

$effect(() => {
	if (!open || typeof document === "undefined") return;
	document.addEventListener("keydown", handleKeydown);
	document.addEventListener("swup:content:replace", closeForNavigation);
	return () => {
		document.removeEventListener("keydown", handleKeydown);
		document.removeEventListener("swup:content:replace", closeForNavigation);
	};
});
</script>

{#if open}
	<div
		bind:this={overlayEl}
		class="mj-search-overlay"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div
			bind:this={dialogEl}
			class="mj-search-dialog"
			role="dialog"
			aria-modal="true"
			aria-label="站内搜索"
			tabindex="-1"
		>
			<div class="mj-search-scallop" aria-hidden="true"></div>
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
				<button type="button" class="ui-btn mj-esc-btn" data-variant="soft" onclick={onClose}>ESC</button>
			</div>

			<div class="mj-search-body">
				<div class="mj-search-meta">
					<span class="mj-search-status">
						<span>{query.trim() ? `找到 ${results.length} 条结果` : "推荐阅读"}</span>
						{#if effectivePosts.length === 0 && remoteStatus === "loading"}
							<span class="mj-search-hint">· 正在加载文章索引…</span>
						{:else if effectivePosts.length === 0 && remoteStatus === "error"}
							<button
								type="button"
								class="mj-search-retry"
								onclick={() => ensureRemotePosts(true)}
							>
								索引加载失败，点击重试
							</button>
						{/if}
					</span>
					<a
						href="/search/"
						class="mj-full-search-link"
						onclick={handleLinkClick}
					>
						全文搜索
						<MacaronIcon name="arrow-right" size={13} />
					</a>
				</div>

				{#if results.length === 0}
					<div class="mj-search-empty">
						<img
							src={CURATED_SEARCH_EMPTY_STICKER}
							alt=""
							width="68"
							height="68"
							loading="lazy"
							decoding="async"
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
								onfocus={() => (activeIndex = i)}
								onclick={handleLinkClick}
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
		z-index: 1100;
		background: rgba(34, 24, 28, 0.38);
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding: min(12vh, 5.5rem) 1rem 1.5rem;
	}

	.mj-search-dialog {
		position: relative;
		width: min(100%, 38.5rem);
		max-height: 76vh;
		display: flex;
		flex-direction: column;
		border-radius: 0 0 18px 18px;
		border: 1px solid var(--mj-border-strong);
		border-top: none;
		background-color: var(--ui-panel-bg, var(--mj-paper));
		background-image: var(--ui-paper-grain, none);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-float);
		overflow: visible;
		animation: mjModalIn 0.24s var(--ui-ease, cubic-bezier(0.22, 1, 0.36, 1));
	}

	.mj-search-scallop {
		position: absolute;
		top: -10px;
		left: -1px;
		right: -1px;
		height: 11px;
		background-image: var(--ui-scallop-top, none);
		background-repeat: repeat-x;
		background-size: 20px 11px;
		pointer-events: none;
	}

	@keyframes mjModalIn {
		from {
			opacity: 0;
			transform: translateY(-8px) scale(0.97);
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
		padding: 0.85rem 0.98rem;
		border-bottom: 1px solid var(--mj-border);
		background-color: var(--ui-panel-bg, var(--mj-paper));
		border-radius: 5px 5px 0 0;
		transition: border-bottom-color 0.18s ease;
	}

	.mj-search-input-row:focus-within {
		border-bottom-color: var(--mj-accent);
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
		background: transparent;
		color: var(--mj-ink-2);
		box-shadow: none;
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			color 0.18s ease,
			transform 0.2s var(--ui-ease, cubic-bezier(0.25, 0.1, 0.25, 1));
	}

	.mj-clear-btn:hover,
	.mj-clear-btn:focus-visible {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
		transform: scale(1.04);
		box-shadow: none;
	}

	.mj-clear-btn:active {
		transform: scale(0.96);
	}

	.mj-esc-btn {
		padding: 0.22rem 0.52rem;
		border-radius: 6px;
		font-family: var(--mj-font-mono);
		font-size: 0.69rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.mj-search-body {
		overflow-y: auto;
		padding: 0.75rem 0.9rem 1rem;
		border-radius: 0 0 16px 16px;
	}

	.mj-search-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.15rem 0.35rem 0.6rem;
		font-size: 0.76rem;
		color: var(--mj-ink-3);
	}

	.mj-search-status {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-width: 0;
	}

	.mj-search-hint {
		opacity: 0.85;
	}

	.mj-search-retry {
		padding: 0;
		border: none;
		background: transparent;
		color: var(--mj-accent-ink);
		font-size: inherit;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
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
		gap: 0.42rem;
	}

	.mj-search-item {
		position: relative;
		display: block;
		padding: 0.72rem 0.85rem;
		border-radius: 12px;
		border: none;
		background: transparent;
		text-decoration: none;
		color: var(--mj-ink);
		box-shadow: none;
		transition: background-color 0.18s ease;
	}

	.mj-search-item.is-active,
	.mj-search-item:hover {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 65%, var(--mj-paper));
		box-shadow: none;
	}

	.mj-search-item-top {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.25rem;
	}

	.mj-kind-pill {
		flex-shrink: 0;
		padding: 0.1rem 0.44rem;
		border-radius: 5px;
		border: 1px solid color-mix(in srgb, var(--mj-sky) 45%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-sky-soft) 68%, var(--mj-paper));
		color: var(--mj-sky-ink);
		font-size: 0.7rem;
		font-weight: 700;
	}

	.mj-kind-pill.is-proj {
		border-color: color-mix(in srgb, var(--mj-mint) 45%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-mint-soft) 68%, var(--mj-paper));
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
		filter: var(--mj-sticker-shadow);
	}
</style>