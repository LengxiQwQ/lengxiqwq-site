<script lang="ts">
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import { tick } from "svelte";
import EmojiPicker from "../shared/emoji/EmojiPicker.svelte";
import { COMMENT_PACKS } from "../shared/emoji/emojiCatalog";
import { manifestToPack, type RawStickerManifest } from "../shared/emoji/emojiLoader";
import type { EmojiSelection, StickerPack } from "../shared/emoji/emojiTypes";

const { onClose }: { onClose: () => void } = $props();
let panel: HTMLDivElement;
let fromKeyboard = false;
let anchor = $state<HTMLButtonElement>();
let editor: HTMLTextAreaElement | undefined;
const manifests: (RawStickerManifest & {folder: string})[] =
	JSON.parse(document.getElementById("waline")?.dataset.emojiPacks || "[]");
const packs: StickerPack[] = manifests
	.filter(({ folder }) => COMMENT_PACKS.includes(folder))
	.map(data => manifestToPack(data.folder, data));

export function show(button: HTMLButtonElement, target: HTMLTextAreaElement, keyboard: boolean) {
	fromKeyboard = keyboard;
	anchor = button;
	editor = target;
	if (keyboard) void tick().then(() => panel?.querySelector<HTMLButtonElement>('.chat-picker-tab.active')?.focus({ preventScroll: true }));
}

export function hide() {
	anchor = undefined;
	editor = undefined;
}

$effect(() => {
	const button = anchor;
	if (!button) return;
	return autoUpdate(button, panel, () => {
		if (!button.isConnected || !editor?.isConnected) return onClose();
		void computePosition(button, panel, {
			strategy: "fixed", placement: "bottom-start",
			middleware: [
				// Keep the current text visible even when the popup opens upward.
				offset(({ placement, rects }) => {
					if (!placement.startsWith("top")) return 8;
					const top = button.closest(".wl-comment")?.getBoundingClientRect().top;
					return 8 + Math.max(0, rects.reference.y - (top ?? rects.reference.y));
				}),
				flip({ padding: 10, fallbackPlacements: ["top-start"] }),
				shift({ padding: 10 }),
				size({
					padding: 10,
					apply({availableHeight}) {
						panel.style.maxHeight = `${Math.max(120, availableHeight)}px`;
					},
				}),
			],
		}).then(({x, y, placement}) => {
			if (button === anchor) {
				Object.assign(panel.style, {left: `${x}px`, top: `${y}px`});
				panel.dataset.placement = placement.startsWith("top") ? "top" : "bottom";
			}
		});
	});
});

function insert({ code }: EmojiSelection) {
	if (!editor?.isConnected || !anchor?.closest(".wl-panel")?.contains(editor)) return onClose();
	const { selectionStart, selectionEnd, scrollTop } = editor;
	editor.setRangeText(code, selectionStart, selectionEnd, "end");
	editor.dispatchEvent(new Event("input", { bubbles: true }));
	editor.scrollTop = scrollTop;
	if (!fromKeyboard && matchMedia("(hover: hover) and (pointer: fine)").matches) {
		editor.focus({ preventScroll: true });
	}
}
</script>

<div class="comment-emoji-panel" data-placement="bottom" bind:this={panel} hidden={!anchor}>
  <EmojiPicker variant="comment" open={!!anchor} stickerPacks={packs} onSelect={insert} {onClose} />
</div>

<style>
.comment-emoji-panel:not([hidden]) {
	position: fixed;
	z-index: 10000;
	display: flex;
	flex-direction: column;
	width: min(36rem, calc(100vw - 1.5rem));
	height: min(22rem, 52dvh);
	overflow: hidden;
	background: var(--card-bg);
	border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
	border-radius: .9rem;
	box-shadow: 0 8px 32px #0003;
}

.comment-emoji-panel[data-placement="bottom"] :global(.chat-picker-content) {
	flex-direction: column-reverse;
}

.comment-emoji-panel[data-placement="bottom"] :global(.chat-picker-tabs) {
	border-top: none;
	border-bottom: 1px solid var(--picker-line);
}

.comment-emoji-panel :global(.site-sticker-grid) {
	grid-template-columns: repeat(auto-fill, minmax(max(calc((100% - 3.05rem) / 7), 4.25rem), 1fr));
}
</style>
