<script lang="ts">
import { onMount, tick } from "svelte";
import { playZakkaSfx } from "./zakkaSfx";

interface SignatureStroke {
	d: string;
	width?: number;
	opacity?: number;
	pauseBefore?: number;
	speed?: number;
	isHeart?: boolean;
}

/**
 * 精修定稿版 LengxiQwQ 一笔手写签名（#07 蕾丝细丝 + #11 温和鹅蛋椭圆双 Q）：
 * - 字母主体（L e n g x i Q w Q）稳落内置虚线基线 y = 70.6
 * - 小写 g 下延回环越过基线延伸至 y ≈ 94，内联排版通过精确下挂偏移对齐左侧中文站名基线
 * - 末笔 i 上方独立缓速勾勒空心红心
 */
const SIGNATURE_VIEWBOX = "12 20 336 82";
const SIGNATURE_STROKE_WIDTH = 2.04;
const SIGNATURE_DURATION_MS = 1980;

const SIGNATURE_STROKES: readonly SignatureStroke[] = [
	{
		d: [
			"M 45.2 43.2",
			"C 51.5 36.7, 58.0 30.6, 54.8 29.0",
			"C 51.1 27.8, 46.6 36.3, 44.6 47.2",
			"C 42.8 56.1, 40.8 64.6, 39.7 68.8",
			"C 38.3 71.7, 34.3 70.9, 36.1 67.5",
			"C 37.9 64.3, 42.6 68.6, 49.0 70.0",
			"C 55.0 71.1, 61.5 67.4, 66.8 62.7",
			"C 73.8 58.2, 79.0 54.2, 76.5 52.7",
			"C 73.2 51.0, 66.7 56.0, 65.2 63.2",
			"C 63.8 70.2, 69.0 72.1, 76.3 68.8",
			"C 80.3 66.6, 83.9 60.0, 87.1 53.7",
			"C 85.4 59.7, 83.8 65.8, 82.8 70.4",
			"C 85.7 62.4, 91.4 53.9, 96.5 53.7",
			"C 101.0 53.7, 100.3 60.4, 97.1 69.2",
			"C 96.3 71.6, 101.1 71.0, 106.3 65.7",
			"C 115.1 59.7, 119.7 54.4, 122.1 54.4",
			"C 117.6 51.2, 107.2 55.7, 106.0 63.2",
			"C 104.9 70.1, 112.3 71.8, 117.7 66.1",
			"C 119.7 62.8, 121.4 58.1, 122.4 54.4",
			"C 119.4 65.6, 115.0 80.8, 110.6 90.6",
			"C 106.8 97.6, 94.8 96.2, 100.8 85.0",
			"C 106.1 75.0, 122.2 69.4, 129.4 62.9",
			"C 133.1 59.7, 136.2 55.7, 137.9 53.7",
			"C 140.7 59.1, 144.9 64.8, 148.0 69.8",
			"C 151.2 71.2, 153.6 63.8, 158.0 53.7",
			"C 156.4 59.7, 154.9 65.8, 154.1 69.8",
			"C 155.4 72.2, 172.0 71.8, 190.0 70.0",
			"C 204.0 69.0, 212.0 58.0, 211.0 46.0",
			"C 210.0 35.0, 201.0 31.0, 192.0 33.0",
			"C 181.0 36.0, 176.0 48.0, 178.0 61.0",
			"C 180.0 68.0, 185.0 71.0, 192.0 70.0",
			"C 199.5 68.4, 203.0 61.8, 198.6 60.2",
			"C 194.2 58.8, 195.8 66.4, 203.8 70.8",
			"C 209.2 73.6, 215.2 70.6, 218.8 64.6",
			"C 221.0 60.4, 222.6 56.4, 223.6 53.6",
			"C 222.7 61.8, 223.5 70.2, 227.9 69.8",
			"C 231.8 69.8, 233.2 61.8, 235.9 54.6",
			"C 235.2 61.8, 236.2 70.2, 240.4 69.8",
			"C 244.3 69.8, 245.7 61.8, 248.5 54.3",
			"C 247.5 63.1, 250.0 70.6, 259.2 70.6",
			"C 265.0 70.6, 271.2 70.5, 276.0 70.0",
			"C 290.0 69.0, 298.0 58.0, 297.0 46.0",
			"C 296.0 35.0, 287.0 31.0, 278.0 33.0",
			"C 267.0 36.0, 262.0 48.0, 264.0 61.0",
			"C 266.0 68.0, 271.0 71.0, 278.0 70.0",
			"C 285.5 68.4, 289.0 61.8, 284.6 60.2",
			"C 280.4 58.8, 281.8 66.8, 290.8 70.8",
			"C 300.2 73.6, 307.8 67.6, 306.0 62.2",
			"C 304.4 57.8, 299.4 62.0, 301.4 67.4",
			"C 303.8 72.8, 311.0 72.4, 319.2 66.0",
		].join(" "),
		width: 1,
		pauseBefore: 0,
		speed: 0.95,
	},
	{
		d: "M 134.5 70.0 C 140.2 64.6, 146.0 58.9, 151.6 52.8",
		width: 0.9,
		pauseBefore: 50,
		speed: 1.35,
	},
	{
		d: "M 160.6 42.2 C 159.9 38.5, 156.8 38.4, 156.3 42.0 C 156.0 44.2, 158.7 45.5, 159.9 47.1 C 161.6 45.9, 164.5 45.4, 164.8 43.2 C 165.3 39.6, 162.3 38.8, 160.6 42.2",
		width: 1.02,
		pauseBefore: 78,
		speed: 0.9,
		isHeart: true,
	},
];

let isWriting = $state(false);
let hasPlayedOnce = $state(false);
let triggerEl: HTMLButtonElement | null = $state(null);
let svgEl: SVGSVGElement | null = $state(null);

// 实时笔尖柔光追踪坐标（SVG viewBox 坐标系）
let nibVisible = $state(false);
let nibX = $state(0);
let nibY = $state(0);
let nibIsHeart = $state(false);

let rafId = 0;
let playGeneration = 0;

function easeCalligraphy(t: number): number {
	return t < 0.5 ? 2.4 * t * t * (1 - 0.35 * t) : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeHeart(t: number): number {
	return 0.5 - 0.5 * Math.cos(Math.PI * t);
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

	const items = paths.map((el, idx) => {
		const stroke = SIGNATURE_STROKES[idx];
		let len = 0;
		try {
			len = el.getTotalLength();
		} catch {
			len = 40;
		}
		const safeLen = Math.max(len, 1);
		const speed = Math.max(0.4, stroke?.speed ?? 1);
		const pauseBefore = idx === 0 ? 55 : Math.max(0, stroke?.pauseBefore ?? 50);
		return {
			el,
			len: safeLen,
			pauseBefore,
			weight: safeLen / speed,
			baseOpacity: stroke?.opacity ?? 1,
			isHeart: Boolean(stroke?.isHeart),
			startMs: 0,
			durMs: 120,
		};
	});

	const bodyWeight =
		items.reduce((acc, it) => acc + (it.isHeart ? 0 : it.weight), 0) || 1;
	const bodyPauses = items.reduce(
		(acc, it) => acc + (it.isHeart ? 0 : it.pauseBefore),
		0,
	);
	const bodyBudget = Math.max(920, SIGNATURE_DURATION_MS - bodyPauses * 0.5);

	let cursorMs = 0;
	for (const it of items) {
		const pause = it.isHeart ? Math.max(135, it.pauseBefore) : it.pauseBefore;
		cursorMs += pause;
		it.startMs = cursorMs;

		if (it.isHeart) {
			it.durMs = Math.round(Math.max(580, Math.min(740, it.len * 20)));
		} else {
			it.durMs = Math.max(85, (it.weight / bodyWeight) * bodyBudget);
		}
		cursorMs += it.durMs;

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
			const eased = it.isHeart ? easeHeart(localT) : easeCalligraphy(localT);
			const drawnLen = it.len * eased;
			it.el.style.strokeDashoffset = `${Math.max(0, it.len - drawnLen)}`;
			it.el.style.opacity = String(it.baseOpacity);

			if (localT < 1) {
				try {
					const pt = it.el.getPointAtLength(drawnLen);
					nibX = pt.x;
					nibY = pt.y;
					nibIsHeart = it.isHeart;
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

function replaySignature() {
	playZakkaSfx("paper");
	void playSignatureAnimation();
}

onMount(() => {
	let playObserver: IntersectionObserver | null = null;

	if (triggerEl && typeof IntersectionObserver !== "undefined") {
		playObserver = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting && !hasPlayedOnce) {
					void playSignatureAnimation();
					playObserver?.disconnect();
					playObserver = null;
				}
			},
			{ threshold: 0.2 },
		);
		playObserver.observe(triggerEl);
	} else {
		void playSignatureAnimation();
	}

	return () => {
		cancelAnimation();
		playObserver?.disconnect();
	};
});
</script>

<button
	bind:this={triggerEl}
	type="button"
	class="mj-sig-inline"
	class:is-writing={isWriting}
	aria-label="点击重播 LengxiQwQ 手写签名"
	onclick={replaySignature}
>
	<svg
		bind:this={svgEl}
		class="mj-sig-svg"
		viewBox={SIGNATURE_VIEWBOX}
		fill="none"
		role="img"
		aria-label="LengxiQwQ 手写签名"
	>
		<!-- 与签名坐标锁死同步的极淡底虚线，全尺寸零空隙贴齐，g 下延自然越线 -->
		<line
			class="mj-sig-baseline"
			x1="22"
			y1="70.6"
			x2="336"
			y2="70.6"
			stroke-width="1.15"
			stroke-dasharray="3.6 3.6"
			aria-hidden="true"
		/>

		{#each SIGNATURE_STROKES as stroke, sIdx (sIdx)}
			<path
				data-sig-stroke={sIdx}
				data-sig-heart={stroke.isHeart ? "true" : undefined}
				d={stroke.d}
				class="mj-sig-path"
				class:is-heart={stroke.isHeart}
				class:is-idle-hidden={!hasPlayedOnce}
				stroke-width={(SIGNATURE_STROKE_WIDTH * (stroke.width ?? 1)).toFixed(2)}
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		{/each}

		{#if nibVisible}
			<g class="mj-sig-nib" class:is-heart={nibIsHeart} aria-hidden="true">
				<circle cx={nibX} cy={nibY} r="5.6" class="mj-nib-halo" />
				<circle cx={nibX} cy={nibY} r="2.4" class="mj-nib-core" />
			</g>
		{/if}
	</svg>
</button>

<style>
	/*
	 * 亚像素基线锁定（viewBox="12 20 336 82"，签名基线 y = 70.6）：
	 * - 按钮自身保持与左侧 1.06rem 中文站名一致的 22px 行盒高度，避免把整行压歪；
	 * - SVG 绝对定位并将 top 偏移至基线落点（y_vb=70.6 精确对齐中文底线 ~19.2px）：
	 *   L/Q 顶高与汉字上沿齐平，L e n x i Q w Q 稳落同一条基线，仅 g 下延环自然垂落出基线下方。
	 */
	.mj-sig-inline {
		--sig-w: 144px;
		--sig-h: calc(var(--sig-w) * 82 / 336);
		position: relative;
		display: inline-block;
		width: var(--sig-w);
		height: 22px;
		padding: 0;
		margin: 0 0 0 -1px;
		border: none;
		background: transparent;
		cursor: pointer;
		flex-shrink: 0;
		overflow: visible;
	}

	.mj-sig-inline::before {
		content: "";
		position: absolute;
		inset: -4px -6px -8px -6px;
		border-radius: 7px;
		background: transparent;
		transition: background-color 0.2s ease;
		pointer-events: none;
	}

	.mj-sig-inline:hover::before,
	.mj-sig-inline:focus-visible::before {
		background-color: color-mix(in srgb, var(--mj-paper-warm) 56%, transparent);
	}

	.mj-sig-svg {
		position: absolute;
		left: 0;
		top: calc(17.8px - var(--sig-h) * 0.6171);
		display: block;
		width: 100%;
		height: var(--sig-h);
		overflow: visible;
		filter: drop-shadow(0 0.5px 0 rgba(72, 46, 36, 0.08));
	}

	.mj-sig-baseline {
		stroke: color-mix(in srgb, var(--mj-border-strong) 52%, transparent);
		pointer-events: none;
	}

	.mj-sig-path {
		stroke: color-mix(in srgb, var(--mj-ink) 88%, var(--mj-accent-ink));
		transition: stroke 0.22s ease;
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
		fill: var(--mj-accent-ink);
	}

	.mj-sig-nib.is-heart .mj-nib-halo {
		fill: rgba(228, 85, 109, 0.24);
	}

	.mj-sig-nib.is-heart .mj-nib-core {
		fill: #e4556d;
	}

	@media (max-width: 680px) {
		.mj-sig-inline {
			--sig-w: 126px;
		}
	}
</style>
