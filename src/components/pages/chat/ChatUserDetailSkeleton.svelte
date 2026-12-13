<script lang="ts">
const {
	section = "member",
}: {
	section?:
		| "member"
		| "admin"
		| "public"
		| "persona"
		| "capabilities"
		| "quota";
} = $props();
</script>

{#snippet bar(size: string)}
  <div class="rounded-md bg-black/8 dark:bg-white/8 motion-safe:animate-pulse {size}"></div>
{/snippet}

{#snippet field(label: string, size: string)}
  <div class="flex flex-col gap-1.5">
    <span class="text-xs font-medium text-[var(--chat-meta-color)]">{label}</span>
    {@render bar(size)}
  </div>
{/snippet}

{#snippet persona()}
  <div class="space-y-4" aria-busy="true" aria-label="正在加载 AI 人设">
    <div class="rounded-xl bg-(--btn-regular-bg) p-4 border border-black/5 dark:border-white/10 grid grid-cols-1 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-3.5">
      <div class="space-y-3">
        {@render field("昵称", "h-10")}
        {@render field("服务简介", "h-16")}
      </div>
      {@render field("称呼别名", "min-h-24 flex-1")}
    </div>
    <div class="rounded-xl bg-(--btn-regular-bg) p-4 border border-black/5 dark:border-white/10 space-y-3.5">
      {@render field("人设说明", "h-36")}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {@render field("回答长度", "h-8")}
        {@render field("活泼程度", "h-8")}
      </div>
      <div class="pt-3 border-t border-(--chat-divider-color)/60 flex justify-between items-center">
        {@render bar("h-4 w-24")}
        {@render bar("h-5 w-9")}
      </div>
      {@render field("附加系统指令（可选）", "h-20")}
    </div>
  </div>
{/snippet}

{#snippet capabilities()}
  <div class="space-y-3" aria-busy="true" aria-label="正在加载 AI 能力说明">
    <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {#each ["运行状态", "任务队列", "使用范围"] as label, i (label)}
        <div class="rounded-xl bg-(--btn-regular-bg) p-2.5 border border-black/5 dark:border-white/10 space-y-1 {i === 2 ? 'col-span-2 sm:col-span-1' : ''}">
          <div class="text-[11px] text-[var(--chat-meta-color)]">{label}</div>
          {@render bar("h-4 w-2/3")}
        </div>
      {/each}
    </div>
    <div class="rounded-xl bg-(--btn-regular-bg) px-3 py-2 border border-black/5 dark:border-white/10 flex justify-between text-xs">
      <span class="text-[var(--chat-meta-color)]">当前模型</span>
      {@render bar("h-4 w-1/3")}
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {#each Array(11) as _, i (i)}
        <div class="rounded-xl bg-(--btn-regular-bg) p-3 border border-black/5 dark:border-white/10 space-y-1">
          <div class="flex justify-between items-center">
            {@render bar("h-4 w-1/3")}
            {@render bar("h-5 w-10")}
          </div>
          {@render bar("h-3 w-full mt-2")}
          {@render bar("h-3 w-2/3")}
        </div>
      {/each}
    </div>
  </div>
{/snippet}

{#if section === "quota"}
  <div class="space-y-2" aria-busy="true" aria-label="正在加载 AI 额度">
    {#each ["每日请求", "每日 Token", "每分 Token"] as label (label)}
      <div class="space-y-1">
        <div class="flex items-center justify-between text-[11px] text-[var(--chat-meta-color)]">
          <span>{label}</span>
          {@render bar("h-3 w-1/3")}
        </div>
        {@render bar("h-1.5 w-full")}
      </div>
    {/each}
  </div>
{:else if section === "persona"}
  {@render persona()}
{:else if section === "capabilities"}
  {@render capabilities()}
{:else}
  <div class="flex-1 min-h-0 flex flex-col md:grid overflow-hidden {section === 'admin' ? 'md:grid-cols-[minmax(16rem,34%)_minmax(0,66%)] lg:grid-cols-[minmax(19rem,34%)_minmax(0,66%)]' : 'md:grid-cols-[minmax(16.5rem,38%)_minmax(0,62%)] lg:grid-cols-[minmax(21rem,40%)_minmax(0,60%)]'}" role="status" aria-label="正在加载成员资料">
    <div class="p-4 space-y-3 border-b md:border-b-0 md:border-r border-(--chat-divider-color)">
      <div class="rounded-xl p-3.5 bg-(--btn-regular-bg) flex gap-3 items-center">
        {@render bar("size-14 rounded-full!")}
        <div class="flex-1 space-y-2">
          {@render bar("h-5 w-1/2")}
          {@render bar("h-4 w-2/3")}
        </div>
      </div>
      {#if section === "admin"}{@render bar("h-36")}{/if}
      {@render bar("h-24")}
      {@render bar("h-24")}
      {#if section !== "member"}{@render bar("h-36")}{/if}
    </div>
    <div class="min-w-0 p-4 space-y-4">
      {@render bar("h-6 w-2/3")}
      {#if section === "admin"}
        {@render persona()}
      {:else if section === "public"}
        {@render capabilities()}
      {:else}
        {#each [1, 2, 3, 4, 5, 6] as row (row)}
          {@render bar("h-14")}
        {/each}
      {/if}
    </div>
  </div>
{/if}
