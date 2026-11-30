// Czysta geometria tablicy – bez Reacta i bez Firebase (łatwo testować).

export const round2 = (v) => Math.round(v * 100) / 100;

/* ------------------------------------------------------------------ */
/*  Skalowanie danych ścieżki SVG (M, L, H, V, C, A, Z...)             */
/* ------------------------------------------------------------------ */

const TOKEN_RE =
	/([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
const PARAM_COUNT = {
	M: 2,
	L: 2,
	H: 1,
	V: 1,
	C: 6,
	S: 4,
	Q: 4,
	T: 2,
	A: 7,
	Z: 0,
};

const fmt = (n) => String(Math.round(n * 1000) / 1000);

/**
 * Zwraca ścieżkę przeskalowaną o (sx, sy) "w danych", a nie przez transformację węzła.
 * Dzięki temu grubość obrysu zostaje w jednostkach logicznych i skaluje się
 * razem z zoomem sceny tak samo jak ołówek (nie zniekształca się przy rozciąganiu figury).
 */
export const scalePathData = (d, sx = 1, sy = 1) => {
	const flip = sx * sy < 0;
	const out = [];
	let upper = "";
	let idx = 0;

	for (const m of d.matchAll(TOKEN_RE)) {
		if (m[1]) {
			upper = m[1].toUpperCase();
			idx = 0;
			out.push(m[1]);
			continue;
		}

		const v = parseFloat(m[2]);
		const count = PARAM_COUNT[upper];
		const i = count ? idx % count : 0;
		idx += 1;

		let r;
		if (upper === "H") {
			r = v * sx;
		} else if (upper === "V") {
			r = v * sy;
		} else if (upper === "A") {
			if (i === 0) r = v * Math.abs(sx);
			else if (i === 1) r = v * Math.abs(sy);
			else if (i === 2 || i === 3) r = v;
			else if (i === 4) r = flip ? 1 - v : v;
			else if (i === 5) r = v * sx;
			else r = v * sy;
		} else {
			r = i % 2 === 0 ? v * sx : v * sy;
		}

		out.push(fmt(r));
	}

	return out.join(" ");
};

/* ------------------------------------------------------------------ */
/*  Bounding boxy w układzie świata (do culling'u i gumki)             */
/* ------------------------------------------------------------------ */

const boxToWorld = (b, x, y, rotationDeg, sx, sy) => {
	const rad = ((rotationDeg || 0) * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	let x1 = Infinity;
	let y1 = Infinity;
	let x2 = -Infinity;
	let y2 = -Infinity;

	const corners = [
		[b.x1, b.y1],
		[b.x2, b.y1],
		[b.x2, b.y2],
		[b.x1, b.y2],
	];
	for (let i = 0; i < 4; i++) {
		const px = corners[i][0] * sx;
		const py = corners[i][1] * sy;
		const wx = x + px * cos - py * sin;
		const wy = y + px * sin + py * cos;
		if (wx < x1) x1 = wx;
		if (wx > x2) x2 = wx;
		if (wy < y1) y1 = wy;
		if (wy > y2) y2 = wy;
	}
	return { x1, y1, x2, y2 };
};

const boundsCache = new WeakMap();

export const getLineBounds = (line) => {
	const cached = boundsCache.get(line);
	if (cached) return cached;

	const t = line.thickness || 4;
	const strokeW = line.tool === "highlighter" ? t * 4 : t;
	const sx = line.scaleX || 1;
	const sy = line.scaleY || 1;
	const pad = Math.max(strokeW / 2, 7.5) + 3;

	let local;
	let nodeSx = sx;
	let nodeSy = sy;

	if (line.tool === "shape") {
		// geometria figur jest "wypalona" w ścieżce – węzeł ma skalę 1
		nodeSx = 1;
		nodeSy = 1;
		const isLine = line.shapeType === "line" || line.shapeType === "dashedLine";
		const w = (isLine ? line.width || 0 : 100) * sx;
		const h = (isLine ? line.height || 0 : 100) * sy;
		local = {
			x1: Math.min(0, w),
			y1: Math.min(0, h),
			x2: Math.max(0, w),
			y2: Math.max(0, h),
		};
	} else {
		const pts = line.points || [];
		let x1 = Infinity;
		let y1 = Infinity;
		let x2 = -Infinity;
		let y2 = -Infinity;
		for (let i = 0; i + 1 < pts.length; i += 2) {
			const px = pts[i];
			const py = pts[i + 1];
			if (px < x1) x1 = px;
			if (px > x2) x2 = px;
			if (py < y1) y1 = py;
			if (py > y2) y2 = py;
		}
		if (x1 === Infinity) {
			x1 = 0;
			y1 = 0;
			x2 = 0;
			y2 = 0;
		}
		local = { x1, y1, x2, y2 };
	}

	local = {
		x1: local.x1 - pad,
		y1: local.y1 - pad,
		x2: local.x2 + pad,
		y2: local.y2 + pad,
	};

	const result = boxToWorld(
		local,
		line.x || 0,
		line.y || 0,
		line.rotation,
		nodeSx,
		nodeSy,
	);
	boundsCache.set(line, result);
	return result;
};

export const getImageBounds = (img) => {
	const cached = boundsCache.get(img);
	if (cached) return cached;
	const local = {
		x1: -2,
		y1: -2,
		x2: (img.width || 0) + 2,
		y2: (img.height || 0) + 2,
	};
	const result = boxToWorld(
		local,
		img.x || 0,
		img.y || 0,
		img.rotation,
		img.scaleX || 1,
		img.scaleY || 1,
	);
	boundsCache.set(img, result);
	return result;
};

export const boundsIntersect = (b, v) =>
	!(b.x2 < v.x1 || b.x1 > v.x2 || b.y2 < v.y1 || b.y1 > v.y2);

/** Punkt świata -> układ lokalny węzła (odwrotność: pozycja + obrót + skala). */
export const worldToLocal = (item, wx, wy) => {
	const rad = ((item.rotation || 0) * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	const dx = wx - (item.x || 0);
	const dy = wy - (item.y || 0);
	return {
		x: (dx * cos + dy * sin) / (item.scaleX || 1),
		y: (-dx * sin + dy * cos) / (item.scaleY || 1),
	};
};

/* ------------------------------------------------------------------ */
/*  Gumka wektorowa: przycinanie łamanej kółkami gumki                  */
/* ------------------------------------------------------------------ */

export const polylineLength = (pts) => {
	let len = 0;
	for (let i = 2; i + 1 < pts.length; i += 2) {
		len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
	}
	return len;
};

// przedziały parametru t∈[0,1] odcinka, które leżą wewnątrz któregoś z kółek
const erasedIntervals = (x0, y0, x1, y1, circles) => {
	const dx = x1 - x0;
	const dy = y1 - y0;
	const A = dx * dx + dy * dy;
	const list = [];

	for (let k = 0; k < circles.length; k++) {
		const c = circles[k];
		const fx = x0 - c.x;
		const fy = y0 - c.y;
		const r2 = c.r * c.r;

		if (A < 1e-12) {
			if (fx * fx + fy * fy <= r2) list.push([0, 1]);
			continue;
		}

		const B = 2 * (fx * dx + fy * dy);
		const C = fx * fx + fy * fy - r2;
		const disc = B * B - 4 * A * C;
		if (disc < 0) continue;

		const sq = Math.sqrt(disc);
		const a = Math.max(0, (-B - sq) / (2 * A));
		const b = Math.min(1, (-B + sq) / (2 * A));
		if (a < b) list.push([a, b]);
	}

	if (list.length <= 1) return list;

	list.sort((p, q) => p[0] - q[0]);
	const merged = [list[0].slice()];
	for (let i = 1; i < list.length; i++) {
		const last = merged[merged.length - 1];
		if (list[i][0] <= last[1] + 1e-9) {
			if (list[i][1] > last[1]) last[1] = list[i][1];
		} else {
			merged.push(list[i].slice());
		}
	}
	return merged;
};

/**
 * Przycina łamaną (płaska tablica x,y,x,y...) kółkami {x,y,r} (w układzie lokalnym linii).
 * Zwraca null, gdy nic nie zostało starte; w przeciwnym razie { pieces } –
 * lista pozostałych kawałków (może być pusta = cała linia zmazana).
 */
export const clipPolyline = (pts, circles, minPieceLen = 0) => {
	const n = Math.floor(pts.length / 2);
	if (n === 0 || circles.length === 0) return null;

	if (n === 1) {
		for (let k = 0; k < circles.length; k++) {
			const c = circles[k];
			if (Math.hypot(pts[0] - c.x, pts[1] - c.y) <= c.r) return { pieces: [] };
		}
		return null;
	}

	let changed = false;
	const pieces = [];
	let cur = null;

	const add = (x, y) => {
		if (!cur) cur = [];
		const l = cur.length;
		if (l >= 2 && cur[l - 2] === x && cur[l - 1] === y) return;
		cur.push(x, y);
	};
	const close = () => {
		if (cur) {
			pieces.push(cur);
			cur = null;
		}
	};

	for (let i = 0; i < n - 1; i++) {
		const x0 = pts[2 * i];
		const y0 = pts[2 * i + 1];
		const x1 = pts[2 * i + 2];
		const y1 = pts[2 * i + 3];
		const iv = erasedIntervals(x0, y0, x1, y1, circles);

		if (iv.length === 0) {
			add(x0, y0);
			add(x1, y1);
			continue;
		}

		changed = true;
		const dx = x1 - x0;
		const dy = y1 - y0;
		let t = 0;

		for (let j = 0; j < iv.length; j++) {
			const a = iv[j][0];
			const b = iv[j][1];
			if (a > t + 1e-9) {
				add(x0 + dx * t, y0 + dy * t);
				add(x0 + dx * a, y0 + dy * a);
			}
			close();
			t = b;
		}

		if (t < 1 - 1e-9) {
			add(x0 + dx * t, y0 + dy * t);
			add(x1, y1);
		}
	}
	close();

	if (!changed) return null;

	return {
		pieces: pieces.filter(
			(p) => p.length >= 4 && polylineLength(p) >= minPieceLen,
		),
	};
};