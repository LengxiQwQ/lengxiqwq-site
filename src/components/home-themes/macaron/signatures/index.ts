import { SIGNATURE_PACK_01 } from "./pack01";
import { SIGNATURE_PACK_02 } from "./pack02";
import { SIGNATURE_PACK_03 } from "./pack03";
import { SIGNATURE_PACK_04 } from "./pack04";
import { SIGNATURE_PACK_05 } from "./pack05";
import { SIGNATURE_PACK_06 } from "./pack06";
import { SIGNATURE_PACK_07 } from "./pack07";
import { SIGNATURE_PACK_08 } from "./pack08";
import { SIGNATURE_PACK_09 } from "./pack09";
import { SIGNATURE_PACK_10 } from "./pack10";
import type { FooterSignaturePreset } from "./types";

export interface SignaturePackMeta {
	id: string;
	name: string;
	count: number;
}

export const SIGNATURE_PRESETS: readonly FooterSignaturePreset[] = [
	...SIGNATURE_PACK_01,
	...SIGNATURE_PACK_02,
	...SIGNATURE_PACK_03,
	...SIGNATURE_PACK_04,
	...SIGNATURE_PACK_05,
	...SIGNATURE_PACK_06,
	...SIGNATURE_PACK_07,
	...SIGNATURE_PACK_08,
	...SIGNATURE_PACK_09,
	...SIGNATURE_PACK_10,
];

export const SIGNATURE_PACKS: readonly SignaturePackMeta[] = [
	{ id: "01", name: "回环花体", count: SIGNATURE_PACK_01.length },
	{ id: "02", name: "针管细丝", count: SIGNATURE_PACK_02.length },
	{ id: "03", name: "高挑高定", count: SIGNATURE_PACK_03.length },
	{ id: "04", name: "软萌圆弧", count: SIGNATURE_PACK_04.length },
	{ id: "05", name: "疾风斜掠", count: SIGNATURE_PACK_05.length },
	{ id: "06", name: "回扫托底", count: SIGNATURE_PACK_06.length },
	{ id: "07", name: "远行长尾", count: SIGNATURE_PACK_07.length },
	{ id: "08", name: "极简低平", count: SIGNATURE_PACK_08.length },
	{ id: "09", name: "醇墨秀丽", count: SIGNATURE_PACK_09.length },
	{ id: "10", name: "灵动韵律", count: SIGNATURE_PACK_10.length },
];
