<script module lang="ts">
import { ALL_LOTTIE_ITEMS, getLottieSpriteStyle } from "./stickerLoader";
const lottieItems = ALL_LOTTIE_ITEMS.map((item) => ({
	...item,
	spriteStyle: getLottieSpriteStyle(item.name),
}));
</script>

<script lang="ts">
import EmojiPicker from "@/components/shared/emoji/EmojiPicker.svelte";
import { schedulePickerIdle } from "@/components/shared/emoji/emojiLoader";
import { onDestroy } from "svelte";
import { positionChatFloating } from "./chatFloating";
import LottieSticker, { preloadLottieData } from "./LottieSticker.svelte";
import type { LottieStickerItem, StickerPack } from "./stickerLoader";

interface Props {
	onSelect: (code: string, imageUrl?: string, lottieName?: string) => void;
	onClose: () => void;
	stickerPacks?: StickerPack[];
	chatServerUrl?: string;
	variant: "composer" | "reaction";
	open?: boolean;
}

let {
	onSelect,
	onClose,
	stickerPacks = [],
	chatServerUrl,
	variant,
	open = true,
}: Props = $props();

const orderedStickerPacks = $derived.by(() => {
	return stickerPacks
		.map((pack) => {
			let displayName = pack.name;
			let order = 10;
			if (
				pack.id.includes("/miku") ||
				pack.name === "初音未来" ||
				pack.name === "贴纸"
			) {
				displayName = "初音未来";
				order = 1;
			} else if (pack.id.includes("/qq")) {
				displayName = "QQ表情";
				order = 2;
			} else if (
				pack.id.includes("/bmoji") ||
				pack.name.toLowerCase().includes("bilibili") ||
				pack.name.includes("bmoji")
			) {
				displayName = "B站";
				order = 3;
			} else if (
				pack.id === "rainzt" ||
				pack.id === "peer:rainzt.cn" ||
				pack.name.includes("朝朝听雨") ||
				pack.name.includes("听雨")
			) {
				displayName = "朝朝听雨";
				order = 90;
			} else if (
				pack.id === "xue" ||
				pack.id === "peer:daily.yybb.us" ||
				pack.name.includes("雪") ||
				pack.id.includes("yybb")
			) {
				displayName = "艾雪";
				order = 100;
			} else if (pack.id.startsWith("peer:")) {
				order = 110;
			}
			return {
				...pack,
				name: displayName,
				order,
			};
		})
		.sort((a, b) => a.order - b.order);
});

let activeTab = $state("kaomoji");

// 动态表情（Lottie）悬浮大图预览处理
let hoveredLottieItem = $state<LottieStickerItem | null>(null);
let hoveredLottieEl = $state<HTMLElement | null>(null);
let pendingLottieEl: HTMLElement | null = null;
let hoverLottieTimer: number | undefined;
let lastScroll = -Infinity;

$effect(() => {
	if (!open) onLottieItemLeave();
});

$effect(() => {
	if (!open || activeTab !== "lottie") return;
	const serverUrl = chatServerUrl;
	return schedulePickerIdle(() => {
		for (const item of lottieItems.slice(0, 4)) {
			void preloadLottieData(item.name, serverUrl).catch(() => {});
		}
	});
});

onDestroy(() => {
	if (hoverLottieTimer !== undefined) window.clearTimeout(hoverLottieTimer);
});

function handleScroll() {
	lastScroll = performance.now();
	onLottieItemLeave();
}

function onLottieItemHover(item: LottieStickerItem, event: PointerEvent) {
	const el = event.currentTarget;
	if (
		event.pointerType !== "mouse" ||
		!(el instanceof HTMLElement) ||
		pendingLottieEl === el ||
		performance.now() - lastScroll < 120
	) {
		return;
	}

	onLottieItemLeave();
	pendingLottieEl = el;
	hoverLottieTimer = window.setTimeout(() => {
		void preloadLottieData(item.name, chatServerUrl).catch(() => {});
		hoveredLottieItem = item;
		hoveredLottieEl = el;
	}, 120);
}

function onLottieItemLeave() {
	window.clearTimeout(hoverLottieTimer);
	pendingLottieEl = null;
	hoveredLottieItem = null;
	hoveredLottieEl = null;
}

function handleSelect(code: string, imageUrl?: string, lottieName?: string) {
	onLottieItemLeave();
	onSelect(code, imageUrl, lottieName);
}
</script>

<EmojiPicker
  {variant} {open} {onClose}
  stickerPacks={orderedStickerPacks}
  onSelect={(item) => handleSelect(item.code, item.kind === "image" ? item.url : undefined)}
  onTabChange={(tab) => { activeTab = tab; onLottieItemLeave(); }}
  onScroll={handleScroll}
  extraIcon={getLottieSpriteStyle("caigou")}
  extraCount={lottieItems.length}
>
  {#snippet extraPane(count: number)}
        <div class="grid grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-1.5">
          {#each lottieItems.slice(0, count) as item (item.name)}
            <button
              type="button"
              class="chat-lottie-btn min-w-0 p-1 rounded-lg hover:bg-[var(--btn-plain-bg-hover)] hover:scale-110 active:scale-95 flex flex-col items-center justify-center gap-0.5 group"
              aria-label={item.label}
              onpointerenter={(event) => onLottieItemHover(item, event)}
              onpointermove={(event) => onLottieItemHover(item, event)}
              onpointerleave={onLottieItemLeave}
              onclick={() => handleSelect(item.token, undefined, item.name)}
            >
              <span
                class="w-8 max-w-full aspect-square block rounded-md pointer-events-none"
                style={item.spriteStyle}
              ></span>
              <span class="text-[10px] text-[var(--chat-meta-color)] group-hover:text-[var(--primary)] truncate max-w-full leading-none">
                {item.label}
              </span>
            </button>
          {/each}
        </div>
  {/snippet}
  {#snippet extraPreview()}
  <!-- 动态表情悬浮卡片 -->
  {#if open && hoveredLottieItem && hoveredLottieEl}
    <div
      data-chat-floating
      use:positionChatFloating={{
        reference: hoveredLottieEl,
        placement: "top",
        gap: 8,
        strategy: "fixed",
        fitViewport: true,
      }}
      class="chat-lottie-hover-preview"
    >
      <div class="chat-lottie-hover-card">
        <div class="chat-lottie-hover-media">
          <LottieSticker
            name={hoveredLottieItem.name}
            alt={hoveredLottieItem.label}
            chatServerUrl={chatServerUrl}
            className="w-full h-full flex items-center justify-center"
          />
        </div>
        <div class="chat-lottie-hover-title">
          {hoveredLottieItem.label}
        </div>
      </div>
    </div>
  {/if}

  {/snippet}
</EmojiPicker>
