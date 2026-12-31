import type {
	SiteFullShellData,
	SiteHomeComponent,
	SiteHomeData,
	SiteShellData,
} from "@/themes/contracts";

/**
 * 主题无关的统一主页数据契约（消费中立契约层，不再直接别名手账专属类型）
 */
export type HomePageData = SiteHomeData;

/** 全站外壳完整数据契约（含全量文章/项目，适用于首页） */
export type ShellPageData = SiteFullShellData;

/** 轻量子页面外壳数据契约（省略全量文章以瘦身 SSR HTML，配合搜索懒拉取） */
export type SubpageShellData = SiteShellData;

/** 标准自定义主页主题组件签名 */
export type HomeThemeComponent = SiteHomeComponent;
