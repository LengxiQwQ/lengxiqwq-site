<script lang="ts">
import { onMount } from "svelte";
import MacaronIcon from "../macaron/MacaronIcon.svelte";
import {
	copyTextToClipboard,
	getSocialHref,
	isExternalSocialLink,
	mapSocialIcon,
	openDirectMail,
	openDirectQQ,
} from "../macaron/socialContact";
import type { MacaronProfileLink } from "../macaron/types";
import { playZakkaSfx } from "../macaron/zakkaSfx";

interface Props {
	links: MacaronProfileLink[];
	onToast: (msg: string) => void;
	onPopoverOpenChange?: (isOpen: boolean) => void;
	class?: string;
}

let {
	links,
	onToast,
	onPopoverOpenChange,
	class: className = "",
}: Props = $props();

let openSocialPopover = $state<string | null>(null);
let copiedSocialKey = $state<string | null>(null);
let popoverHideTimer: ReturnType<typeof setTimeout> | null = null;
let copiedResetTimer: ReturnType<typeof setTimeout> | null = null;
let rootEl: HTMLDivElement | null = $state(null);

$effect(() => {
	onPopoverOpenChange?.(openSocialPopover !== null);
});

function clearPopoverHideTimer() {
	if (popoverHideTimer) {
		clearTimeout(popoverHideTimer);
		popoverHideTimer = null;
	}
}

function openPopoverFor(name: string) {
	clearPopoverHideTimer();
	openSocialPopover = name;
}

function scheduleClosePopover(name: string) {
	clearPopoverHideTimer();
	popoverHideTimer = setTimeout(() => {
		if (openSocialPopover === name) {
			openSocialPopover = null;
		}
		popoverHideTimer = null;
	}, 200);
}

function markCopiedTemporarily(name: string) {
	copiedSocialKey = name;
	if (copiedResetTimer) clearTimeout(copiedResetTimer);
	copiedResetTimer = setTimeout(() => {
		if (copiedSocialKey === name) copiedSocialKey = null;
		copiedResetTimer = null;
	}, 2000);
}

async function handleCopyContact(link: MacaronProfileLink) {
	if (!link.copyText) return;
	playZakkaSfx("stamp");
	const ok = await copyTextToClipboard(link.copyText);
	if (ok) {
		markCopiedTemporarily(link.name);
		onToast(`已复制 ${link.name}：${link.copyText}`);
	} else {
		onToast(`${link.name}：${link.copyText}`);
	}
}

async function triggerDirectQQ(link: MacaronProfileLink, e?: MouseEvent) {
	if (!link.isQmUrl) {
		playZakkaSfx("stamp");
	}
	await openDirectQQ(link, {
		event: e,
		onCopied: () => markCopiedTemporarily(link.name),
		onToast,
	});
}

function handlePrimarySocialClick(e: MouseEvent, link: MacaronProfileLink) {
	if (link.isMailto) {
		e.preventDefault();
		openDirectMail(link);
		return;
	}
	if (link.isQQ && !link.isQmUrl && link.qqNumber) {
		void triggerDirectQQ(link, e);
	}
}

onMount(() => {
	const onVisibilityChange = () => {
		if (document.hidden) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	const onPointerDown = (e: PointerEvent) => {
		if (!openSocialPopover) return;
		const target = e.target as Node | null;
		if (rootEl && target && !rootEl.contains(target)) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && openSocialPopover) {
			clearPopoverHideTimer();
			openSocialPopover = null;
		}
	};

	document.addEventListener("visibilitychange", onVisibilityChange);
	document.addEventListener("pointerdown", onPointerDown);
	document.addEventListener("keydown", onKeyDown);
	return () => {
		document.removeEventListener("visibilitychange", onVisibilityChange);
		document.removeEventListener("pointerdown", onPointerDown);
		document.removeEventListener("keydown", onKeyDown);
		clearPopoverHideTimer();
		if (copiedResetTimer) clearTimeout(copiedResetTimer);
	};
});
</script>

<div bind:this={rootEl} class={`ui-social-bar ${className}`.trim()}>
	{#each links as link, idx (link.name)}
		{@const socialKey = mapSocialIcon(link.icon)}
		{@const external = isExternalSocialLink(link)}
		{@const hasPopover = Boolean(link.copyText)}
		{@const isFirst = idx === 0}
		{@const isLast = idx === links.length - 1}
		{@const alignClass = isFirst ? "align-left" : isLast ? "align-right" : "align-center"}
		<div
			class="ui-social-item"
			role="group"
			class:is-open={hasPopover && openSocialPopover === link.name}
			onmouseenter={hasPopover ? () => openPopoverFor(link.name) : undefined}
			onmouseleave={hasPopover ? () => scheduleClosePopover(link.name) : undefined}
			onfocusin={hasPopover ? () => openPopoverFor(link.name) : undefined}
			onfocusout={hasPopover
				? (e) => {
						const next = e.relatedTarget as Node | null;
						if (!next || !(e.currentTarget as HTMLElement).contains(next)) {
							scheduleClosePopover(link.name);
						}
					}
				: undefined}
		>
			<a
				href={getSocialHref(link)}
				target={external ? "_blank" : undefined}
				rel={external ? "me noopener noreferrer" : "me"}
				class="ui-icon-btn mj-social-btn"
				data-variant="dashed-circle"
				class:has-simple-tip={!hasPopover}
				aria-label={link.name}
				aria-expanded={hasPopover ? openSocialPopover === link.name : undefined}
				onclick={(e) => handlePrimarySocialClick(e, link)}
			>
				<MacaronIcon name={socialKey} size={15} />
				{#if !hasPopover}
					<span class="ui-social-tip" aria-hidden="true">{link.name}</span>
				{/if}
			</a>

			{#if hasPopover && openSocialPopover === link.name}
				<div
					class={`ui-social-popover ${alignClass}`}
					role="dialog"
					aria-label={`${link.name} 联系方式`}
					tabindex="-1"
					onmouseenter={() => openPopoverFor(link.name)}
					onmouseleave={() => scheduleClosePopover(link.name)}
				>
					<div class="ui-social-pop-head">
						<span class="ui-social-pop-label">{link.name}</span>
						<span class="ui-social-pop-val">{link.copyText}</span>
					</div>
					<div class="ui-social-pop-actions">
						<button
							type="button"
							class="ui-btn ui-social-pop-btn"
							data-variant="stitched"
							data-size="xs"
							onclick={() => handleCopyContact(link)}
						>
							<MacaronIcon name={copiedSocialKey === link.name ? "check" : "copy"} size={12} />
							<span>{copiedSocialKey === link.name ? "已复制" : "复制"}</span>
						</button>
						{#if link.isMailto}
							<button
								type="button"
								class="ui-btn ui-social-pop-btn"
								data-variant="soft"
								data-size="xs"
								onclick={() => openDirectMail(link)}
							>
								<MacaronIcon name="send" size={12} />
								<span>发邮件</span>
							</button>
						{:else if link.isQQ}
							<a
								href={getSocialHref(link)}
								target={external ? "_blank" : undefined}
								rel={external ? "noopener noreferrer" : undefined}
								class="ui-btn ui-social-pop-btn"
								data-variant="soft"
								data-size="xs"
								onclick={(e) => {
									if (!link.isQmUrl && link.qqNumber) {
										void triggerDirectQQ(link, e);
									}
								}}
							>
								<MacaronIcon name="external" size={12} />
								<span>打开 QQ</span>
							</a>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	{/each}
</div>

<style>
	.ui-social-bar {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		gap: 0.48rem;
		position: relative;
	}

	.ui-social-item {
		position: relative;
		display: inline-flex;
	}

	.mj-social-btn {
		--ui-icon-btn-size: 2.15rem;
	}

	.ui-social-tip {
		position: absolute;
		bottom: calc(100% + 7px);
		left: 50%;
		transform: translateX(-50%) translateY(3px);
		padding: 0.16rem 0.48rem;
		border-radius: 6px;
		border: 1px solid var(--mj-border-strong);
		background: var(--ui-panel-bg, var(--mj-paper));
		color: var(--mj-ink);
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		pointer-events: none;
		opacity: 0;
		box-shadow: var(--mj-shadow-sm);
		transition: opacity 0.15s ease, transform 0.15s ease;
		z-index: 30;
	}

	.mj-social-btn.has-simple-tip:hover .ui-social-tip,
	.mj-social-btn.has-simple-tip:focus-visible .ui-social-tip {
		opacity: 1;
		transform: translateX(-50%) translateY(0);
	}

	.ui-social-popover {
		position: absolute;
		bottom: calc(100% + 10px);
		left: 50%;
		transform: translateX(-50%);
		min-width: 12.6rem;
		padding: 0.62rem 0.72rem;
		border-radius: 11px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--ui-panel-bg, var(--mj-paper));
		background-image: var(--ui-paper-grain, none);
		background-size: 180px 180px;
		box-shadow: var(--mj-shadow-float);
		z-index: 60;
		animation: uiPopUp 0.16s var(--ui-ease, cubic-bezier(0.25, 0.1, 0.25, 1));
	}

	/* 隐形防掉焦桥梁，确保鼠标从按钮移入卡片时不触发关闭 */
	.ui-social-popover::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		top: 100%;
		height: 14px;
	}

	.ui-social-popover.align-left {
		left: 0;
		transform: none;
	}

	.ui-social-popover.align-right {
		left: auto;
		right: 0;
		transform: none;
	}

	.ui-social-pop-head {
		display: flex;
		flex-direction: column;
		gap: 0.16rem;
		margin-bottom: 0.5rem;
	}

	.ui-social-pop-label {
		font-size: 0.68rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.ui-social-pop-val {
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		color: var(--mj-ink);
		user-select: text;
		word-break: break-all;
	}

	.ui-social-pop-actions {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.ui-social-pop-btn {
		flex: 1;
		white-space: nowrap;
	}

	@keyframes uiPopUp {
		from {
			opacity: 0;
			transform: translateX(-50%) translateY(4px);
		}
		to {
			opacity: 1;
			transform: translateX(-50%) translateY(0);
		}
	}

	.ui-social-popover.align-left {
		animation-name: uiPopUpEdge;
	}

	.ui-social-popover.align-right {
		animation-name: uiPopUpEdge;
	}

	@keyframes uiPopUpEdge {
		from {
			opacity: 0;
			transform: translateY(4px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
</style>