<script lang="ts">
import { onMount, tick } from "svelte";
import ClientPagination from "@/components/common/ClientPagination.svelte";
import {
	getCurrentPageInstanceId,
	replaceCommittedPageUrl,
} from "@/core/selectionStore";
import { getWorkerApiUrl } from "@/utils/api-config";
import { formatTimezoneOffset } from "@/utils/date-utils";
import { prefetchWalineDynamicCommentCounts } from "@/utils/dynamic-comments-adapter";
import { fetchMemos } from "@/utils/memos-adapter";
import { url } from "@/utils/url-utils";
import { fetchWorkerDynamics } from "@/utils/worker-dynamic-adapter";
import { registerDynamicGallery } from "./dynamic-gallery";
import { registerDynamicInlineComments } from "./dynamic-inline-comments";

type DynamicImage = {
	alt: string;
	src: string;
	title?: string;
	width?: string;
};

type DynamicData = {
	id: string;
	published: number;
	html: string;
	images: DynamicImage[];
	searchText: string;
	pinned?: boolean;
	location?: string;
};

interface MemosConfig {
	enable: boolean;
	apiUrl: string;
	parent?: string;
}

interface Props {
	source: string;
	workerApiUrl?: string;
	itemsPerPage: number;
	showComments: boolean;
	emptyText: string;
	noResultsText: string;
	loadingText: string;
	allYearsText: string;
	timezone: string;
	memos?: MemosConfig;
}

const {
	source,
	workerApiUrl,
	itemsPerPage,
	showComments,
	emptyText,
	noResultsText,
	loadingText,
	allYearsText,
	timezone,
	memos,
}: Props = $props();

let entries = $state<DynamicData[]>([]);
let filtered = $state<DynamicData[]>([]);
let currentPage = $state(1);
let loading = $state(true);
let failed = $state(false);
let isWorkerSource = $state(false);
let templateReady = $state(false);
let list: HTMLElement;
let template: HTMLTemplateElement | null = null;
let searchInput: HTMLInputElement | null = null;
let yearSelect: HTMLSelectElement | null = null;
let restoreAnchorAfterRender = false;
let mountedPageInstanceId: number | null = null;

const pageEntries = $derived(
	filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
);

function pageFromUrl() {
	return Math.max(
		1,
		Number(new URL(window.location.href).searchParams.get("page")) || 1,
	);
}

function updateUrl(clearHash = false) {
	replaceCommittedPageUrl(
		(current) => {
			if (currentPage > 1) {
				current.searchParams.set("page", String(currentPage));
			} else {
				current.searchParams.delete("page");
			}
			if (clearHash) {
				current.hash = "";
			}
		},
		mountedPageInstanceId !== null
			? { expectedPageInstanceId: mountedPageInstanceId }
			: undefined,
	);
}

function getEntryYear(timestamp: number): string {
	return new Intl.DateTimeFormat("en-US", {
		timeZone: timezone || "Asia/Shanghai",
		year: "numeric",
	}).format(new Date(timestamp));
}

function applyFilters(resetPage = true) {
	const query = searchInput?.value.toLocaleLowerCase().trim() || "";
	const year = yearSelect?.value || "all";
	filtered = entries.filter(
		(entry) =>
			(year === "all" || getEntryYear(entry.published) === year) &&
			(!query || entry.searchText.includes(query)),
	);
	if (resetPage) currentPage = 1;
	const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
	currentPage = Math.min(currentPage, totalPages);
	updateUrl(resetPage);
}

function populateYears() {
	if (!yearSelect) return;
	yearSelect.replaceChildren();
	const all = document.createElement("option");
	all.value = "all";
	all.textContent = allYearsText;
	yearSelect.append(all);
	const years = [
		...new Set(entries.map((entry) => getEntryYear(entry.published))),
	];
	for (const year of years) {
		const option = document.createElement("option");
		option.value = String(year);
		option.textContent = String(year);
		yearSelect.append(option);
	}
}

function createItem(entry: DynamicData) {
	if (!template) return null;
	const fragment = template.content.cloneNode(true) as DocumentFragment;
	const root = fragment.querySelector<HTMLElement>("[data-dynamic-entry]");
	if (!root) return null;
	const anchorId = `dynamic-${entry.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
	const isRemoteMemo = Boolean(
		memos?.enable || source.startsWith("http") || isWorkerSource,
	);
	const detailUrl = isRemoteMemo
		? `#${anchorId}`
		: url(`/dynamic/${entry.id}/`);
	root.id = anchorId;
	root.dataset.year = getEntryYear(entry.published);

	const author = root.querySelector<HTMLElement>("[data-dynamic-author]");
	if (author) {
		author.id = `${anchorId}-author`;
		root.querySelector("article")?.setAttribute("aria-labelledby", author.id);
	}
	// 时间戳链接与右上角独立详情图标：均直达详情页
	root
		.querySelectorAll<HTMLAnchorElement>("[data-dynamic-permalink]")
		.forEach((link) => {
			link.href = detailUrl;
		});
	root
		.querySelectorAll<HTMLAnchorElement>("[data-dynamic-detail-link]")
		.forEach((link) => {
			link.href = detailUrl;
		});

	// 点击卡片上的任何交互链接时，记录锚点便于返回时精准恢复视口
	root.addEventListener("click", (e) => {
		const target = (e.target as HTMLElement)?.closest("a, button");
		if (target) {
			try {
				sessionStorage.setItem("last-dynamic-anchor", anchorId);
			} catch {}
		}
	});
	const time = root.querySelector<HTMLTimeElement>("[data-dynamic-time]");
	if (time) {
		const date = new Date(entry.published);
		time.dateTime = date.toISOString();
		// 第三方 API、Worker 和 Memos 使用浏览器本地时区，不做额外时区转换
		if (source.startsWith("http") || memos?.enable || isWorkerSource) {
			time.textContent = date.toLocaleDateString("zh-CN", {
				year: "numeric",
				month: "2-digit",
				day: "2-digit",
				hour: "2-digit",
				minute: "2-digit",
			});
		} else {
			time.textContent = new Intl.DateTimeFormat(
				document.documentElement.lang || undefined,
				{
					timeZone: timezone || "Asia/Shanghai",
					year: "numeric",
					month: "2-digit",
					day: "2-digit",
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit",
				},
			).format(date);
			time.textContent += ` ${formatTimezoneOffset(timezone, date)}`;
		}
	}
	const location = root.querySelector<HTMLElement>("[data-dynamic-location]");
	if (location) {
		const locationText = entry.location?.trim();
		if (locationText) {
			const text = location.querySelector<HTMLElement>(
				"[data-dynamic-location-text]",
			);
			if (text) text.textContent = locationText;
			location.title = locationText;
			location.removeAttribute("hidden");
		} else {
			location.setAttribute("hidden", "");
		}
	}

	const content = root.querySelector<HTMLElement>("[data-dynamic-content]");
	if (content) {
		content.id = `${anchorId}-content`;
		content.innerHTML = entry.html;
		for (const image of entry.images) {
			const element = document.createElement("img");
			element.src = image.src;
			element.alt = image.alt;
			element.loading = "lazy";
			if (image.width) {
				element.dataset.customWidth = image.width;
				element.style.setProperty("--custom-width", image.width);
			}
			if (image.title) element.title = image.title;
			content.append(element);
		}
		const gallery = root.querySelector<HTMLElement>("dynamic-gallery");
		if (gallery) gallery.dataset.sourceId = content.id;
	}

	// 置顶标识
	const pinned = root.querySelector<HTMLElement>("[data-dynamic-pinned]");
	if (pinned) {
		if (entry.pinned) {
			pinned.removeAttribute("hidden");
		} else {
			pinned.setAttribute("hidden", "");
		}
	}

	const comments = root.querySelector<HTMLElement>("dynamic-inline-comments");
	if (comments) {
		if (showComments) {
			const commentPath = `/dynamic/${entry.id}`;
			comments.dataset.src = `/dynamic/comments/?path=${encodeURIComponent(
				`${commentPath}/`,
			)}`;
			comments.dataset.path = commentPath;
			comments.dataset.slug = entry.id;
			comments.dataset.detailUrl = detailUrl;
		} else {
			comments.remove();
		}
	}
	return fragment;
}

function normalizeDynamicAnchorKey(raw: string): string {
	return raw
		.replace(/^dynamic-/, "")
		.replace(/^dyn[_-]/, "")
		.replace(/[_-]+/g, "-")
		.toLowerCase();
}

function findDynamicAnchorElement(rawId: string): HTMLElement | null {
	if (!rawId) return null;
	const exact = document.getElementById(rawId);
	if (exact) return exact;
	const wanted = normalizeDynamicAnchorKey(rawId);
	const nodes = document.querySelectorAll<HTMLElement>(
		"[data-dynamic-entry][id]",
	);
	for (const node of nodes) {
		if (normalizeDynamicAnchorKey(node.id) === wanted) {
			return node;
		}
	}
	return null;
}

function scrollToDynamicAnchor(rawId: string): boolean {
	const target = findDynamicAnchorElement(rawId);
	if (!target) return false;
	target.scrollIntoView({ behavior: "smooth", block: "center" });
	target.classList.add("dynamic-highlight-pulse");
	setTimeout(() => target.classList.remove("dynamic-highlight-pulse"), 2500);
	try {
		sessionStorage.removeItem("last-dynamic-anchor");
	} catch {}
	return true;
}

async function renderItems(items: DynamicData[]) {
	await tick();
	if (!list || !template) return;
	if (showComments) {
		const tplComments = template.content.querySelector<HTMLElement>(
			"dynamic-inline-comments",
		);
		if (
			tplComments?.dataset.commentType === "waline" &&
			tplComments.dataset.serverUrl
		) {
			void prefetchWalineDynamicCommentCounts(
				tplComments.dataset.serverUrl,
				items.map((entry) => `/dynamic/${entry.id}`),
			);
		}
	}
	list.replaceChildren();
	for (const entry of items) {
		const item = createItem(entry);
		if (item) list.append(item);
	}

	// 恢复视口定位：优先读取 URL hash，兜底读取 sessionStorage 记忆的最后浏览锚点
	const targetAnchorId =
		decodeURIComponent(window.location.hash.slice(1)) ||
		(() => {
			try {
				return sessionStorage.getItem("last-dynamic-anchor") || "";
			} catch {
				return "";
			}
		})();

	if (targetAnchorId) {
		setTimeout(() => {
			scrollToDynamicAnchor(targetAnchorId);
		}, 150);
	}
}

function goToPage(page: number) {
	currentPage = page;
	updateUrl(true);
	document
		.querySelector(".page-shell")
		?.scrollIntoView({ behavior: "smooth", block: "start" });
}

$effect(() => {
	if (!templateReady) return;
	renderItems(pageEntries);
});

onMount(() => {
	mountedPageInstanceId = getCurrentPageInstanceId();
	registerDynamicGallery();
	registerDynamicInlineComments();
	const page = list.closest(".page-shell");
	template =
		page?.querySelector<HTMLTemplateElement>("[data-dynamic-item-template]") ??
		null;
	templateReady = template !== null;
	searchInput =
		page?.querySelector<HTMLInputElement>("[data-dynamic-search]") ?? null;
	yearSelect =
		page?.querySelector<HTMLSelectElement>("[data-year-select]") ?? null;
	const filter = () => applyFilters();
	searchInput?.addEventListener("input", filter);
	yearSelect?.addEventListener("change", filter);

	let handleHashAnchor: (() => void) | null = null;

	const load = async () => {
		try {
			if (memos?.enable) {
				entries = await fetchMemos(memos.apiUrl, { parent: memos.parent });
			} else {
				const targetWorkerApi = workerApiUrl || getWorkerApiUrl();
				let workerEntries: DynamicData[] = [];
				try {
					workerEntries = await fetchWorkerDynamics(targetWorkerApi);
				} catch (err) {
					console.warn("[DynamicFeed] Worker dynamics fetch error:", err);
				}

				if (workerEntries.length > 0) {
					entries = workerEntries;
					isWorkerSource = true;
				} else {
					// 优雅回退到本地静态 JSON 数据源
					const response = await fetch(source);
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					entries = (await response.json()) as DynamicData[];
				}
			}
			// 更新页面计数
			const countEl = document.querySelector("[data-dynamic-page-count]");
			if (countEl) countEl.textContent = String(entries.length);
			populateYears();
			currentPage = pageFromUrl();
			applyFilters(false);
			handleHashAnchor = () => {
				let anchorId = decodeURIComponent(window.location.hash.slice(1));
				if (!anchorId) {
					try {
						anchorId = sessionStorage.getItem("last-dynamic-anchor") || "";
					} catch {}
				}
				if (!anchorId) return;
				const wantedKey = normalizeDynamicAnchorKey(anchorId);
				const anchorIndex = filtered.findIndex((entry) => {
					const entryAnchor = `dynamic-${entry.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
					return (
						entryAnchor === anchorId ||
						normalizeDynamicAnchorKey(entryAnchor) === wantedKey
					);
				});
				if (anchorIndex >= 0) {
					const targetPage = Math.floor(anchorIndex / itemsPerPage) + 1;
					if (currentPage !== targetPage) {
						currentPage = targetPage;
						updateUrl();
						restoreAnchorAfterRender = true;
					} else {
						setTimeout(() => {
							scrollToDynamicAnchor(anchorId);
						}, 60);
					}
				}
			};

			handleHashAnchor();
			window.addEventListener("hashchange", handleHashAnchor);
		} catch (error) {
			console.error("Failed to load dynamics", error);
			failed = true;
		} finally {
			loading = false;
		}
	};
	void load();

	return () => {
		searchInput?.removeEventListener("input", filter);
		yearSelect?.removeEventListener("change", filter);
		if (handleHashAnchor) {
			window.removeEventListener("hashchange", handleHashAnchor);
		}
	};
});
</script>

{#if loading}
	<div class="page-loading card-base" role="status">
		<span class="page-loading-spinner" aria-hidden="true"></span>
		<p>{loadingText}</p>
	</div>
{:else if failed || entries.length === 0}
	<div class="page-empty card-base">
		<p>{emptyText}</p>
	</div>
{:else if filtered.length === 0}
	<div class="page-no-results card-base">
		<p>{noResultsText}</p>
	</div>
{/if}

<div class="page-feed" bind:this={list}></div>

{#if !loading && !failed}
	<ClientPagination
		totalItems={filtered.length}
		{itemsPerPage}
		{currentPage}
		onPageChange={goToPage}
	/>
{/if}
