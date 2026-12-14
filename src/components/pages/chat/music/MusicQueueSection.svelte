<script lang="ts">
import ChatTooltip from "../ChatTooltip.svelte";
import type { QueueEntry, RotationQueueItem } from "../chatTypes";
import type { ChatMusicTrack } from "../musicTypes";
import { formatClockSeconds } from "../services/format";
import { stripSiteSuffix } from "../services/identity";
import { createVirtualWindowMemo } from "../virtualWindow";
import { resolveMusicThumbUrl } from "./musicHelpers";
import { useMusicPanel } from "./musicPanelState.svelte";

interface Props {
	variant?: "player" | "search";
	scrollContainer?: HTMLDivElement | null;
}

const { variant = "player", scrollContainer = null }: Props = $props();

const mp = useMusicPanel();
const { session, music, engine } = mp.chat;

const VIRTUAL_ROTATION_THRESHOLD = 12;
const VIRTUAL_ROTATION_OVERSCAN = 6;
const VIRTUAL_ROTATION_STEP = 4;
const rotationWindowMemo = createVirtualWindowMemo<RotationQueueItem>();

let rotationScrollEl: HTMLDivElement | null = $state(null);
let rotationListHostEl: HTMLDivElement | null = $state(null);
let rotationScrollTop = $state(0);
let rotationViewportH = $state(320);
let rotationHostOffsetTop = 0;
let lastRotationLoadCheck = Number.NEGATIVE_INFINITY;

function measureRotationHostOffset(el: HTMLElement | null): void {
	if (!el || !rotationListHostEl) {
		rotationHostOffsetTop = 0;
		return;
	}
	rotationHostOffsetTop = Math.max(
		0,
		rotationListHostEl.getBoundingClientRect().top -
			el.getBoundingClientRect().top +
			el.scrollTop,
	);
}

function maybeLoadMoreRotation(el: HTMLElement): void {
	const now = performance.now();
	if (now - lastRotationLoadCheck >= 150) {
		lastRotationLoadCheck = now;
		const { scrollTop, scrollHeight, clientHeight } = el;
		if (scrollHeight - (scrollTop + clientHeight) < 260) {
			void mp.loadMoreRotationQueue();
		}
	}
}

$effect(() => {
	if (variant !== "player") return;
	const el = rotationScrollEl;
	if (!el) {
		rotationScrollTop = 0;
		mp.isUserBrowsingRotation = false;
		return;
	}
	if (el.clientHeight > 0) rotationViewportH = el.clientHeight;
	const observer = new ResizeObserver(() => {
		if (el.clientHeight > 0) rotationViewportH = el.clientHeight;
	});
	observer.observe(el);
	return () => observer.disconnect();
});

$effect(() => {
	if (variant !== "search" || mp.queueTab !== "rotation") {
		if (variant === "search") {
			rotationScrollTop = 0;
			mp.isUserBrowsingRotation = false;
		}
		return;
	}
	const el = scrollContainer;
	if (!el) return;

	const syncOffsets = () => {
		if (el.clientHeight > 0) rotationViewportH = el.clientHeight;
		measureRotationHostOffset(el);
	};

	const syncFromContainer = () => {
		if (el.clientHeight > 0 && el.clientHeight !== rotationViewportH) {
			rotationViewportH = el.clientHeight;
		}
		const relTop = Math.max(0, el.scrollTop - rotationHostOffsetTop);
		rotationScrollTop = relTop;
		mp.isUserBrowsingRotation = relTop > 40;
		maybeLoadMoreRotation(el);
	};

	syncOffsets();
	syncFromContainer();
	el.addEventListener("scroll", syncFromContainer, { passive: true });
	const observer = new ResizeObserver(() => {
		syncOffsets();
		syncFromContainer();
	});
	observer.observe(el);
	if (rotationListHostEl) observer.observe(rotationListHostEl);
	return () => {
		el.removeEventListener("scroll", syncFromContainer);
		observer.disconnect();
	};
});

$effect(() => {
	if (variant !== "search" || mp.queueTab !== "rotation") return;
	void mp.displayedBrowseTracks.length;
	void mp.isSearching;
	void mp.searchFallbackNotice;
	void mp.searchError;
	const el = scrollContainer;
	if (!el) return;
	measureRotationHostOffset(el);
	const relTop = Math.max(0, el.scrollTop - rotationHostOffsetTop);
	rotationScrollTop = relTop;
});

$effect(() => {
	void mp.rotationResetSeq;
	rotationScrollTop = 0;
	mp.isUserBrowsingRotation = false;
	if (variant === "player") {
		rotationScrollEl?.scrollTo({ top: 0 });
	} else if (scrollContainer && rotationListHostEl) {
		measureRotationHostOffset(scrollContainer);
		if (scrollContainer.scrollTop > rotationHostOffsetTop) {
			scrollContainer.scrollTo({ top: rotationHostOffsetTop });
		}
	}
});

function handleRotationScroll(): void {
	if (!rotationScrollEl) return;
	rotationScrollTop = rotationScrollEl.scrollTop;
	mp.isUserBrowsingRotation = rotationScrollTop > 40;
	maybeLoadMoreRotation(rotationScrollEl);
}

const rotationVirtual = $derived.by(() => {
	const list = mp.displayedRotationQueue;
	const len = list.length;
	const rowH = Math.max(44, mp.playlistRowHeight);
	if (len <= VIRTUAL_ROTATION_THRESHOLD) {
		return rotationWindowMemo(list, `${len}:0:${len}:${rowH}`, () => ({
			items: list,
			start: 0,
			topSpacerPx: 0,
			bottomSpacerPx: 0,
		}));
	}
	const viewH = Math.max(200, rotationViewportH);
	const rawStart =
		Math.floor(rotationScrollTop / rowH) - VIRTUAL_ROTATION_OVERSCAN;
	const steppedStart = Math.max(
		0,
		Math.floor(rawStart / VIRTUAL_ROTATION_STEP) * VIRTUAL_ROTATION_STEP,
	);
	const visibleCount =
		Math.ceil(viewH / rowH) +
		VIRTUAL_ROTATION_OVERSCAN * 2 +
		VIRTUAL_ROTATION_STEP;
	const start = steppedStart;
	const end = Math.min(len, start + visibleCount);
	return rotationWindowMemo(list, `${len}:${start}:${end}:${rowH}`, () => ({
		items: list.slice(start, end),
		start,
		topSpacerPx: start * rowH,
		bottomSpacerPx: Math.max(0, (len - end) * rowH),
	}));
});

const rotationBadgeCount = $derived(
	mp.rotationPoolTotal || mp.rotationDeckTotal,
);

const hasAnyQueueItem = $derived(
	mp.queue.length > 0 || mp.displayedRotationQueue.length > 0,
);

const playerQueueFixedHeight = $derived(
	mp.playerPaneMode === "queue" ||
		(mp.playerPaneMode === "split" && hasAnyQueueItem),
);
</script>

{#snippet queuedPlayButton(item: QueueEntry)}
  {@const votes = item.playVotes ?? []}
  {@const voted = Boolean(session.currentUser && votes.includes(session.currentUser.userKey))}
  {@const direct = !mp.currentPlay || mp.canDirectSkip}
  {@const action = direct ? "切到" : voted ? "取消投票切到" : "投票切到"}
  {@const isSwitching = mp.switchingQueueUid === item.uid}
  <button
    type="button"
    class="chat-queue-play-btn {voted ? 'is-voted' : ''} {!direct && votes.length > 0 && !isSwitching ? 'has-votes' : ''}"
    aria-label={isSwitching ? `正在切到 ${item.track.title}...` : `${action} ${item.track.title}${!direct ? `，${votes.length}/2 票` : ""}`}
    aria-pressed={!direct ? voted : undefined}
    disabled={isSwitching || music.isSkippingTrack}
    onclick={() => mp.handlePlayQueuedAction(item.uid)}
  >
    {#if isSwitching}
      <svg class="w-3.5 h-3.5 shrink-0 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      </svg>
    {:else}
      {#if !direct && votes.length > 0}
        {#key votes.length}<span class="chat-queue-vote-count" aria-hidden="true">{votes.length}/2</span>{/key}
      {/if}
      <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="m7.07 18.62 8.43-5.95c.56-.39.56-1.24 0-1.64L7.07 5.08c-.65-.46-1.57 0-1.57.8v11.94c0 .8.92 1.26 1.57.8zM17 6c.55 0 1 .45 1 1v10c0 .55-.45 1-1 1s-1-.45-1-1V7c0-.55.45-1 1-1z" />
      </svg>
    {/if}
  </button>
{/snippet}

{#snippet queuedTrackRow(item: QueueEntry)}
  {@const cleanReqName = stripSiteSuffix(item.requesterName) || item.requesterName}
  {@const queueMenuContext = {
    source: "queue" as const,
    queueEntry: item,
    requesterKey: item.requesterKey,
    requesterName: cleanReqName,
  }}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="flex items-center gap-2 py-1.5 px-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
    oncontextmenu={(event) => mp.handleTrackRowContextMenu(event, item.track, queueMenuContext)}
    onpointerdown={(event) => mp.handleTrackRowPointerDown(event, item.track, queueMenuContext)}
    onpointermove={(event) => mp.handleTrackRowPointerMove(event)}
    onpointerup={() => mp.cancelTrackLongPress()}
    onpointercancel={() => mp.cancelTrackLongPress()}
    onclickcapture={(event) => mp.handleTrackClickCapture(event)}
  >
    <div class="chat-music-thumb-small w-8 h-8 rounded-md overflow-hidden shrink-0 bg-(--primary)/10 flex items-center justify-center">
      {#if item.track.cover}
        <img src={resolveMusicThumbUrl(item.track.cover)} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
      {:else}
        <span class="text-[10px] text-(--primary)">♪</span>
      {/if}
    </div>
    <div class="flex-1 min-w-0">
      <div class="text-[13.5px] xl:text-[13px] font-bold text-[var(--deep-text)] truncate">
        {item.track.title}
      </div>
      <div class="text-[12px] xl:text-[11px] text-[var(--chat-meta-color)] truncate">
        {item.track.artist} ·
        {#if item.track.rotationReplacement}
          <span title={'替代《' + item.track.rotationReplacement.title + '》'}>替代《{item.track.rotationReplacement.title}》 · </span>
        {/if}
        {#if item.requesterKey}
          <button
            type="button"
            class="p-0 border-none bg-transparent text-inherit hover:text-[var(--primary)] cursor-pointer text-[12px] xl:text-[11px] inline"
            onclick={() => mp.openRequesterProfile(item.requesterKey, cleanReqName)}
            title={`点歌人：${cleanReqName}`}
          >
            {cleanReqName}
          </button>
        {:else}
          <span title={`点歌人：${cleanReqName}`}>{cleanReqName}</span>
        {/if}
      </div>
    </div>

    <div class="flex items-center gap-1.5 shrink-0">
      {@render queuedPlayButton(item)}
      {#if mp.canRemoveEntry(item)}
        <button
          type="button"
          class="chat-queue-icon-btn chat-queue-row-action"
          onclick={() => engine.removeQueue(item.uid)}
          aria-label={`移除 ${item.track.title}`}
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      {:else}
        <span class="chat-queue-row-action" aria-hidden="true"></span>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet rotationTrackRow(item: RotationQueueItem)}
  {@const platform = item.sourcePlatform || item.id.split(":")[0]}
  {@const toTrack: ChatMusicTrack = {
    id: item.id,
    provider: platform === "qqmusic" ? "qq" : platform,
    sourceId: item.sourceTrackId || item.id.replace(/^[a-z_]+:/i, ""),
    sourcePlatform: platform,
    sourceTrackId: item.sourceTrackId,
    isrc: item.isrc,
    playlistId: item.sourcePlaylistId,
    title: item.title,
    artist: item.artist,
    album: item.album || "",
    durationSec: item.durationSec || 0,
    cover: item.pic || "",
  }}
  {@const action = music.rotationAction?.entryId === (item.entryId ?? item.id) ? music.rotationAction : undefined}
  {@const isCurrent = item.entryId ? mp.currentPlay?.track.id === item.id : mp.isTrackCurrent(toTrack)}
  {@const rotationMenuContext = {
    source: "rotation" as const,
    rotationItem: item,
    playlistId: item.sourcePlaylistId,
    playlistTitle: item.sourcePlaylistTitle,
  }}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="chat-music-track-row flex items-center gap-2 py-1.5 px-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors overflow-hidden"
    oncontextmenu={(event) => mp.handleTrackRowContextMenu(event, toTrack, rotationMenuContext)}
    onpointerdown={(event) => mp.handleTrackRowPointerDown(event, toTrack, rotationMenuContext)}
    onpointermove={(event) => mp.handleTrackRowPointerMove(event)}
    onpointerup={() => mp.cancelTrackLongPress()}
    onpointercancel={() => mp.cancelTrackLongPress()}
    onclickcapture={(event) => mp.handleTrackClickCapture(event)}
  >
    <div class="chat-music-thumb-small w-8 h-8 rounded-md overflow-hidden shrink-0 bg-(--primary)/10 flex items-center justify-center">
      {#if item.pic}
        <img src={resolveMusicThumbUrl(item.pic)} alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" />
      {:else}
        <span class="text-[10px] text-(--primary)">♪</span>
      {/if}
    </div>
    <div class="flex-1 min-w-0">
      <div class="text-[13.5px] xl:text-[13px] font-bold text-[var(--deep-text)] truncate" title={item.title}>
        {item.title}
      </div>
      <div class="text-[12px] xl:text-[11px] text-[var(--chat-meta-color)] truncate flex items-center gap-1.5">
        <span class="truncate">{item.artist}</span>
        {#if item.durationSec}
          <span class="shrink-0 opacity-75">· {formatClockSeconds(item.durationSec)}</span>
        {/if}
      </div>
    </div>

    {#if item.sourcePlaylistTitle}
      {#if item.sourcePlaylistId}
        <button
          type="button"
          class="shrink-0 flex items-center justify-center self-center px-1.5 py-1 rounded bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 text-[var(--chat-meta-color)] hover:text-(--primary) text-[10.5px] xl:text-[10px] leading-tight text-center max-w-[96px] xl:max-w-[110px] line-clamp-2 border-none cursor-pointer transition-colors"
          onclick={() => mp.openPlaylistFromPlayer(item.sourcePlaylistId)}
          title={`查看歌单《${item.sourcePlaylistTitle}》`}
        >
          {item.sourcePlaylistTitle}
        </button>
      {:else}
        <span
          class="shrink-0 flex items-center justify-center self-center px-1.5 py-1 rounded bg-black/5 dark:bg-white/10 text-[var(--chat-meta-color)] text-[10.5px] xl:text-[10px] leading-tight text-center max-w-[96px] xl:max-w-[110px] line-clamp-2 select-text"
          title={item.sourcePlaylistTitle}
        >
          {item.sourcePlaylistTitle}
        </span>
      {/if}
    {/if}

    <div class="flex items-center gap-1.5 shrink-0">
      {#if isCurrent}
        <span
          class="chat-queue-play-btn bg-(--primary)/12 text-[var(--chat-accent-text)]"
          aria-label="播放中"
        >
          <span class="chat-eq-bars" aria-hidden="true">
            <span class="chat-eq-bar"></span>
            <span class="chat-eq-bar"></span>
            <span class="chat-eq-bar"></span>
          </span>
        </span>
      {:else}
        {@const isSwitching = Boolean(action?.pending)}
        <button
          type="button"
          class="chat-queue-play-btn"
          aria-label={isSwitching ? `正在切到 ${item.title}...` : `播放 ${item.title}`}
          disabled={Boolean(music.rotationAction?.pending) || music.isSkippingTrack}
          onclick={(event) =>
            engine.playRotationTrack(
              item,
              event.currentTarget.parentElement ?? event.currentTarget,
            )}
        >
          {#if isSwitching}
            <svg class="w-3.5 h-3.5 shrink-0 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
            </svg>
          {:else}
            <svg class="w-3.5 h-3.5 fill-current ml-0.5" viewBox="0 0 24 24" aria-hidden="true">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
          {/if}
        </button>
      {/if}

      <button
        type="button"
        class="chat-queue-icon-btn chat-queue-row-action"
        onclick={() => mp.handleRemoveRotationTrackAction(item)}
        aria-label={`移除 ${item.title}`}
      >
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  </div>

  {#if action && !action.pending}
    <div class="flex flex-wrap items-center gap-x-2 px-2 pb-1 text-xs text-[var(--chat-meta-color)]">
      <span role="status">{action.message || (action.offer ? "已找到可选版本" : "")}</span>
      {#if action.offer}
        <button
          type="button"
          class="btn-regular rounded-md px-2 py-1.5 font-medium text-[var(--chat-accent-text)]"
          onclick={() => engine.openRotationOffer()}
        >
          查看可播版本
        </button>
      {:else if action.code === "SOURCE_TEMPORARY"}
        <button
          type="button"
          class="btn-regular rounded-md px-2 py-1.5 font-medium text-[var(--chat-accent-text)]"
          onclick={(event) =>
            engine.playRotationTrack(
              item,
              event.currentTarget.parentElement ?? event.currentTarget,
            )}
        >
          重试
        </button>
      {:else if action.code === "NO_SOURCE"}
        <button
          type="button"
          class="btn-regular rounded-md px-2 py-1.5 font-medium text-[var(--chat-accent-text)]"
          onclick={() => {
            mp.switchMusicTab("search");
            mp.searchQuery = [item.title, item.artist].filter(Boolean).join(" ");
            mp.submitSearch();
          }}
        >
          搜索这首歌
        </button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet rotationListContent()}
  {#if rotationVirtual.topSpacerPx > 0}
    <div style="height: {rotationVirtual.topSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
  {/if}
  <div class="chat-music-track-list" style="contain: layout style;">
    {#each rotationVirtual.items as rItem (rItem.entryId ?? rItem.id)}
      {@render rotationTrackRow(rItem)}
    {/each}
  </div>
  {#if rotationVirtual.bottomSpacerPx > 0}
    <div style="height: {rotationVirtual.bottomSpacerPx}px; flex-shrink: 0;" aria-hidden="true"></div>
  {/if}

  {#if mp.isRotationLoadingMore}
    <div class="py-2.5 flex items-center justify-center gap-2 text-xs text-[var(--chat-meta-color)]">
      <svg class="w-3.5 h-3.5 animate-spin text-(--primary)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
      <span>正在加载更多轮播...</span>
    </div>
  {:else if mp.rotationQueueLoadError}
    <div class="py-2 text-center">
      <button
        type="button"
        class="text-xs text-red-500 hover:underline bg-transparent border-none p-0 cursor-pointer"
        onclick={() => void mp.loadMoreRotationQueue()}
      >
        {mp.rotationQueueLoadError}
      </button>
    </div>
  {:else if !mp.rotationHasMore && mp.displayedRotationQueue.length >= 20}
    <div class="py-2 text-center text-[11px] text-[var(--chat-meta-color)]/70">
      已加载全部 {mp.displayedRotationQueue.length} 首轮播预告
    </div>
  {/if}
{/snippet}

{#if variant === "player"}
  <div
    class="chat-music-queue-section min-h-0 flex flex-col border-t border-[var(--chat-divider-color)] pt-2 {mp.playerPaneMode === 'lyrics'
      ? 'pb-2.5'
      : hasAnyQueueItem
        ? 'pb-0'
        : 'pb-3'}"
    style={mp.playerPaneMode === "lyrics"
      ? "flex: 0 0 auto;"
      : mp.playerPaneMode === "split"
        ? hasAnyQueueItem
          ? "flex: 0 0 42%; height: 42%;"
          : "flex: 0 0 auto;"
        : "flex: 1 1 0%;"}
  >
    <div class="flex items-center justify-between gap-2 {mp.playerPaneMode === 'lyrics' ? 'mb-0' : 'mb-1.5'} shrink-0 px-0.5">
      <div class="inline-flex items-center p-0.5 rounded-lg bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 text-[12px] shrink-0">
        <button
          type="button"
          class="inline-flex items-center px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer {mp.queueTab === 'request' ? 'bg-white dark:bg-neutral-800 text-[var(--deep-text)] shadow-xs' : 'text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]'}"
          onclick={() => {
            mp.selectQueueTab("request");
            if (mp.playerPaneMode === "lyrics") mp.playerPaneMode = "split";
          }}
        >
          点播{#if mp.queue.length > 0}<span class="tabular-nums">：{mp.queue.length} 首</span>{/if}
        </button>
        <button
          type="button"
          class="inline-flex items-center px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer {mp.queueTab === 'rotation' ? 'bg-white dark:bg-neutral-800 text-[var(--deep-text)] shadow-xs' : 'text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]'}"
          onclick={() => {
            mp.selectQueueTab("rotation");
            if (mp.playerPaneMode === "lyrics") mp.playerPaneMode = "split";
          }}
        >
          轮播{#if rotationBadgeCount > 0}<span class="tabular-nums">：{rotationBadgeCount} 首</span>{/if}
        </button>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        {#if mp.queueTab === "rotation" && mp.rotationQueue.length > 0}
          <ChatTooltip text="重新洗牌轮播队列">
            <button
              type="button"
              disabled={mp.isShufflingRotation}
              class="chat-queue-icon-btn w-7! h-7! shrink-0 aspect-square disabled:opacity-40 disabled:cursor-not-allowed!"
              aria-label="重新洗牌轮播队列"
              onclick={() => mp.triggerShuffleRotation()}
            >
              <svg
                class="w-3.5 h-3.5 {mp.isShufflingRotation ? 'animate-spin' : ''}"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.1"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
            </button>
          </ChatTooltip>
        {:else if mp.queueTab === "request" && mp.queue.length > 0}
          <span class="text-[11px] text-[var(--chat-meta-color)]">优先播放</span>
        {/if}

        <ChatTooltip text={mp.playerPaneModeLabel}>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg active:scale-95 transition-colors border-none bg-transparent cursor-pointer {mp.playerPaneMode !== 'split' ? 'text-(--primary)' : 'text-[var(--chat-meta-color)] hover:text-(--primary)'}"
            aria-label={mp.playerPaneModeLabel}
            onclick={() => mp.cyclePlayerPaneMode()}
          >
            {#if mp.playerPaneMode === "split"}
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <line x1="3" y1="13" x2="21" y2="13" />
                <line x1="7" y1="8.5" x2="17" y2="8.5" />
                <line x1="7" y1="16.5" x2="15" y2="16.5" />
              </svg>
            {:else if mp.playerPaneMode === "lyrics"}
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="7" y1="10.5" x2="17" y2="10.5" />
                <line x1="5" y1="15" x2="19" y2="15" />
                <line x1="8" y1="19.5" x2="16" y2="19.5" />
              </svg>
            {:else}
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z" />
              </svg>
            {/if}
          </button>
        </ChatTooltip>
      </div>
    </div>

    {#if mp.playerPaneMode !== "lyrics"}
      {#if mp.queueTab === "request"}
        {#if mp.queue.length === 0}
          <div class="{playerQueueFixedHeight ? 'flex-1 min-h-0' : 'h-[7.25rem]'} flex flex-col items-center justify-center gap-1.5 text-center px-3 py-3">
            {#if mp.currentPlay?.isFallback}
              <span class="text-[13.5px] xl:text-[12px] font-medium text-[var(--deep-text)]">
                正在歌单轮播
              </span>
              <span class="text-[12px] xl:text-[11px] text-[var(--chat-meta-color)] leading-relaxed">
                点播为空时顺次轮播 · 随时点歌立即插播
              </span>
              {#if mp.rotationQueue.length > 0}
                <button
                  type="button"
                  class="mt-1 px-3 py-1 text-[12px] rounded-lg font-medium transition-all border border-[var(--primary)]/35 bg-[var(--primary)]/10 text-(--primary) hover:bg-[var(--primary)]/20 cursor-pointer active:scale-95 inline-flex items-center gap-1"
                  onclick={() => mp.selectQueueTab("rotation")}
                >
                  查看轮播预告
                </button>
              {/if}
            {:else}
              <span class="text-[13px] xl:text-[12px] text-[var(--chat-meta-color)]">
                暂无待播歌曲
              </span>
              {#if mp.rotationQueue.length > 0}
                <button
                  type="button"
                  class="mt-1 px-3 py-1 text-[12px] rounded-lg font-medium transition-all border border-[var(--primary)]/35 bg-[var(--primary)]/10 text-(--primary) hover:bg-[var(--primary)]/20 cursor-pointer active:scale-95 inline-flex items-center gap-1"
                  onclick={() => mp.selectQueueTab("rotation")}
                >
                  查看轮播预告
                </button>
              {:else}
                <button
                  type="button"
                  class="mt-1 px-3 py-1 text-[12px] rounded-lg font-medium transition-all border border-[var(--primary)]/35 bg-[var(--primary)]/10 text-(--primary) hover:bg-[var(--primary)]/20 cursor-pointer active:scale-95 inline-flex items-center gap-1"
                  onclick={() => mp.switchMusicTab("search")}
                >
                  去点歌
                </button>
              {/if}
            {/if}
          </div>
        {:else}
          <div class="chat-virtual-scroll chat-music-queue-scroll flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-1 pb-2">
            {#each mp.queue as item (item.uid)}
              {@render queuedTrackRow(item)}
            {/each}
          </div>
        {/if}
      {:else}
        {#if mp.displayedRotationQueue.length === 0}
          <div class="{playerQueueFixedHeight ? 'flex-1 min-h-0' : 'h-[7.25rem]'} flex flex-col items-center justify-center gap-1.5 text-center px-3 py-3">
            <span class="text-[13px] xl:text-[12px] text-[var(--chat-meta-color)]">
              {mp.rotationEmptyMessage}
            </span>
            <button
              type="button"
              class="mt-1 px-3 py-1 text-[12px] rounded-lg font-medium transition-all {!session.currentUser || mp.isWalineLoggedIn
                ? 'border border-[var(--primary)]/35 bg-[var(--primary)]/10 text-(--primary) hover:bg-[var(--primary)]/20 cursor-pointer active:scale-95'
                : 'border border-[var(--chat-divider-color)] bg-transparent text-[var(--chat-meta-color)] opacity-40 cursor-not-allowed!'}"
              aria-disabled={session.currentUser && !mp.isWalineLoggedIn ? "true" : undefined}
              aria-label="设置轮播歌单"
              onclick={() => mp.openRotationSettings()}
            >
              设置轮播歌单
            </button>
          </div>
        {:else}
          <div
            bind:this={rotationScrollEl}
            class="chat-virtual-scroll flex-1 min-h-0 overflow-y-auto custom-scrollbar pb-2"
            onscroll={handleRotationScroll}
          >
            {@render rotationListContent()}
          </div>
        {/if}
      {/if}
    {/if}
  </div>
{:else}
  <div>
    <div class="flex items-center justify-between mb-1.5 shrink-0 px-0.5">
      <div class="inline-flex items-center p-0.5 rounded-lg bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 text-[12px]">
        <button
          type="button"
          class="inline-flex items-center px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer {mp.queueTab === 'request' ? 'bg-white dark:bg-neutral-800 text-[var(--deep-text)] shadow-xs' : 'text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]'}"
          onclick={() => mp.selectQueueTab("request")}
        >
          点播{#if mp.queue.length > 0}<span class="tabular-nums">：{mp.queue.length} 首</span>{/if}
        </button>
        <button
          type="button"
          class="inline-flex items-center px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer {mp.queueTab === 'rotation' ? 'bg-white dark:bg-neutral-800 text-[var(--deep-text)] shadow-xs' : 'text-[var(--chat-meta-color)] hover:text-[var(--deep-text)]'}"
          onclick={() => mp.selectQueueTab("rotation")}
        >
          轮播{#if rotationBadgeCount > 0}<span class="tabular-nums">：{rotationBadgeCount} 首</span>{/if}
        </button>
      </div>

      {#if mp.queueTab === "rotation"}
        {#if mp.rotationQueue.length > 0}
          <ChatTooltip text="重新洗牌轮播队列">
            <button
              type="button"
              disabled={mp.isShufflingRotation}
              class="chat-queue-icon-btn w-7! h-7! shrink-0 aspect-square disabled:opacity-40 disabled:cursor-not-allowed!"
              aria-label="重新洗牌轮播队列"
              onclick={() => mp.triggerShuffleRotation()}
            >
              <svg
                class="w-3.5 h-3.5 {mp.isShufflingRotation ? 'animate-spin' : ''}"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.1"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
            </button>
          </ChatTooltip>
        {/if}
      {:else if mp.queue.length > 0}
        <span class="text-[11px] text-[var(--chat-meta-color)]">优先播放</span>
      {/if}
    </div>

    {#if mp.queueTab === "request"}
      {#if mp.queue.length === 0}
        <div class="min-h-[88px] flex flex-col items-center justify-center gap-1.5 text-center px-3 py-4 text-[13px] xl:text-[12px] text-[var(--chat-meta-color)]">
          <span>暂无点播歌曲，点播为空时将顺序轮播</span>
          {#if mp.rotationQueue.length > 0}
            <button
              type="button"
              class="mt-1 px-3 py-1 text-[12px] rounded-lg font-medium transition-all border border-[var(--primary)]/35 bg-[var(--primary)]/10 text-(--primary) hover:bg-[var(--primary)]/20 cursor-pointer active:scale-95 inline-flex items-center gap-1"
              onclick={() => mp.selectQueueTab("rotation")}
            >
              查看轮播预告
            </button>
          {/if}
        </div>
      {:else}
        <div class="space-y-1">
          {#each mp.queue as item (item.uid)}
            {@render queuedTrackRow(item)}
          {/each}
        </div>
      {/if}
    {:else}
      {#if mp.displayedRotationQueue.length === 0}
        <div class="min-h-[88px] flex flex-col items-center justify-center gap-1.5 text-center px-3 py-4 text-[13px] xl:text-[12px] text-[var(--chat-meta-color)]">
          <span>{mp.rotationEmptyMessage}</span>
          <button
            type="button"
            class="mt-1 px-3 py-1 text-[12px] rounded-lg font-medium transition-all {!session.currentUser || mp.isWalineLoggedIn
              ? 'border border-[var(--primary)]/35 bg-[var(--primary)]/10 text-(--primary) hover:bg-[var(--primary)]/20 cursor-pointer active:scale-95'
              : 'border border-[var(--chat-divider-color)] bg-transparent text-[var(--chat-meta-color)] opacity-40 cursor-not-allowed!'}"
            aria-disabled={session.currentUser && !mp.isWalineLoggedIn ? "true" : undefined}
            aria-label="设置轮播歌单"
            onclick={() => mp.openRotationSettings()}
          >
            设置轮播歌单
          </button>
        </div>
      {:else}
        <div bind:this={rotationListHostEl}>
          {@render rotationListContent()}
        </div>
      {/if}
    {/if}
  </div>
{/if}
