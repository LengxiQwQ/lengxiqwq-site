<script lang="ts">
import { onMount, tick } from "svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import { SIGNATURE_PACKS, SIGNATURE_PRESETS } from "./signatures";
import type { FooterSignaturePreset } from "./signatures/types";
import { playZakkaSfx } from "./zakkaSfx";

const SIG_STORAGE_KEY = "lengxi-macaron-footer-sig-id-v1";

let currentIndex = $state(0);
let isWriting = $state(false);
let hasPlayedOnce = $state(false);
let containerEl: HTMLDivElement | null = $state(null);
let svgEl: SVGSVGElement | null = $state(null);

// 实时笔尖柔光追踪坐标（SVG viewBox 坐标系）
let nibVisible = $state(false);
let nibX = $state(0);
let nibY = $state(0);
let nibIsAccent = $state(false);

let rafId = 0;
let playGeneration = 0;

const activePreset = $derived<FooterSignaturePreset>(
	SIGNATURE_PRESETS[currentIndex] ?? SIGNATURE_PRESETS[0],
);

const totalCount = SIGNATURE_PRESETS.length;

function easeCalligraphy(t: number): number {
	// 平滑拟人运笔缓动：起笔轻柔加速、行笔饱满、收锋自然放缓
	return t < 0.5 ? 2.4 * t * t * (1 - 0.35 * t) : 1 - (-2 * t + 2) ** 3 / 2;
}

function clamp01(v: number): number {
	return v < 0 ? 0 : v > 1 ? 1 : v;
}

function cancelAnimation() {
	playGeneration += 1;
	if (rafId) {
		cancelAnimationFrame(rafId);
		rafId = 0;
	}
	isWriting = false;
	nibVisible = false;
}

function showAllInstant(paths: SVGPathElement[]) {
	for (const p of paths) {
		p.style.strokeDasharray = "none";
		p.style.strokeDashoffset = "0";
		p.style.opacity = "";
	}
	isWriting = false;
	nibVisible = false;
}

async function playSignatureAnimation() {
	cancelAnimation();
	const gen = playGeneration;
	await tick();
	if (gen !== playGeneration || !svgEl) return;

	const paths = Array.from(
		svgEl.querySelectorAll<SVGPathElement>("path[data-sig-stroke]"),
	);
	if (paths.length === 0) return;

	const reducedMotion =
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (reducedMotion) {
		showAllInstant(paths);
		hasPlayedOnce = true;
		return;
	}

	const preset = activePreset;
	const accentSet = new Set(preset.accentStrokeIndices ?? []);
	const heartSet = new Set(preset.heartStrokeIndices ?? []);

	// 测量每一笔真实曲线长度，按长度与速度倍率精确分配拟人书写时间轴
	const items = paths.map((el, idx) => {
		const stroke = preset.strokes[idx];
		let len = 0;
		try {
			len = el.getTotalLength();
		} catch {
			len = 40;
		}
		const safeLen = Math.max(len, 1);
		const speed = Math.max(0.4, stroke?.speed ?? 1);
		const pauseBefore = idx === 0 ? 55 : Math.max(0, stroke?.pauseBefore ?? 50);
		const weight = safeLen / speed;
		return {
			el,
			len: safeLen,
			pauseBefore,
			weight,
			baseOpacity: stroke?.opacity ?? 1,
			isAccent: accentSet.has(idx),
			isHeart: heartSet.has(idx),
			startMs: 0,
			durMs: 120,
		};
	});

	const totalWeight = items.reduce((acc, it) => acc + it.weight, 0) || 1;
	const totalPauses = items.reduce((acc, it) => acc + it.pauseBefore, 0);
	const drawBudget = Math.max(920, preset.durationMs - totalPauses * 0.5);

	let cursorMs = 0;
	for (const it of items) {
		cursorMs += it.pauseBefore;
		it.startMs = cursorMs;
		// 末笔小红爱心给予优雅从容的 220~280ms 细描时长，x 交叉撇干脆利落
		const rawDur = (it.weight / totalWeight) * drawBudget;
		it.durMs = it.isHeart ? Math.max(220, rawDur) : Math.max(80, rawDur);
		cursorMs += it.durMs;

		// 初始隐藏所有笔迹准备起笔
		it.el.style.strokeDasharray = `${it.len + 1.5} ${it.len + 2}`;
		it.el.style.strokeDashoffset = `${it.len + 1.5}`;
		it.el.style.opacity = "0";
	}

	const totalDuration = cursorMs + 120;
	const startTime = performance.now();
	isWriting = true;
	hasPlayedOnce = true;

	const step = (now: number) => {
		if (gen !== playGeneration) return;
		const elapsed = now - startTime;
		let activeNib = false;

		for (const it of items) {
			if (elapsed < it.startMs) {
				it.el.style.strokeDashoffset = `${it.len + 1.5}`;
				it.el.style.opacity = "0";
				continue;
			}
			const localT = clamp01((elapsed - it.startMs) / it.durMs);
			const eased = easeCalligraphy(localT);
			const drawnLen = it.len * eased;
			it.el.style.strokeDashoffset = `${Math.max(0, it.len - drawnLen)}`;
			it.el.style.opacity = String(it.baseOpacity);

			if (localT < 1) {
				try {
					const pt = it.el.getPointAtLength(drawnLen);
					nibX = pt.x;
					nibY = pt.y;
					nibIsAccent = it.isAccent || it.isHeart;
					activeNib = true;
				} catch {}
			}
		}

		nibVisible = activeNib;

		if (elapsed < totalDuration) {
			rafId = requestAnimationFrame(step);
		} else {
			for (const it of items) {
				it.el.style.strokeDasharray = "none";
				it.el.style.strokeDashoffset = "0";
				it.el.style.opacity = String(it.baseOpacity);
			}
			isWriting = false;
			nibVisible = false;
			rafId = 0;
		}
	};

	rafId = requestAnimationFrame(step);
}

function persistSelection(idx: number) {
	const item = SIGNATURE_PRESETS[idx];
	if (!item) return;
	try {
		localStorage.setItem(SIG_STORAGE_KEY, item.id);
	} catch {}
}

function goSignature(nextIdx: number) {
	const normalized = ((nextIdx % totalCount) + totalCount) % totalCount;
	currentIndex = normalized;
	persistSelection(normalized);
	playZakkaSfx("paper");
	void playSignatureAnimation();
}

function prevSignature() {
	goSignature(currentIndex - 1);
}

function nextSignature() {
	goSignature(currentIndex + 1);
}

function replaySignature() {
	playZakkaSfx("paper");
	void playSignatureAnimation();
}

function jumpToPack(packId: string) {
	const idx = SIGNATURE_PRESETS.findIndex((s) => s.packId === packId);
	if (idx >= 0) {
		goSignature(idx);
	}
}

onMount(() => {
	try {
		const savedId = localStorage.getItem(SIG_STORAGE_KEY);
		if (savedId) {
			const foundIdx = SIGNATURE_PRESETS.findIndex((s) => s.id === savedId);
			if (foundIdx >= 0) currentIndex = foundIdx;
		}
	} catch {}

	// 初始先隐藏笔迹，待页面滚到底部进入视口时优雅起笔书写
	let observer: IntersectionObserver | null = null;
	if (containerEl && typeof IntersectionObserver !== "undefined") {
		observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				if (entry?.isIntersecting && !hasPlayedOnce) {
					void playSignatureAnimation();
					observer?.disconnect();
					observer = null;
				}
			},
			{ threshold: 0.28 },
		);
		observer.observe(containerEl);
	} else {
		void playSignatureAnimation();
	}

	return () => {
		cancelAnimation();
		observer?.disconnect();
	};
});
</script>

{#if activePreset}
	<div bind:this={containerEl} class="mj-sig-band" aria-label="LengxiQwQ 手写签名展台">
		<!-- 左侧：手账纸面动态书写签名舞台（点击签名本身也可随时重播） -->
		<button
			type="button"
			class="mj-sig-stage"
			class:is-writing={isWriting}
			aria-label={`点击重播手写签名：${activePreset.packName} · ${activePreset.name}`}
			onclick={replaySignature}
		>
			<span class="mj-sig-baseline" aria-hidden="true"></span>
			{#key activePreset.id}
				<svg
					bind:this={svgEl}
					class="mj-sig-svg"
					viewBox={activePreset.viewBox}
					style={`--sig-tilt:${activePreset.tiltDeg ?? 0}deg`}
					fill="none"
					role="img"
					aria-label="LengxiQwQ 手写签名"
				>
					{#each activePreset.strokes as stroke, sIdx (sIdx)}
						{@const isAccent = activePreset.accentStrokeIndices?.includes(sIdx) ?? false}
						{@const isHeart = activePreset.heartStrokeIndices?.includes(sIdx) ?? false}
						<path
							data-sig-stroke={sIdx}
							data-sig-heart={isHeart ? "true" : undefined}
							d={stroke.d}
							class="mj-sig-path"
							class:is-accent={isAccent}
							class:is-heart={isHeart}
							class:is-idle-hidden={!hasPlayedOnce}
							stroke-width={(activePreset.strokeWidth * (stroke.width ?? 1)).toFixed(2)}
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					{/each}

					{#if nibVisible}
						<g class="mj-sig-nib" class:is-accent={nibIsAccent} aria-hidden="true">
							<circle cx={nibX} cy={nibY} r="5.4" class="mj-nib-halo" />
							<circle cx={nibX} cy={nibY} r="2.2" class="mj-nib-core" />
						</g>
					{/if}
				</svg>
			{/key}
		</button>

		<!-- 右侧：当前签名信息 + 上一个 / 重播 / 下一个切换与 10 流派快跳 -->
		<div class="mj-sig-panel">
			<div class="mj-sig-meta">
				<span class="mj-sig-counter mj-tabular">
					{String(currentIndex + 1).padStart(2, "0")} / {totalCount}
				</span>
				<span class="mj-sig-pack-chip">{activePreset.packName}</span>
				<strong class="mj-sig-name">{activePreset.name}</strong>
			</div>
			<p class="mj-sig-vibe">{activePreset.vibe}</p>

			<div class="mj-sig-actions">
				<button type="button" class="mj-sig-btn" onclick={prevSignature}>
					<MacaronIcon name="chevron-left" size={13} />
					<span>上一个</span>
				</button>
				<button
					type="button"
					class="mj-sig-btn is-replay"
					aria-label="重播当前签名动画"
					onclick={replaySignature}
				>
					<MacaronIcon name="reset" size={13} />
					<span>重播</span>
				</button>
				<button type="button" class="mj-sig-btn is-next" onclick={nextSignature}>
					<span>下一个</span>
					<MacaronIcon name="chevron-right" size={13} />
				</button>
			</div>

			<div class="mj-sig-packs" role="tablist" aria-label="按流派快跳签名">
				{#each SIGNATURE_PACKS as pack (pack.id)}
					<button
						type="button"
						role="tab"
						class="mj-sig-pack-btn"
						class:is-active={activePreset.packId === pack.id}
						aria-selected={activePreset.packId === pack.id}
						onclick={() => jumpToPack(pack.id)}
					>
						<span class="mj-tabular">{pack.id}</span>
						<span>{pack.name}</span>
					</button>
				{/each}
			</div>
		</div>
	</div>
{/if}

<style>
	.mj-sig-band {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.15rem 1.8rem;
		padding: 0.92rem 0 0.96rem;
		border-bottom: 1px dashed var(--mj-border);
	}

	.mj-sig-stage {
		position: relative;
		flex: 0 1 360px;
		min-width: 240px;
		height: 98px;
		padding: 0.25rem 0.6rem;
		border: none;
		border-radius: 10px;
		background: transparent;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: background-color 0.2s ease;
	}

	.mj-sig-stage:hover,
	.mj-sig-stage:focus-visible {
		background-color: color-mix(in srgb, var(--mj-paper-warm) 56%, transparent);
	}

	/* 极淡手账签名底虚线，像纸页落款横线 */
	.mj-sig-baseline {
		position: absolute;
		left: 1.1rem;
		right: 1.1rem;
		bottom: 24px;
		border-bottom: 1px dashed color-mix(in srgb, var(--mj-border-strong) 48%, transparent);
		pointer-events: none;
	}

	.mj-sig-svg {
		position: relative;
		z-index: 1;
		width: 100%;
		height: 100%;
		max-width: 344px;
		overflow: visible;
		transform: rotate(var(--sig-tilt, 0deg));
		filter: drop-shadow(0 1px 0 rgba(72, 46, 36, 0.08));
	}

	.mj-sig-path {
		stroke: color-mix(in srgb, var(--mj-ink) 88%, var(--mj-accent-ink));
		transition: stroke 0.22s ease;
	}

	.mj-sig-path.is-accent {
		stroke: var(--mj-accent);
	}

	/* 末笔 i 上方的专属空心手绘红心（纯正朱红线条手写感，零实心块） */
	.mj-sig-path.is-heart {
		stroke: #e4556d;
		fill: none;
	}

	:global(html.dark) .mj-sig-path.is-heart {
		stroke: #f4728a;
		fill: none;
	}

	.mj-sig-path.is-idle-hidden {
		opacity: 0;
	}

	.mj-sig-nib {
		pointer-events: none;
	}

	.mj-nib-halo {
		fill: color-mix(in srgb, var(--mj-accent) 26%, transparent);
	}

	.mj-nib-core {
		fill: var(--mj-accent);
	}

	.mj-sig-nib:not(.is-accent) .mj-nib-core {
		fill: var(--mj-accent-ink);
	}

	/* 右侧控制区 */
	.mj-sig-panel {
		flex: 1 1 320px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.36rem;
	}

	.mj-sig-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0.42rem;
	}

	.mj-sig-counter {
		font-family: var(--mj-font-mono);
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-ink-3);
	}

	.mj-sig-pack-chip {
		padding: 0.08rem 0.44rem;
		border-radius: 6px;
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 52%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		color: var(--mj-accent-ink);
		font-size: 0.68rem;
		font-weight: 700;
	}

	.mj-sig-name {
		font-family: var(--mj-font-display);
		font-size: 0.88rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.mj-sig-vibe {
		margin: 0;
		font-size: 0.73rem;
		color: var(--mj-ink-3);
		text-align: right;
		line-height: 1.45;
	}

	.mj-sig-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.38rem;
		margin-top: 0.08rem;
	}

	.mj-sig-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		height: 1.84rem;
		padding: 0 0.62rem;
		border-radius: 7px;
		border: 1.5px dashed var(--mj-stitch-card);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-body);
		font-size: 0.74rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			border-color 0.16s ease,
			background-color 0.16s ease,
			color 0.16s ease,
			transform 0.14s var(--v01-ease);
	}

	.mj-sig-btn:hover,
	.mj-sig-btn:focus-visible {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-sig-btn.is-next {
		border-color: color-mix(in srgb, var(--mj-accent) 62%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-sig-btn.is-next:hover,
	.mj-sig-btn.is-next:focus-visible {
		border-color: var(--mj-accent);
		background-color: var(--mj-accent-soft);
	}

	.mj-sig-btn:active {
		transform: translateY(1px) scale(0.95);
	}

	.mj-sig-packs {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.24rem;
		margin-top: 0.14rem;
	}

	.mj-sig-pack-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		height: 1.44rem;
		padding: 0 0.42rem;
		border-radius: 5px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-3);
		font-size: 0.66rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			color 0.15s ease,
			background-color 0.15s ease,
			border-color 0.15s ease;
	}

	.mj-sig-pack-btn:hover {
		color: var(--mj-accent-ink);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 52%, var(--mj-paper));
	}

	.mj-sig-pack-btn.is-active {
		border-color: color-mix(in srgb, var(--mj-accent) 56%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	@media (max-width: 820px) {
		.mj-sig-band {
			flex-direction: column;
			align-items: center;
			gap: 0.72rem;
		}
		.mj-sig-stage {
			width: 100%;
			max-width: 340px;
			height: 90px;
		}
		.mj-sig-panel {
			align-items: center;
		}
		.mj-sig-meta,
		.mj-sig-packs {
			justify-content: center;
		}
		.mj-sig-vibe {
			text-align: center;
		}
	}
</style>
