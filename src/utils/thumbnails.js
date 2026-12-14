import { useEffect, useSyncExternalStore } from "react";
import { ref as dbRef, update } from "firebase/database";
import {
	ref as storageRef,
	uploadBytes,
	getDownloadURL,
} from "firebase/storage";
import { database, storage } from "../firebase";

// Szerokość miniatury w galerii (karta ma ~300–400 px, x2 na ekrany HiDPI).
export const THUMB_MAX_WIDTH = 640;

// Pliki w Storage mają w nazwie unikalny token, więc mogą być cache'owane „na zawsze”.
export const LONG_CACHE = "public, max-age=31536000, immutable";

const CACHE_NAME = "mathboard-thumbs-v1";
const CONCURRENCY = 2;

const canvasToBlob = (canvas, type, quality) =>
	new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Koduje canvas jako małą miniaturę: WebP, a gdy przeglądarka nie umie (Safari) – JPEG.
 * toBlob koduje asynchronicznie, poza głównym wątkiem.
 */
export const encodeThumb = async (canvas) => {
	let blob = await canvasToBlob(canvas, "image/webp", 0.8);
	if (!blob || blob.type !== "image/webp") {
		blob = await canvasToBlob(canvas, "image/jpeg", 0.82);
	}
	return blob;
};

/**
 * Zmniejsza obraz (Blob) do miniatury. Dekodowanie i skalowanie robi przeglądarka
 * w tle (createImageBitmap z resizeWidth), więc ogromny PNG nigdy nie trafia
 * w całości na główny wątek ani na stronę.
 */
const blobToThumb = async (blob) => {
	let bmp;
	try {
		bmp = await createImageBitmap(blob, {
			resizeWidth: THUMB_MAX_WIDTH,
			resizeQuality: "medium",
		});
	} catch {
		bmp = await createImageBitmap(blob);
	}
	const scale = Math.min(1, THUMB_MAX_WIDTH / bmp.width);
	const w = Math.max(1, Math.round(bmp.width * scale));
	const h = Math.max(1, Math.round(bmp.height * scale));
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d");
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(bmp, 0, 0, w, h);
	bmp.close?.();
	return encodeThumb(canvas);
};

/**
 * Wysyła miniaturę do Storage obok zrzutu i zwraca jej URL.
 */
export const uploadThumb = async (roomId, name, blob) => {
	const ext = blob.type === "image/webp" ? "webp" : "jpg";
	const ref = storageRef(storage, `rooms/${roomId}/screenshots/${name}.${ext}`);
	await uploadBytes(ref, blob, {
		contentType: blob.type,
		cacheControl: LONG_CACHE,
	});
	return getDownloadURL(ref);
};

// ---------- Lokalne miniatury dla starych zrzutów (bez thumbUrl) ----------
// Miniatura powstaje raz: trafia do pamięci podręcznej przeglądarki (Cache API),
// a jeśli się da – także do Storage + bazy, żeby inne urządzenia miały ją od razu.

const local = new Map(); // pełny URL -> objectURL miniatury | "error"
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l) => {
	listeners.add(l);
	return () => listeners.delete(l);
};

const cacheKey = (url) =>
	`${location.origin}/__thumbs/${encodeURIComponent(url.split("?")[0])}`;

const openCache = () =>
	typeof caches !== "undefined"
		? caches.open(CACHE_NAME).catch(() => null)
		: null;

const queue = [];
const queued = new Set();
let active = 0;

const setLocal = (url, blob) => {
	local.set(url, URL.createObjectURL(blob));
	notify();
};

const processJob = async ({ url, roomId, shotId }) => {
	const cache = await openCache();
	const key = cacheKey(url);
	const hit = cache && (await cache.match(key).catch(() => null));
	if (hit) {
		setLocal(url, await hit.blob());
		return;
	}
	const res = await fetch(url);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const thumb = await blobToThumb(await res.blob());
	setLocal(url, thumb);
	cache
		?.put(key, new Response(thumb, { headers: { "Content-Type": thumb.type } }))
		.catch(() => {});
	if (roomId && shotId) {
		try {
			const thumbUrl = await uploadThumb(roomId, `thumb_${shotId}`, thumb);
			await update(dbRef(database, `rooms/${roomId}/screenshots/${shotId}`), {
				thumbUrl,
			});
		} catch (err) {
			// brak uprawnień do zapisu – zostaje lokalna miniatura
			console.warn("Nie udało się zapisać miniatury w Storage:", err);
		}
	}
};

const pump = () => {
	while (active < CONCURRENCY && queue.length) {
		const job = queue.shift();
		active++;
		processJob(job)
			.catch((err) => {
				console.warn("Nie udało się utworzyć miniatury zrzutu:", err);
				local.set(job.url, "error");
				notify();
			})
			.finally(() => {
				active--;
				pump();
			});
	}
};

/**
 * Kolejkuje utworzenie miniatur dla zrzutów, które jej nie mają
 * (w kolejności listy, czyli najpierw te widoczne na górze galerii).
 */
export const ensureThumbs = (roomId, shots, { urgent = false } = {}) => {
	if (typeof createImageBitmap !== "function") return;
	const jobs = [];
	shots.forEach((shot) => {
		if (shot.thumbUrl || !shot.url || local.has(shot.url)) return;
		if (queued.has(shot.url)) {
			if (!urgent) return;
			// już czeka (np. z prefetchu) – przesuń na początek kolejki
			const i = queue.findIndex((j) => j.url === shot.url);
			if (i < 0) return; // właśnie się robi
			jobs.push(...queue.splice(i, 1));
			return;
		}
		queued.add(shot.url);
		jobs.push({ url: shot.url, roomId, shotId: shot.id });
	});
	if (urgent) queue.unshift(...jobs);
	else queue.push(...jobs);
	pump();
};

/**
 * Adres obrazka do pokazania w galerii:
 * thumbUrl z bazy → lokalna miniatura → (dopóki się robi) null = pusta karta.
 * Pełny obraz pokazujemy tylko, gdy miniatury nie da się zrobić.
 */
export const useThumbSrc = (shot, roomId) => {
	const state = useSyncExternalStore(subscribe, () =>
		shot.thumbUrl ? null : local.get(shot.url),
	);
	const needsLocal = !shot.thumbUrl && !state;
	useEffect(() => {
		if (needsLocal) ensureThumbs(roomId, [shot], { urgent: true });
	}, [needsLocal, roomId, shot]);
	if (shot.thumbUrl) return shot.thumbUrl;
	if (state === "error") return shot.url;
	if (typeof createImageBitmap !== "function") return shot.url;
	return state || null;
};

// ---------- Wstępne ładowanie miniatur ----------

const preloaded = new Map(); // url -> HTMLImageElement (trzymamy referencję, żeby był w pamięci)

export const preloadImages = (urls) => {
	urls.forEach((url) => {
		if (!url || preloaded.has(url)) return;
		const img = new Image();
		img.decoding = "async";
		img.src = url;
		img.decode?.().catch(() => {});
		preloaded.set(url, img);
	});
};
