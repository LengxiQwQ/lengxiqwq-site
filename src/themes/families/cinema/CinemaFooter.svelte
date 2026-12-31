<script lang="ts">
interface Props {
	siteTitle: string;
}

let { siteTitle }: Props = $props();
</script>

<footer class="cinema-footer" aria-label="影院家族页脚">
	<div class="cinema-footer-inner">
		<span>{siteTitle} · 无侧栏全屏异构家族开发样例</span>
		<div class="cinema-footer-links">
			<a href="/">首页</a>
			<a href="/archive/">归档</a>
			<a href="/chat/">茶室</a>
		</div>
	</div>
</footer>

<style>
	.cinema-footer {
		max-width: 1120px;
		margin: 2.5rem auto 2rem;
		padding: 1.1rem 1.25rem 0;
		border-top: 1px solid var(--site-border);
	}

	.cinema-footer-inner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		font-size: 0.82rem;
		color: var(--site-ink-mute);
	}

	.cinema-footer-links {
		display: inline-flex;
		gap: 0.9rem;
	}

	.cinema-footer-links a {
		color: var(--site-accent-ink);
		text-decoration: none;
		font-weight: 600;
	}
</style>
