import { useEffect, useRef, useState } from "react";
import {
	ref as dbRef,
	onChildAdded,
	onChildChanged,
	onChildRemoved,
} from "firebase/database";
import { database } from "../firebase";

const EMPTY = [];

const sameNumbers = (a, b) => {
	if (a === b) return true;
	if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
};

const byKey = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Subskrybuje kolekcję pokoju (lines / images / texts) zdarzeniami
 * child_added / child_changed / child_removed zamiast onValue na całym węźle.
 *
 * - zmiana jednego obiektu podmienia tylko ten obiekt (reszta zachowuje tożsamość,
 *   więc React.memo na elementach tablicy pomija ich render),
 * - seria zdarzeń (np. przesunięcie 500 obiektów) kończy się JEDNYM setState,
 * - `mapRef.current` jest aktualizowany natychmiast – handlery mogą z niego
 *   korzystać bez przeszukiwania tablic.
 */
export const useRoomCollection = (roomId, name, enabled = true) => {
	const [items, setItems] = useState(EMPTY);
	const mapRef = useRef(new Map());

	useEffect(() => {
		if (!enabled || !roomId) return undefined;

		const map = new Map();
		mapRef.current = map;
		setItems(EMPTY);

		let alive = true;
		let queued = false;
		let lastKey = "";
		let needSort = false;

		const flush = () => {
			queued = false;
			if (!alive) return;
			const list = Array.from(map.values());
			if (needSort) list.sort(byKey);
			setItems(list);
		};

		const schedule = () => {
			if (queued) return;
			queued = true;
			queueMicrotask(flush);
		};

		const col = dbRef(database, `rooms/${roomId}/${name}`);

		const offAdded = onChildAdded(col, (snap) => {
			const key = snap.key;
			if (key < lastKey) needSort = true;
			else lastKey = key;
			map.set(key, { id: key, ...snap.val() });
			schedule();
		});

		const offChanged = onChildChanged(col, (snap) => {
			const key = snap.key;
			const prev = map.get(key);
			const next = { id: key, ...snap.val() };
			// te same punkty = ta sama tablica → Konva nie przelicza splajnu przy samym przesunięciu
			if (
				prev &&
				Array.isArray(next.points) &&
				sameNumbers(prev.points, next.points)
			) {
				next.points = prev.points;
			}
			map.set(key, next);
			schedule();
		});

		const offRemoved = onChildRemoved(col, (snap) => {
			map.delete(snap.key);
			schedule();
		});

		return () => {
			alive = false;
			offAdded();
			offChanged();
			offRemoved();
		};
	}, [roomId, name, enabled]);

	return [items, mapRef];
};
