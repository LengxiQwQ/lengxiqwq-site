import { computePosition, flip, offset, shift } from "@floating-ui/dom";

interface Preview {
	label: string;
}

export function preview(node: HTMLElement, content: Preview): {
	update(next: Preview): void;
	destroy(): void;
} {
	let popup: HTMLDivElement | undefined;
	function hide() {
		popup?.remove();
		popup = undefined;
		document.removeEventListener("scroll", hide, true);
	}
	function show(event: PointerEvent) {
		if (event.pointerType !== "mouse") return;
		hide();
		const card = document.createElement("div");
		popup = card;
		card.className = "site-emoji-preview";
		card.setAttribute("aria-hidden", "true");
		card.append(content.label);
		document.body.append(card);
		document.addEventListener("scroll", hide, true);
		void computePosition(node, card, {
			strategy: "fixed", placement: "top",
			middleware: [offset(8), flip(), shift({padding: 8})],
		}).then(({x, y}) => {
			Object.assign(card.style, {left: x + "px", top: y + "px", visibility: "visible"});
		});
	}
	node.addEventListener("pointerenter", show);
	node.addEventListener("pointerleave", hide);
	node.addEventListener("click", hide);
	return {
		update(next) { content = next; },
		destroy() {
			hide();
			node.removeEventListener("pointerenter", show);
			node.removeEventListener("pointerleave", hide);
			node.removeEventListener("click", hide);
		},
	};
}
