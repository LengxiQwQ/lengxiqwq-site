<script lang="ts">
import MacaronIcon from "../macaron/MacaronIcon.svelte";

interface Props {
	currentPage: number;
	totalPages: number;
	onPageChange: (page: number) => void;
	class?: string;
}

let {
	currentPage,
	totalPages,
	onPageChange,
	class: className = "",
}: Props = $props();

const pages = $derived.by(() => {
	const items: Array<number | "ellipsis"> = [];
	if (totalPages <= 7) {
		for (let i = 1; i <= totalPages; i++) items.push(i);
		return items;
	}
	items.push(1);
	if (currentPage > 3) items.push("ellipsis");
	const start = Math.max(2, currentPage - 1);
	const end = Math.min(totalPages - 1, currentPage + 1);
	for (let i = start; i <= end; i++) items.push(i);
	if (currentPage < totalPages - 2) items.push("ellipsis");
	items.push(totalPages);
	return items;
});
</script>

{#if totalPages > 1}
	<nav class={`ui-pagination ${className}`.trim()} aria-label="分页导航">
		<button
			type="button"
			class="ui-btn ui-page-nav"
			data-variant="soft"
			data-size="sm"
			disabled={currentPage <= 1}
			aria-label="上一页"
			onclick={() => onPageChange(currentPage - 1)}
		>
			<MacaronIcon name="chevron-left" size={14} />
			<span>上一页</span>
		</button>

		<div class="ui-page-nums">
			{#each pages as p, idx (`${p}-${idx}`)}
				{#if p === "ellipsis"}
					<span class="ui-page-ellipsis" aria-hidden="true">…</span>
				{:else}
					<button
						type="button"
						class="ui-btn ui-page-num mj-tabular"
						data-variant="soft"
						class:is-current={p === currentPage}
						aria-current={p === currentPage ? "page" : undefined}
						onclick={() => onPageChange(p)}
					>
						{p}
					</button>
				{/if}
			{/each}
		</div>

		<button
			type="button"
			class="ui-btn ui-page-nav"
			data-variant="soft"
			data-size="sm"
			disabled={currentPage >= totalPages}
			aria-label="下一页"
			onclick={() => onPageChange(currentPage + 1)}
		>
			<span>下一页</span>
			<MacaronIcon name="chevron-right" size={14} />
		</button>
	</nav>
{/if}

<style>
	.ui-pagination {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		gap: 0.55rem;
		margin-top: 1.35rem;
	}

	.ui-page-nums {
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
	}

	.ui-page-num {
		min-width: 2rem;
		height: 2rem;
		padding: 0 0.45rem;
		font-size: 0.8rem;
		font-weight: 700;
	}

	.ui-page-ellipsis {
		padding: 0 0.2rem;
		color: var(--mj-ink-3);
		font-size: 0.82rem;
	}
</style>