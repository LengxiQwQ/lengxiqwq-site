<script lang="ts">
import {
	CURATED_HERO_STAMPS,
	CURATED_STAMP_BY_ID,
	type HeroStampVariant,
} from "./curatedStickers";

interface Props {
	stampId?: string;
	todayStamp: string;
	topText?: string;
	bottomText?: string;
}

let {
	stampId = "shop-postal",
	todayStamp,
	topText,
	bottomText,
}: Props = $props();

const meta = $derived(
	CURATED_STAMP_BY_ID.get(stampId) ?? CURATED_HERO_STAMPS[4],
);
const kind = $derived<HeroStampVariant>(meta.id);
const displayTop = $derived(topText || meta.topText);
const displayBottom = $derived(bottomText || meta.bottomText);
</script>

{#if kind === "airmail-slip"}
	<!-- 2. 航空便蓝红条纹信笺回执 -->
	<div class="hz-airmail" aria-hidden="true">
		<span class="hz-air-band"></span>
		<span class="hz-air-title">{meta.topText}</span>
		<span class="hz-air-date mj-tabular">{todayStamp}</span>
		<span class="hz-air-sub">{meta.bottomText}</span>
		<span class="hz-air-band"></span>
	</div>
{:else if kind === "livehouse-stub"}
	<!-- 3. 下北泽卡带 Livehouse 票根 -->
	<div class="hz-stub" aria-hidden="true">
		<span class="hz-stub-head">
			<span class="hz-stub-tag">{meta.codeText}</span>
			<span class="hz-stub-no mj-tabular">{meta.topText}</span>
		</span>
		<span class="hz-stub-body">{meta.bottomText}</span>
		<span class="hz-stub-foot mj-tabular">{todayStamp}</span>
	</div>
{:else if kind === "herbarium-tag"}
	<!-- 4. 花房压花植物标本签 -->
	<div class="hz-herbarium" aria-hidden="true">
		<span class="hz-herb-head">
			<span>{meta.topText}</span>
			<span class="mj-tabular">{meta.codeText}</span>
		</span>
		<span class="hz-herb-sprig">
			<svg viewBox="0 0 48 18" width="46" height="16" fill="none">
				<path d="M5 13C15 11 28 8 43 5" stroke="var(--mj-mint-ink)" stroke-width="1.35" stroke-linecap="round" />
				<path d="M16 11c-1.5-4 1.5-6.5 4.8-5.2-1 3.3-2.5 4.8-4.8 5.2Z" fill="color-mix(in srgb, var(--mj-mint) 40%, var(--mj-paper))" stroke="var(--mj-mint-ink)" stroke-width="1.1" />
				<path d="M27 8.4c2.8 2.4 5.8 1.5 6.4-1.4-2.8-1.4-4.8-.6-6.4 1.4Z" fill="color-mix(in srgb, var(--mj-mint) 40%, var(--mj-paper))" stroke="var(--mj-mint-ink)" stroke-width="1.1" />
				<circle cx="38" cy="5.5" r="2.2" fill="var(--mj-pink-soft)" stroke="var(--mj-pink-ink)" stroke-width="1" />
			</svg>
		</span>
		<span class="hz-herb-bot">{meta.bottomText}</span>
	</div>
{:else if kind === "washi-date"}
	<!-- 5. 马卡龙和纸胶带日期签 -->
	<div class="hz-washi" aria-hidden="true">
		<span class="hz-washi-strip"></span>
		<span class="hz-washi-top">{meta.topText}</span>
		<span class="hz-washi-date mj-tabular">{todayStamp}</span>
		<span class="hz-washi-bot">{meta.bottomText}</span>
	</div>
{:else if kind === "teahouse-oval"}
	<!-- 6. 甜品茶室椭圆印章 -->
	<div class="hz-oval" aria-hidden="true">
		<span class="hz-oval-top">{meta.topText}</span>
		<span class="hz-oval-mid">{meta.bottomText}</span>
		<span class="hz-oval-date mj-tabular">{todayStamp}</span>
	</div>
{:else if kind === "kyoto-hanko"}
	<!-- 7. 京都朱红和纸方印 -->
	<div class="hz-hanko" aria-hidden="true">
		<span class="hz-hanko-inner">
			<span class="hz-hanko-col">{meta.topText}</span>
			<span class="hz-hanko-col is-sub">{meta.bottomText}</span>
		</span>
	</div>
{:else if kind === "exlibris-crest"}
	<!-- 8. 童话古籍星月藏书票 -->
	<div class="hz-exlibris" aria-hidden="true">
		<span class="hz-ex-top">{meta.topText}</span>
		<svg class="hz-ex-ico" viewBox="0 0 28 18" width="26" height="16" fill="none">
			<path
				d="M15.6 3.2A6.2 6.2 0 1 0 19.5 13.8 5 5 0 0 1 15.6 3.2Z"
				fill="color-mix(in srgb, var(--mj-lemon) 55%, var(--mj-paper))"
				stroke="var(--mj-ink-2)"
				stroke-width="1.2"
				stroke-linejoin="round"
			/>
			<path d="M21 5v4M19 7h4" stroke="var(--mj-accent)" stroke-width="1.25" stroke-linecap="round" />
		</svg>
		<span class="hz-ex-bot">{meta.bottomText}</span>
		<span class="hz-ex-date mj-tabular">{todayStamp}</span>
	</div>
{:else if kind === "school-punch"}
	<!-- 9. 放学后手账打卡章 -->
	<div class="hz-school" aria-hidden="true">
		<span class="hz-school-top">{meta.topText}</span>
		<span class="hz-school-mid">{meta.bottomText}</span>
		<span class="hz-school-date mj-tabular">{todayStamp}</span>
	</div>
{:else}
	<!-- 经典「冷汐的杂货铺」朱红双圈邮戳（支持刷新/换一批动态变换文案） -->
	<div class="hz-postal-classic" aria-hidden="true">
		<span class="hz-postal-top">{displayTop}</span>
		<span class="hz-postal-date mj-tabular">{todayStamp}</span>
		<span class="hz-postal-bot">{displayBottom}</span>
	</div>
{/if}

<style>
	/* 航空便信笺签 */
	.hz-airmail {
		width: 96px;
		border-radius: 5px;
		overflow: hidden;
		background: var(--mj-paper);
		border: 1.5px solid color-mix(in srgb, var(--mj-sky) 64%, var(--mj-border-strong));
		box-shadow: 0 5px 14px -5px rgba(72, 54, 44, 0.2);
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.hz-air-band {
		width: 100%;
		height: 5px;
		background: repeating-linear-gradient(
			-55deg,
			var(--mj-sky) 0 7px,
			var(--mj-paper) 7px 12px,
			var(--mj-pink) 12px 19px,
			var(--mj-paper) 19px 24px
		);
	}

	.hz-air-title {
		margin-top: 5px;
		font-family: var(--mj-font-mono);
		font-size: 0.64rem;
		font-weight: 800;
		letter-spacing: 0.12em;
		color: var(--mj-sky-ink);
	}

	.hz-air-date {
		font-family: var(--mj-font-mono);
		font-size: 0.54rem;
		color: var(--mj-ink-3);
		padding: 1px 0;
	}

	.hz-air-sub {
		margin-bottom: 5px;
		font-family: var(--mj-font-display);
		font-size: 0.58rem;
		font-weight: 700;
		color: var(--mj-ink);
		letter-spacing: 0.06em;
	}

	/* 3. 下北泽卡带票根 */
	.hz-stub {
		width: 96px;
		padding: 6px 8px;
		border-radius: 5px;
		background: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-lemon-soft));
		border: 1.5px dashed color-mix(in srgb, var(--mj-ink-3) 55%, var(--mj-accent));
		box-shadow: 0 5px 14px -5px rgba(72, 52, 40, 0.2);
		display: flex;
		flex-direction: column;
		gap: 3px;
		text-align: center;
	}

	.hz-stub-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-bottom: 3px;
		border-bottom: 1px dashed var(--mj-border-strong);
		font-family: var(--mj-font-mono);
		font-size: 0.52rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.hz-stub-tag {
		padding: 0 3px;
		border-radius: 2px;
		background: var(--mj-accent-soft);
	}

	.hz-stub-body {
		font-family: var(--mj-font-display);
		font-size: 0.68rem;
		font-weight: 700;
		color: var(--mj-ink);
		letter-spacing: 0.04em;
	}

	.hz-stub-foot {
		font-family: var(--mj-font-mono);
		font-size: 0.52rem;
		color: var(--mj-ink-3);
	}

	/* 4. 花房压花标本签 */
	.hz-herbarium {
		width: 94px;
		padding: 6px 7px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-mint-soft));
		border: 1.5px solid color-mix(in srgb, var(--mj-mint) 62%, var(--mj-border-strong));
		box-shadow:
			inset 0 0 0 2px var(--mj-paper),
			inset 0 0 0 3px color-mix(in srgb, var(--mj-mint) 36%, transparent),
			0 5px 14px -5px rgba(62, 74, 58, 0.18);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
	}

	.hz-herb-head {
		width: 100%;
		display: flex;
		justify-content: space-between;
		font-family: var(--mj-font-mono);
		font-size: 0.48rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: var(--mj-mint-ink);
	}

	.hz-herb-sprig {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 2px 0;
	}

	.hz-herb-bot {
		font-family: var(--mj-font-display);
		font-size: 0.58rem;
		font-weight: 700;
		color: var(--mj-ink);
		letter-spacing: 0.05em;
	}

	/* 5. 和纸胶带日期签 */
	.hz-washi {
		position: relative;
		width: 96px;
		padding: 10px 8px 6px;
		border-radius: 4px;
		background: var(--mj-paper);
		border: 1.25px dashed var(--mj-border-strong);
		box-shadow: 0 5px 14px -5px rgba(84, 58, 42, 0.18);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		text-align: center;
	}

	.hz-washi-strip {
		position: absolute;
		top: -6px;
		left: 50%;
		transform: translateX(-50%) rotate(-2deg);
		width: 44px;
		height: 11px;
		border-radius: 2px;
		background: repeating-linear-gradient(
			-45deg,
			color-mix(in srgb, var(--mj-pink) 62%, transparent) 0 4px,
			color-mix(in srgb, var(--mj-lemon-soft) 92%, transparent) 4px 8px
		);
		opacity: 0.92;
	}

	.hz-washi-top {
		font-family: var(--mj-font-display);
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.hz-washi-date {
		font-family: var(--mj-font-mono);
		font-size: 0.54rem;
		color: var(--mj-ink-3);
		padding: 1px 4px;
		border-top: 1px dotted var(--mj-border-strong);
		border-bottom: 1px dotted var(--mj-border-strong);
	}

	.hz-washi-bot {
		font-size: 0.58rem;
		font-weight: 600;
		color: var(--mj-ink-2);
	}

	/* 6. 甜品茶室椭圆印章 */
	.hz-oval {
		width: 96px;
		padding: 8px 10px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-pink-soft));
		border: 2px solid color-mix(in srgb, var(--mj-pink) 76%, var(--mj-seal));
		box-shadow:
			inset 0 0 0 2.5px var(--mj-paper),
			inset 0 0 0 3.5px color-mix(in srgb, var(--mj-pink) 46%, transparent),
			0 5px 14px -5px rgba(130, 62, 74, 0.22);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1.5px;
		color: var(--mj-pink-ink);
		text-align: center;
	}

	.hz-oval-top {
		font-family: var(--mj-font-mono);
		font-size: 0.5rem;
		font-weight: 800;
		letter-spacing: 0.12em;
	}

	.hz-oval-mid {
		font-family: var(--mj-font-display);
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.hz-oval-date {
		font-family: var(--mj-font-mono);
		font-size: 0.5rem;
		opacity: 0.85;
	}

	/* 7. 京都和纸朱红方印 */
	.hz-hanko {
		width: 72px;
		height: 72px;
		padding: 5px;
		border-radius: 6px;
		background: color-mix(in srgb, var(--mj-paper) 95%, transparent);
		border: 2.2px solid color-mix(in srgb, var(--mj-seal) 84%, transparent);
		box-shadow: 0 5px 14px -5px rgba(154, 48, 38, 0.22);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.hz-hanko-inner {
		width: 100%;
		height: 100%;
		border-radius: 3px;
		border: 1px solid color-mix(in srgb, var(--mj-seal) 55%, transparent);
		display: flex;
		flex-direction: row-reverse;
		align-items: center;
		justify-content: center;
		gap: 6px;
		color: var(--mj-seal-ink);
	}

	.hz-hanko-col {
		writing-mode: vertical-rl;
		font-family: var(--mj-font-display);
		font-size: 0.66rem;
		font-weight: 800;
		letter-spacing: 0.08em;
		line-height: 1;
	}

	.hz-hanko-col.is-sub {
		font-size: 0.58rem;
		opacity: 0.84;
	}

	/* 8. 童话古籍星月藏书票 */
	.hz-exlibris {
		width: 86px;
		padding: 7px 6px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--mj-paper) 94%, var(--mj-lavender-soft));
		border: 1.5px solid color-mix(in srgb, var(--mj-lavender) 72%, var(--mj-border-strong));
		box-shadow:
			inset 0 0 0 2.5px var(--mj-paper),
			inset 0 0 0 3.5px color-mix(in srgb, var(--mj-lavender) 44%, transparent),
			0 5px 14px -5px rgba(74, 58, 108, 0.2);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		text-align: center;
	}

	.hz-ex-top {
		font-family: var(--mj-font-mono);
		font-size: 0.5rem;
		font-weight: 800;
		letter-spacing: 0.12em;
		color: var(--mj-lavender-ink);
	}

	.hz-ex-ico {
		display: block;
		margin: 1px 0;
	}

	.hz-ex-bot {
		font-family: var(--mj-font-display);
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--mj-ink);
	}

	.hz-ex-date {
		font-family: var(--mj-font-mono);
		font-size: 0.48rem;
		color: var(--mj-ink-3);
	}

	/* 9. 放学后手账打卡章 */
	.hz-school {
		width: 92px;
		padding: 6px 8px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--mj-paper) 95%, var(--mj-lemon-soft));
		border: 1.8px dashed color-mix(in srgb, var(--mj-lemon) 88%, var(--mj-border-strong));
		box-shadow: 0 5px 14px -5px rgba(92, 72, 34, 0.18);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		text-align: center;
	}

	.hz-school-top {
		font-family: var(--mj-font-display);
		font-size: 0.58rem;
		font-weight: 800;
		color: var(--mj-lemon-ink);
		letter-spacing: 0.08em;
	}

	.hz-school-mid {
		font-size: 0.64rem;
		font-weight: 700;
		color: var(--mj-ink);
		padding: 1px 0;
		border-top: 1px solid color-mix(in srgb, var(--mj-lemon) 55%, transparent);
		border-bottom: 1px solid color-mix(in srgb, var(--mj-lemon) 55%, transparent);
	}

	.hz-school-date {
		font-family: var(--mj-font-mono);
		font-size: 0.5rem;
		color: var(--mj-ink-3);
	}

	/* 10. 经典「冷汐的杂货铺 · 到此一游」朱红双圈邮戳 */
	.hz-postal-classic {
		width: 82px;
		height: 82px;
		border-radius: 999px;
		border: 2px solid color-mix(in srgb, var(--mj-seal) 80%, transparent);
		background: color-mix(in srgb, var(--mj-paper) 92%, transparent);
		box-shadow:
			inset 0 0 0 3px var(--mj-paper),
			inset 0 0 0 4.5px color-mix(in srgb, var(--mj-seal) 52%, transparent),
			0 5px 14px -5px rgba(150, 50, 40, 0.22);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		color: var(--mj-seal-ink);
		text-align: center;
	}

	.hz-postal-top,
	.hz-postal-bot {
		font-family: var(--mj-font-display);
		font-size: 0.55rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		line-height: 1.1;
	}

	.hz-postal-date {
		font-family: var(--mj-font-mono);
		font-size: 0.54rem;
		font-weight: 700;
		padding: 1px 5px;
		border-top: 1px solid color-mix(in srgb, var(--mj-seal) 48%, transparent);
		border-bottom: 1px solid color-mix(in srgb, var(--mj-seal) 48%, transparent);
	}
</style>
