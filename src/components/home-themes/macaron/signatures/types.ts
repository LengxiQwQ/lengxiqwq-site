export interface SignatureStroke {
	/** 流畅手写 SVG 路径（统一在 viewBox 内，禁止用折线硬拼） */
	d: string;
	/** 相对笔宽倍率（默认 1，修饰细丝可 0.55~0.75，主笔锋可 1.15~1.45） */
	width?: number;
	/** 书写该笔前的自然提笔停顿（ms，默认 45） */
	pauseBefore?: number;
	/** 该笔相对书写速度倍率（默认 1，收尾飞白/下划线可 1.35 更凌厉） */
	speed?: number;
	/** 该笔透明度（默认 1，极细衬笔或阴影笔锋可用 0.7~0.9） */
	opacity?: number;
}

export interface FooterSignaturePreset {
	/** 唯一编号，如 "s01-01" ~ "s10-10" */
	id: string;
	/** 所属流派组别（01~10） */
	packId: string;
	/** 流派名称（简短中文） */
	packName: string;
	/** 单款签名名称（简短中文） */
	name: string;
	/** 一句话气质说明 */
	vibe: string;
	/** 统一横向画布尺寸（建议 "0 0 360 110"） */
	viewBox: string;
	/** 基础笔触粗细（px，通常 1.7 ~ 3.2） */
	strokeWidth: number;
	/** 整体书写总目标时长基准（ms，约 1350 ~ 2100） */
	durationMs: number;
	/** 轻微纸面倾角（deg，默认 0，可 -3 ~ 2） */
	tiltDeg?: number;
	/** 可选点缀笔（如飞白衬线）使用主题强调色渲染的笔画索引（0-based） */
	accentStrokeIndices?: number[];
	/** 末笔 `i` 上方红色空心手绘小爱心的笔画索引（始终使用正红钢笔线描渲染） */
	heartStrokeIndices?: number[];
	/** 严格按人类真实落笔顺序排列的连贯手写笔画 */
	strokes: SignatureStroke[];
}
