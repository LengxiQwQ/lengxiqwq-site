<script module lang="ts">
import { REACTION_CATEGORY_GROUPS, KAOMOJI_PRESETS } from "./emojiCatalog";
import type { EmojiSelection, StickerPack, StickerItem } from "./emojiTypes";
import { tick, untrack, type Snippet } from "svelte";
import { schedulePickerIdle } from "./emojiLoader";
import { preview } from "./preview";
import "./emojiPicker.css";

const batchSize = 24;
let emojiCount = 0;
const emojiGroups = REACTION_CATEGORY_GROUPS.filter(
	(group) => group.id !== "kaomoji",
).map((group) => {
	const start = emojiCount;
	emojiCount += group.emojis.length;
	return { ...group, start };
});
</script>

<script lang="ts">
interface Props {
	variant: "composer" | "reaction" | "comment";
	stickerPacks: StickerPack[];
	open?: boolean;
	onSelect: (selection: EmojiSelection) => void;
	onClose: () => void;
	extraPane?: Snippet<[number]>;
	extraPreview?: Snippet;
	extraCount?: number;
	extraIcon?: string;
	onTabChange?: (tab: string) => void;
	onScroll?: () => void;
}

let {
	variant, stickerPacks, open = true, onSelect, onClose,
	extraPane, extraPreview, extraCount = 0, extraIcon, onTabChange, onScroll,
}: Props = $props();

const listSizes = $derived({ emoji: emojiCount, lottie: extraCount });
const orderedStickerPacks = $derived(stickerPacks.map((pack) => ({
	...pack,
	displayName: pack.category === "qq" ? "QQ表情" : pack.name,
})));

const qqStickerPack = $derived(
	orderedStickerPacks.find(
		(p) =>
			p.category === "qq" || p.id.includes("/qq") || p.displayName === "QQ表情",
	),
);

const otherStickerPacks = $derived(
	orderedStickerPacks.filter(
		(p) =>
			p !== qqStickerPack &&
			p.category !== "qq" &&
			!p.id.includes("/qq") &&
			p.displayName !== "QQ表情",
	),
);

const tabs = $derived([
	{ id: "kaomoji", displayName: "颜文字" },
	{ id: "emoji", displayName: "Emoji 表情" },
	...(qqStickerPack ? [qqStickerPack] : []),
	...(extraPane ? [{ id: "lottie", displayName: "动态表情" }] : []),
	...otherStickerPacks,
]);

let activeTab = $state<string>("kaomoji");
let visitedTabs = $state(new Set(["kaomoji"]));
let itemCounts = $state({ emoji: batchSize, lottie: batchSize });
let body = $state<HTMLDivElement>();
const tabScrollPositions = new Map<string, number>();

$effect(() => {
	if (!open) return;
	const remaining = untrack(() =>
		(extraPane ? ["emoji", "lottie"] : ["emoji"]).filter((tab) => !visitedTabs.has(tab)),
	);
	let cancel: (() => void) | undefined;
	function prepareNextTab() {
		const tab = remaining.shift();
		if (!tab) return;
		cancel = schedulePickerIdle(() => {
			if (!visitedTabs.has(tab)) visitedTabs = new Set([...visitedTabs, tab]);
			prepareNextTab();
		});
	}
	prepareNextTab();
	return () => cancel?.();
});

$effect(() => {
	if (!open || (activeTab !== "emoji" && activeTab !== "lottie")) return;
	const tab: "emoji" | "lottie" = activeTab;
	const total = listSizes[tab];
	if (untrack(() => itemCounts[tab]) >= total) return;

	function appendItems() {
		itemCounts[tab] = Math.min(itemCounts[tab] + batchSize, total);
		if (itemCounts[tab] < total) frame = requestAnimationFrame(appendItems);
	}

	// Paint the first batch before appending more results.
	let frame = requestAnimationFrame(() => {
		frame = requestAnimationFrame(appendItems);
	});
	return () => cancelAnimationFrame(frame);
});

const storageKey = $derived("site-picker-tab:" + (variant === "comment" ? "comment" : "chat"));
let preferred = $state("");
$effect(() => {
	if (!open) return;
	try { preferred = localStorage.getItem(storageKey) || ""; } catch {}
});
$effect(() => {
	if (!open) return;
	const target = tabs.some(t => t.id === preferred) ? preferred : "kaomoji";
	if (target !== activeTab) untrack(() => void switchTab(target, false));
});

async function switchTab(tabId: string, remember = true) {
	if (remember) {
		preferred = tabId;
		try { localStorage.setItem(storageKey, tabId); } catch {}
	}
	if (activeTab === tabId) return;
	if (body) tabScrollPositions.set(activeTab, body.scrollTop);
	activeTab = tabId;
	if (!visitedTabs.has(tabId)) visitedTabs = new Set([...visitedTabs, tabId]);
	onTabChange?.(tabId);
	await tick();
	if (activeTab === tabId && body) {
		body.scrollTop = tabScrollPositions.get(tabId) ?? 0;
		const bar = body.parentElement?.querySelector(".chat-picker-tabs");
		const current = bar?.querySelector(".active");
		if (bar && current) {
			const bounds = bar.getBoundingClientRect();
			const rect = current.getBoundingClientRect();
			if (rect.right > bounds.right) bar.scrollLeft += rect.right - bounds.right + 8;
			if (rect.left < bounds.left) bar.scrollLeft -= bounds.left - rect.left + 8;
		}
	}
}

function pickImage(item: StickerItem) {
	onSelect({kind: "image", category: item.category, code: item.code, name: item.name, url: item.url});
}
</script>

<div
  class="chat-picker-content"
  role="dialog"
  tabindex="-1"
  aria-label={variant !== "reaction" ? "颜文字与表情贴纸" : "选择表情回应"}
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  }}
>
  <div class="chat-picker-body custom-scrollbar" bind:this={body} onscroll={onScroll}>
    <!-- 经典高频与分类通用 Emoji -->
    {#if visitedTabs.has("emoji")}
      <div class="chat-picker-pane" style:display={activeTab === "emoji" ? "block" : "none"}>
        <div class="space-y-3">
          {#each emojiGroups as group (group.id)}
            {#if group.start < itemCounts.emoji}
              <div>
                <div class="text-[11px] font-semibold text-[var(--picker-meta)] mb-1.5 px-0.5 flex items-center gap-1">
                  <span>{group.icon}</span>
                  <span>{group.title}</span>
                </div>
                <div class="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1">
                  {#each group.emojis.slice(0, itemCounts.emoji - group.start) as em (em)}
                    <button
                      type="button"
                      class="size-9! text-xl! hover:bg-[var(--btn-plain-bg-hover)] rounded-lg transition-transform hover:scale-125"
                      onclick={() => onSelect({kind: "emoji", code: em, name: em})}
                      title={em}
                    >
                      {em}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
          {/each}
        </div>
      </div>
    {/if}

    <!-- 颜文字 -->
    {#if visitedTabs.has("kaomoji")}
      <div class="chat-picker-pane" style:display={activeTab === "kaomoji" ? "block" : "none"}>
        <div class="space-y-2.5">
          {#each KAOMOJI_PRESETS as group (group.name)}
            <div>
              <div class="text-[11px] font-semibold text-[var(--picker-meta)] mb-1 px-0.5">
                {group.name}
              </div>
              <div class="flex flex-wrap gap-1">
                {#each group.items as kaomoji (kaomoji)}
                  <button
                    type="button"
                    class="chat-kaomoji-item"
                    onclick={() => onSelect({kind: "kaomoji", code: kaomoji, name: kaomoji})}
                  >
                    {kaomoji}
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    <!-- 3. QQ 表情 Tab 面板 -->
    {#if qqStickerPack && visitedTabs.has(qqStickerPack.id)}
      <div class="chat-picker-pane" style:display={activeTab === qqStickerPack.id ? "block" : "none"}>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-1">
          {#each qqStickerPack.items as item (item.code)}
            <button
              type="button"
              class="chat-sticker-btn chat-sticker-btn--emoji"
              aria-label={item.name}
              onclick={() => pickImage(item)}
            >
              <img
                src={item.url}
                alt={item.name}
                loading="lazy"
                decoding="async"
                class="w-6 h-6 object-contain pointer-events-none"
              />
            </button>
          {/each}
        </div>
      </div>
    {/if}

    {#if extraPane && visitedTabs.has("lottie")}
      <div class="chat-picker-pane" style:display={activeTab === "lottie" ? "block" : "none"}>
        {@render extraPane(itemCounts.lottie)}
      </div>
    {/if}

    <!-- 5. 各类贴纸包 Tab 面板（初音未来、B站、朝朝听雨、艾雪等） -->
    {#each otherStickerPacks as pack (pack.id)}
      {#if visitedTabs.has(pack.id)}
        {@const isStickerPack = pack.category === "sticker"}
        <div class="chat-picker-pane" style:display={activeTab === pack.id ? "block" : "none"}>
          <div class={isStickerPack ? "site-sticker-grid" : "grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1"}>
            {#each pack.items as item (item.code)}
              <button
                type="button"
                class="chat-sticker-btn {isStickerPack ? 'chat-sticker-btn--sticker' : 'chat-sticker-btn--emoji'}"
                aria-label={item.name}
                onclick={() => pickImage(item)}
              >
                <img
                  src={item.url}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  class={isStickerPack
                    ? "w-full aspect-square object-contain pointer-events-none"
                    : "w-7 h-7 object-contain pointer-events-none"}
                />
              </button>
            {/each}
          </div>
        </div>
      {/if}
    {/each}
  </div>

  {@render extraPreview?.()}
  <div class="chat-picker-tabs custom-scrollbar" role="tablist" aria-label="表情分类">
    {#each tabs as tab (tab.id)}
      <div class="shrink-0">
        <button
          type="button"
          role="tab"
          use:preview={{label: tab.displayName}}
          aria-selected={activeTab === tab.id}
          class="chat-picker-tab {activeTab === tab.id ? 'active' : ''}"
          aria-label={tab.displayName}
          onclick={() => switchTab(tab.id)}
        >
          {#if "iconUrl" in tab}
            <img src={tab.iconUrl} alt="" loading="lazy" decoding="async" class="w-5 h-5 object-contain" />
          {:else if tab.id === "kaomoji"}
            <span class="font-bold text-xs leading-none">OωO</span>
          {:else if tab.id === "emoji"}
            <span class="text-sm leading-none">😄</span>
          {:else}
            <span class="w-5 h-5 block rounded-xs pointer-events-none" style={extraIcon}></span>
          {/if}
        </button>
      </div>
    {/each}
  </div>
</div>
