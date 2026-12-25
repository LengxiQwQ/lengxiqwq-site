import type { Component } from "svelte";
import type { MacaronHomeData } from "./macaron/types";

/**
 * 主题无关的统一主页数据契约
 * 未来任何新主页主题（像素风、极简杂志、和风茶室等）均直接消费此标准结构，
 * 无需重复编写 Astro Content Collection / 图片解析 / 统计查询逻辑。
 */
export type HomePageData = MacaronHomeData;

/** 标准自定义主页主题组件签名 */
export type HomeThemeComponent = Component<{ data: HomePageData }>;
