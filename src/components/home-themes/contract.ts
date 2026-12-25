import type { Component } from "svelte";
import type {
	MacaronBaseShellData,
	MacaronHomeData,
	MacaronShellData,
} from "./macaron/types";

/**
 * 主题无关的统一主页数据契约
 * 未来任何新主页主题（像素风、极简杂志、和风茶室等）均直接消费此标准结构，
 * 无需重复编写 Astro Content Collection / 图片解析 / 统计查询逻辑。
 */
export type HomePageData = MacaronHomeData;

/** 全站手账外壳完整数据契约（含全量文章/项目，适用于首页） */
export type ShellPageData = MacaronShellData;

/** 轻量子页面外壳数据契约（省略全量文章以瘦身 SSR HTML，配合搜索懒拉取） */
export type SubpageShellData = MacaronBaseShellData;

/** 标准自定义主页主题组件签名 */
export type HomeThemeComponent = Component<{ data: HomePageData }>;
