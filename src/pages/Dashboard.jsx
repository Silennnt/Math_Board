import { useState, useEffect, useRef, Fragment } from "react";
import { useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import {
	ref as dbRef,
	onValue,
	get,
	set,
	remove,
	update,
	push,
} from "firebase/database";
import { ref as storageRef, deleteObject, listAll } from "firebase/storage";
import { auth, database, storage } from "../firebase";
import { useAuth } from "../context/AuthContext";
import "./Dashboard.css";
import "./StudentPanel.css";
import "./TutorPanel.css";
import Swal from "sweetalert2";
import { ensureThumbs, preloadImages, useThumbSrc } from "../utils/thumbnails";

const TUTOR_EMAIL = "dawidchrzaszcz64@gmail.com";

// ile pierwszych miniatur ładować od razu (reszta – leniwie przy przewijaniu)
const EAGER_THUMBS = 8;

const toSortedShots = (data) =>
	data
		? Object.keys(data)
				.map((key) => ({ id: key, ...data[key] }))
				.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
		: [];

// Miniatura w galerii: mały plik zamiast pełnego zrzutu (patrz utils/thumbnails.js)
const ShotThumb = ({ shot, roomId }) => {
	const src = useThumbSrc(shot, roomId);
	if (!src) return null;
	return (
		<img
			src={src}
			alt="Zrzut tablicy z lekcji"
			loading="lazy"
			decoding="async"
		/>
	);
};

const idle = (fn) =>
	"requestIdleCallback" in window
		? window.requestIdleCallback(fn, { timeout: 3000 })
		: setTimeout(fn, 300);

const Dashboard = () => {
	const navigate = useNavigate();
	const { currentUser } = useAuth();

	const [screenshots, setScreenshots] = useState([]);
	const [students, setStudents] = useState([]);
	const [selectedStudent, setSelectedStudent] = useState(null);

	const [previewImage, setPreviewImage] = useState(null);
	const [zoomScale, setZoomScale] = useState(1);

	const [activeTab, setActiveTab] = useState("gallery");
	const [managementFilter, setManagementFilter] = useState("pending");

	const [groups, setGroups] = useState([]);
	const [selectedForGroup, setSelectedForGroup] = useState([]);
	const [groupName, setGroupName] = useState("");
	// grupa -> uid ucznia wybranego w polu "Dodaj ucznia"
	const [groupAddPick, setGroupAddPick] = useState({});
	const [showGroupCreator, setShowGroupCreator] = useState(false);
	const [activeStudentGallery, setActiveStudentGallery] = useState(null);
	const [studentMonth, setStudentMonth] = useState("all");
	const [studentSortNewest, setStudentSortNewest] = useState(true);
	const [tutorMonth, setTutorMonth] = useState("all");
	const [tutorSortNewest, setTutorSortNewest] = useState(true);
	const isTutor = currentUser?.email === TUTOR_EMAIL;
	const galleryRoomId = isTutor
		? selectedStudent?.uid
		: activeStudentGallery || currentUser?.uid;
	// uid pokoju -> ostatnio pobrana lista zrzutów (natychmiastowe przełączanie uczniów)
	const shotsCacheRef = useRef(new Map());

	useEffect(() => {
		if (currentUser && !isTutor) {
			const userRef = dbRef(database, `users/${currentUser.uid}`);
			update(userRef, { email: currentUser.email }).catch(console.error);
		}
	}, [currentUser, isTutor]);

	useEffect(() => {
		if (!currentUser) return;
		const groupsRef = dbRef(database, "groups");
		const unsubscribe = onValue(groupsRef, (snapshot) => {
			if (snapshot.exists()) {
				const data = snapshot.val();
				setGroups(Object.keys(data).map((key) => ({ id: key, ...data[key] })));
			} else {
				setGroups([]);
			}
		});
		return () => unsubscribe();
	}, [currentUser]);

	useEffect(() => {
		if (!currentUser) return;
		let targetUid = null;
		if (isTutor && selectedStudent) {
			targetUid = selectedStudent.uid;
		} else if (!isTutor) {
			targetUid = activeStudentGallery || currentUser.uid;
		}

		if (!targetUid) {
			setScreenshots([]);
			return;
		}

		// pokaż od razu to, co już mamy w pamięci (np. z wcześniejszego prefetchu)
		setScreenshots(shotsCacheRef.current.get(targetUid) || []);

		const screenshotsDbRef = dbRef(database, `rooms/${targetUid}/screenshots`);
		const unsubscribe = onValue(screenshotsDbRef, (snapshot) => {
			const loadedScreenshots = toSortedShots(snapshot.val());
			shotsCacheRef.current.set(targetUid, loadedScreenshots);
			setScreenshots(loadedScreenshots);
			// stare zrzuty bez miniatury – utwórz ją raz, w tle
			ensureThumbs(targetUid, loadedScreenshots, { urgent: true });
		});

		return () => unsubscribe();
	}, [currentUser, isTutor, selectedStudent, activeStudentGallery]);

	useEffect(() => {
		if (!currentUser || !isTutor) return;

		const usersRef = dbRef(database, "users");
		const unsubscribe = onValue(usersRef, (snapshot) => {
			if (snapshot.exists()) {
				const data = snapshot.val();
				const loadedStudents = Object.keys(data)
					.map((key) => ({
						uid: key,
						...data[key],
					}))
					.filter((user) => user.email !== TUTOR_EMAIL);

				setStudents(loadedStudents);
			} else {
				setStudents([]);
			}
		});

		return () => unsubscribe();
	}, [currentUser, isTutor]);

	// Po zalogowaniu w tle pobieramy listy zrzutów i pierwsze miniatury
	// (nauczyciel: wszyscy uczniowie i grupy, uczeń: jego grupy),
	// żeby po kliknięciu galeria była już gotowa.
	useEffect(() => {
		if (!currentUser) return;
		let roomIds;
		if (isTutor) {
			roomIds = [
				...students.filter((s) => s.isApproved).map((s) => s.uid),
				...groups.map((g) => g.id),
			];
		} else {
			roomIds = [
				currentUser.uid,
				...groups
					.filter((g) => g.participants && g.participants[currentUser.uid])
					.map((g) => g.id),
			];
		}
		let cancelled = false;
		const pending = roomIds.filter((id) => !shotsCacheRef.current.has(id));
		const next = () => {
			if (cancelled || pending.length === 0) return;
			const roomId = pending.shift();
			get(dbRef(database, `rooms/${roomId}/screenshots`))
				.then((snap) => {
					if (cancelled) return;
					const shots = toSortedShots(snap.val());
					if (!shotsCacheRef.current.has(roomId)) {
						shotsCacheRef.current.set(roomId, shots);
					}
					const first = shots.slice(0, EAGER_THUMBS);
					// gotowe miniatury – tylko je pobieramy na zapas (małe pliki)
					preloadImages(first.map((s) => s.thumbUrl).filter(Boolean));
					// stare zrzuty bez miniatury – zrób ją w tle (raz na zawsze)
					ensureThumbs(roomId, first);
				})
				.catch(() => {})
				.finally(() => idle(next));
		};
		idle(next);
		return () => {
			cancelled = true;
		};
	}, [currentUser, isTutor, students, groups]);

	const handleLogout = async () => {
		try {
			await signOut(auth);
			navigate("/login");
		} catch (error) {
			console.error("Błąd podczas wylogowywania:", error);
		}
	};

	const toggleApproval = (uid, currentStatus) => {
		const userRef = dbRef(database, `users/${uid}`);
		update(userRef, { isApproved: !currentStatus }).catch((err) =>
			console.error("Błąd aktualizacji statusu:", err),
		);
	};

	const deleteStudent = (uid) => {
		Swal.fire({
			title: "Odrzucenie ucznia",
			text: "Czy na pewno chcesz usunąć to konto? Zostanie również trwale usunięta cała historia jego tablicy oraz wszystkie pliki i zrzuty ekranu.",
			icon: "warning",
			showCancelButton: true,
			confirmButtonColor: "#ef4444",
			confirmButtonText: "Usuń całkowicie",
			cancelButtonText: "Anuluj",
		}).then(async (result) => {
			if (result.isConfirmed) {
				try {
					await remove(dbRef(database, `users/${uid}`));
					await remove(dbRef(database, `rooms/${uid}`));

					const screenshotsRef = storageRef(
						storage,
						`rooms/${uid}/screenshots`,
					);
					try {
						const { items } = await listAll(screenshotsRef);
						const deletePromises = items.map((itemRef) =>
							deleteObject(itemRef),
						);
						await Promise.all(deletePromises);
					} catch (storageErr) {
						console.warn(
							"Brak zrzutów do usunięcia lub błąd Storage:",
							storageErr,
						);
					}

					const uploadsRef = storageRef(storage, `rooms/${uid}/uploads`);
					try {
						const { items } = await listAll(uploadsRef);
						const deletePromises = items.map((itemRef) =>
							deleteObject(itemRef),
						);
						await Promise.all(deletePromises);
					} catch (storageErr) {
						console.warn("Brak wklejonych obrazków do usunięcia:", storageErr);
					}

					Swal.fire({
						toast: true,
						position: "top-end",
						icon: "success",
						title: "Konto i wszystkie dane zostały trwale usunięte.",
						showConfirmButton: false,
						timer: 4000,
					});
				} catch (error) {
					console.error("Błąd podczas kaskadowego usuwania ucznia:", error);
					Swal.fire({
						toast: true,
						position: "top-end",
						icon: "error",
						title: "Błąd podczas usuwania. Sprawdź konsolę.",
						showConfirmButton: false,
						timer: 4000,
					});
				}
			}
		});
	};

	const handleDeleteLesson = async (shotId, shotUrl, thumbUrl) => {
		Swal.fire({
			title: "Usuwanie zrzutu",
			text: "Czy trwale usunąć zrzut ekranu z historii?",
			icon: "warning",
			showCancelButton: true,
			confirmButtonColor: "#ef4444",
			confirmButtonText: "Usuń",
			cancelButtonText: "Anuluj",
		}).then(async (result) => {
			if (result.isConfirmed) {
				const targetUid = selectedStudent
					? selectedStudent.uid
					: currentUser.uid;
				try {
					const shotDbRef = dbRef(
						database,
						`rooms/${targetUid}/screenshots/${shotId}`,
					);
					await remove(shotDbRef);
					const shotStorageRef = storageRef(storage, shotUrl);
					await deleteObject(shotStorageRef);
					if (thumbUrl) {
						await deleteObject(storageRef(storage, thumbUrl)).catch(() => {});
					}
					Swal.fire({
						toast: true,
						position: "top-end",
						icon: "success",
						title: "Usunięto zrzut",
						showConfirmButton: false,
						timer: 4000,
					});
				} catch (error) {
					console.error("Błąd podczas usuwania lekcji:", error);
				}
			}
		});
	};

	const formatDate = (isoString) => {
		const date = new Date(isoString);
		return date.toLocaleDateString("pl-PL", {
			day: "2-digit",
			month: "2-digit",
			year: "numeric",
			hour: "2-digit",
			minute: "2-digit",
		});
	};

	const handleForceDownload = async (url, dateStr, e) => {
		e.preventDefault();
		try {
			const response = await fetch(url);
			const blob = await response.blob();
			const objectUrl = window.URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = objectUrl;
			link.download = `Tablica_${dateStr.replace(/[., :\/\\]/g, "_")}.png`;
			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);
			window.URL.revokeObjectURL(objectUrl);
		} catch (error) {
			window.open(url, "_blank");
		}
	};

	const openPreview = (url) => {
		setPreviewImage(url);
		setZoomScale(1);
		document.body.style.overflow = "hidden";
	};
	const closePreview = () => {
		setPreviewImage(null);
		setZoomScale(1);
		document.body.style.overflow = "auto";
	};
	const handleZoomIn = () => setZoomScale((prev) => Math.min(prev + 0.5, 4));
	const handleZoomOut = () => setZoomScale((prev) => Math.max(prev - 0.5, 0.5));

	const previewModal = (
		<>
			{previewImage && (
				<div className="preview-modal-overlay" onClick={closePreview}>
					<div
						className="preview-modal-content"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="preview-toolbar">
							<span className="zoom-level">
								Skala: {Math.round(zoomScale * 100)}%
							</span>
							<button
								onClick={handleZoomOut}
								className="btn-zoom"
								title="Oddal"
							>
								➖
							</button>
							<button
								onClick={handleZoomIn}
								className="btn-zoom"
								title="Przybliż"
							>
								➕
							</button>
							<button onClick={closePreview} className="btn-close-modal">
								Zamknij
							</button>
						</div>
						<div className="preview-image-container">
							<img
								src={previewImage}
								alt="Podgląd"
								style={{ width: `${zoomScale * 100}%`, height: "auto" }}
								className="preview-img"
							/>
						</div>
					</div>
				</div>
			)}
		</>
	);

	// ---------- Panel ucznia: motyw "granatowa tablica" ----------
	const MONTH_CHALKS = [
		"var(--chalk-y)",
		"var(--chalk-b)",
		"var(--chalk-p)",
		"var(--chalk-g)",
		"var(--chalk-w)",
	];
	const monthKey = (iso) => {
		const d = new Date(iso);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
	};
	const formatMonth = (iso) => {
		const label = new Date(iso).toLocaleDateString("pl-PL", {
			month: "long",
			year: "numeric",
		});
		return label.charAt(0).toUpperCase() + label.slice(1);
	};
	const formatDay = (iso) =>
		new Date(iso).toLocaleDateString("pl-PL", {
			day: "2-digit",
			month: "2-digit",
			year: "numeric",
		});
	const formatWeekdayTime = (iso) => {
		const d = new Date(iso);
		const weekday = d.toLocaleDateString("pl-PL", { weekday: "short" });
		const time = d.toLocaleTimeString("pl-PL", {
			hour: "2-digit",
			minute: "2-digit",
		});
		return `${weekday} ${time}`;
	};

	const renderStudent = () => {
		const myGroups = groups.filter(
			(g) => g.participants && g.participants[currentUser.uid],
		);
		const isPrivateGallery =
			!activeStudentGallery || activeStudentGallery === currentUser.uid;

		const months = [];
		screenshots.forEach((shot) => {
			const key = monthKey(shot.createdAt);
			const found = months.find((m) => m.key === key);
			if (found) found.count += 1;
			else
				months.push({ key, label: formatMonth(shot.createdAt), count: 1 });
		});
		const chalkFor = (key) =>
			MONTH_CHALKS[
				Math.max(0, months.findIndex((m) => m.key === key)) %
					MONTH_CHALKS.length
			];
		const visibleShots = screenshots
			.filter(
				(shot) =>
					studentMonth === "all" || monthKey(shot.createdAt) === studentMonth,
			)
			.slice()
			.sort((a, b) =>
				studentSortNewest
					? new Date(b.createdAt) - new Date(a.createdAt)
					: new Date(a.createdAt) - new Date(b.createdAt),
			);
		const lastShot = isPrivateGallery ? screenshots[0] : null;
		const rawName =
			currentUser?.displayName?.trim().split(/\s+/)[0] ||
			(currentUser?.email || "").split("@")[0].split(/[._\-+0-9]/)[0] ||
			(currentUser?.email || "").split("@")[0] ||
			"uczniu";
		const studentName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

		return (
			<div className="cc-root">
				<header className="cc-topbar">
					<div className="cc-brand">
						<span className="cc-brand-mark" aria-hidden="true">
							∑
						</span>
						<span className="cc-brand-name">dcmath</span>
					</div>
					<div className="cc-account">
						<span className="cc-account-text">
							<span className="cc-account-email">{currentUser?.email}</span>
							<span className="cc-role">Konto Ucznia</span>
						</span>
						<span className="cc-topbar-sep" aria-hidden="true"></span>
						<button
							type="button"
							className="cc-icon-btn"
							onClick={handleLogout}
							title="Wyloguj się"
							aria-label="Wyloguj się"
						>
							<svg className="i" viewBox="0 0 24 24">
								<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
							</svg>
						</button>
					</div>
				</header>

				<main className="cc-main">
					<div className="cc-board">
						<section className="cc-hero">
							<div className="cc-hero-main">
								<div className="cc-hero-status">
									<span className="cc-dot-live"></span>
									<span className="cc-label">Tablica prywatna</span>
								</div>
								<h1 className="cc-chalk-hello">Cześć, {studentName}!</h1>
								<p className="cc-chalk-sub">Moja tablica</p>
								<dl className="cc-hero-facts">
									<div>
										<dt>Zapisane zajęcia</dt>
										<dd className="cc-num">
											{isPrivateGallery ? screenshots.length : "—"}
										</dd>
									</div>
									<div>
										<dt>Ostatnia lekcja</dt>
										<dd className="cc-num">
											{lastShot
												? `${formatDay(lastShot.createdAt)}, ${new Date(
														lastShot.createdAt,
													).toLocaleTimeString("pl-PL", {
														hour: "2-digit",
														minute: "2-digit",
													})}`
												: "—"}
										</dd>
									</div>
								</dl>
							</div>
							<button
								type="button"
								className="cc-btn cc-btn-accent cc-btn-xl"
								onClick={() => navigate(`/room/${currentUser.uid}`)}
							>
								Moja Tablica
								<svg className="i" viewBox="0 0 24 24">
									<path d="M5 12h14M13 6l6 6-6 6" />
								</svg>
							</button>
						</section>
						<div className="cc-tray" aria-hidden="true">
							<i style={{ left: "14%", width: 46, background: "var(--chalk-w)" }}></i>
							<i style={{ left: "20%", width: 30, background: "var(--chalk-y)" }}></i>
							<i style={{ left: "72%", width: 34, background: "var(--chalk-b)" }}></i>
							<i style={{ left: "78%", width: 24, background: "var(--chalk-p)" }}></i>
						</div>
					</div>

					{myGroups.length > 0 && (
						<ul className="cc-hero-groups">
							{myGroups.map((group) => (
								<li key={group.id} className="cc-hero-group">
									<span className="cc-avatar cc-avatar-square">
										<svg className="i" viewBox="0 0 24 24">
											<circle cx="9" cy="8" r="3.5" />
											<path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a7 7 0 0 1 4 6.5" />
										</svg>
									</span>
									<span className="cc-row-text">
										<span className="cc-row-title">Grupa: {group.name}</span>
										<span className="cc-row-sub cc-num">
											{Object.keys(group.participants || {}).length} uczestników
										</span>
									</span>
									<button
										type="button"
										className="cc-btn cc-btn-ghost cc-btn-sm"
										onClick={() => navigate(`/room/${group.id}`)}
									>
										Dołącz
										<svg className="i" viewBox="0 0 24 24">
											<path d="M5 12h14M13 6l6 6-6 6" />
										</svg>
									</button>
								</li>
							))}
						</ul>
					)}

					<section className="cc-archive">
						<header className="cc-section-head">
							<div>
								<span className="cc-label">Archiwum</span>
								<h2 className="cc-h2">Historia zajęć</h2>
							</div>
							<div className="cc-subtabs" role="tablist" aria-label="Wybór archiwum">
								<button
									type="button"
									role="tab"
									aria-selected={isPrivateGallery}
									className={`cc-subtab ${isPrivateGallery ? "is-active" : ""}`}
									onClick={() => {
										setActiveStudentGallery(currentUser.uid);
										setStudentMonth("all");
									}}
								>
									Moje Prywatne
								</button>
								{myGroups.map((group) => (
									<button
										key={group.id}
										type="button"
										role="tab"
										aria-selected={activeStudentGallery === group.id}
										className={`cc-subtab ${activeStudentGallery === group.id ? "is-active" : ""}`}
										onClick={() => {
											setActiveStudentGallery(group.id);
											setStudentMonth("all");
										}}
									>
										{group.name}
									</button>
								))}
							</div>
						</header>

						{screenshots.length === 0 ? (
							<div className="cc-empty">
								<span className="cc-empty-icon" aria-hidden="true"></span>
								<div>
									<p className="cc-empty-title">Brak zapisanych zajęć.</p>
									<p className="cc-empty-text">
										Zrzuty zapisane na tablicy pojawią się tutaj.
									</p>
								</div>
							</div>
						) : (
							<>
								<div className="cc-filters">
									<div className="cc-chips" role="tablist" aria-label="Filtr miesięcy">
										<button
											type="button"
											role="tab"
											aria-selected={studentMonth === "all"}
											className={`cc-chip ${studentMonth === "all" ? "is-active" : ""}`}
											onClick={() => setStudentMonth("all")}
										>
											Wszystkie{" "}
											<span className="cc-chip-count cc-num">
												{screenshots.length}
											</span>
										</button>
										{months.map((m) => (
											<button
												key={m.key}
												type="button"
												role="tab"
												aria-selected={studentMonth === m.key}
												className={`cc-chip ${studentMonth === m.key ? "is-active" : ""}`}
												onClick={() => setStudentMonth(m.key)}
											>
												{m.label}{" "}
												<span className="cc-chip-count cc-num">{m.count}</span>
											</button>
										))}
									</div>
									<button
										type="button"
										className="cc-btn cc-btn-ghost cc-btn-sm"
										onClick={() => setStudentSortNewest((v) => !v)}
									>
										<svg className="i" viewBox="0 0 24 24">
											<path d="M7 4v16M3 16l4 4 4-4M14 6h7M14 12h5M14 18h3" />
										</svg>
										{studentSortNewest ? "Najnowsze" : "Najstarsze"}
									</button>
								</div>

								<div className="cc-gallery">
									{visibleShots.map((shot, idx) => {
										const key = monthKey(shot.createdAt);
										const prev = visibleShots[idx - 1];
										const showMonth = !prev || monthKey(prev.createdAt) !== key;
										const chalk = { "--month": chalkFor(key) };
										const formattedDate = formatDate(shot.createdAt);
										return (
											<Fragment key={shot.id}>
												{showMonth && (
													<div className="cc-gallery-month" style={chalk}>
														<span className="cc-label">
															{formatMonth(shot.createdAt)}
														</span>
													</div>
												)}
												<div className="cc-gallery-cell" style={chalk}>
													<article className="cc-shot">
														<button
															type="button"
															className="cc-shot-thumb"
															onClick={() => openPreview(shot.url)}
															aria-label={`Otwórz podgląd zrzutu z ${formattedDate}`}
														>
															<ShotThumb shot={shot} roomId={galleryRoomId} />
														</button>
														<div className="cc-shot-meta">
															<div className="cc-shot-date">
																<span className="cc-shot-day cc-num">
																	{formatDay(shot.createdAt)}
																</span>
																<span className="cc-shot-time cc-num">
																	{formatWeekdayTime(shot.createdAt)}
																</span>
															</div>
															<div className="cc-shot-actions">
																<a
																	href={shot.url}
																	className="cc-icon-btn"
																	title="Pobierz"
																	aria-label="Pobierz"
																	onClick={(e) =>
																		handleForceDownload(shot.url, formattedDate, e)
																	}
																>
																	<svg className="i" viewBox="0 0 24 24">
																		<path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
																	</svg>
																</a>
															</div>
														</div>
													</article>
												</div>
											</Fragment>
										);
									})}
								</div>
							</>
						)}
					</section>
				</main>
			</div>
		);
	};


	// ---------- Panel nauczyciela: ten sam motyw "granatowa tablica" ----------
	const ICONS = {
		user: (
			<svg className="i" viewBox="0 0 24 24">
				<circle cx="12" cy="8" r="4" />
				<path d="M4 21a8 8 0 0 1 16 0" />
			</svg>
		),
		group: (
			<svg className="i" viewBox="0 0 24 24">
				<circle cx="9" cy="8" r="3.5" />
				<path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a7 7 0 0 1 4 6.5" />
			</svg>
		),
		arrow: (
			<svg className="i" viewBox="0 0 24 24">
				<path d="M5 12h14M13 6l6 6-6 6" />
			</svg>
		),
		logout: (
			<svg className="i" viewBox="0 0 24 24">
				<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
			</svg>
		),
		download: (
			<svg className="i" viewBox="0 0 24 24">
				<path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
			</svg>
		),
		trash: (
			<svg className="i" viewBox="0 0 24 24">
				<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />
			</svg>
		),
		sort: (
			<svg className="i" viewBox="0 0 24 24">
				<path d="M7 4v16M3 16l4 4 4-4M14 6h7M14 12h5M14 18h3" />
			</svg>
		),
		images: (
			<svg className="i" viewBox="0 0 24 24">
				<rect x="3" y="5" width="18" height="14" rx="2" />
				<path d="M3 16l5-5 4 4 3-3 6 6" />
			</svg>
		),
		plus: (
			<svg className="i" viewBox="0 0 24 24">
				<path d="M12 5v14M5 12h14" />
			</svg>
		),
	};

	const selectTutorTarget = (target) => {
		setSelectedStudent(target);
		setTutorMonth("all");
	};

	const createGroup = async () => {
		if (!groupName.trim() || selectedForGroup.length === 0) {
			Swal.fire({
				toast: true,
				position: "top-end",
				icon: "warning",
				title: "Podaj nazwę i wybierz uczniów.",
				showConfirmButton: false,
				timer: 4000,
			});
			return;
		}
		const newGroupId = push(dbRef(database, "dummy")).key;
		const participants = {};
		selectedForGroup.forEach((uid) => (participants[uid] = true));

		await set(dbRef(database, `groups/${newGroupId}`), {
			name: groupName,
			participants,
		});

		setGroupName("");
		setSelectedForGroup([]);
		setShowGroupCreator(false);
		Swal.fire({
			toast: true,
			position: "top-end",
			icon: "success",
			title: "Grupa utworzona!",
			showConfirmButton: false,
			timer: 4000,
		});
	};

	const toast = (icon, title) =>
		Swal.fire({
			toast: true,
			position: "top-end",
			icon,
			title,
			showConfirmButton: false,
			timer: 3000,
		});

	// Członkostwo = groups/{id}/participants/{uid}: true
	// (to samo pole czyta panel ucznia, żeby pokazać mu jego grupy).
	const addStudentToGroup = async (groupId) => {
		const uid = groupAddPick[groupId];
		if (!uid) return;
		try {
			await set(dbRef(database, `groups/${groupId}/participants/${uid}`), true);
			setGroupAddPick((prev) => ({ ...prev, [groupId]: "" }));
			toast("success", "Dodano ucznia do grupy");
		} catch (err) {
			console.error("Błąd dodawania do grupy:", err);
			toast("error", "Nie udało się dodać ucznia.");
		}
	};

	const removeStudentFromGroup = (group, uid, label) => {
		Swal.fire({
			title: "Usunąć z grupy?",
			text: `${label} przestanie widzieć grupę „${group.name}”. Konto ucznia i zrzuty grupy zostają.`,
			icon: "question",
			showCancelButton: true,
			confirmButtonColor: "#ef4444",
			confirmButtonText: "Usuń z grupy",
			cancelButtonText: "Anuluj",
		}).then(async (result) => {
			if (!result.isConfirmed) return;
			try {
				await remove(dbRef(database, `groups/${group.id}/participants/${uid}`));
				toast("success", "Usunięto ucznia z grupy");
			} catch (err) {
				console.error("Błąd usuwania z grupy:", err);
				toast("error", "Nie udało się usunąć ucznia z grupy.");
			}
		});
	};

	const deleteGroup = (group) => {
		Swal.fire({
			title: "Usunąć grupę?",
			text: `Grupa „${group.name}” zniknie z list uczniów. Zapisane zrzuty tablicy grupy nie zostaną skasowane.`,
			icon: "warning",
			showCancelButton: true,
			confirmButtonColor: "#ef4444",
			confirmButtonText: "Usuń grupę",
			cancelButtonText: "Anuluj",
		}).then(async (result) => {
			if (!result.isConfirmed) return;
			try {
				await remove(dbRef(database, `groups/${group.id}`));
				if (selectedStudent?.uid === group.id) setSelectedStudent(null);
				toast("success", "Grupa usunięta");
			} catch (err) {
				console.error("Błąd usuwania grupy:", err);
				toast("error", "Nie udało się usunąć grupy.");
			}
		});
	};

	const renderTutorGallery = () => {
		if (!selectedStudent) {
			return (
				<div className="cc-empty">
					<span className="cc-empty-icon" aria-hidden="true"></span>
					<div>
						<p className="cc-empty-title">Galerie uczniów i grup</p>
						<p className="cc-empty-text">
							Wybierz ucznia lub grupę z listy po lewej stronie, aby wyświetlić
							zrzuty ekranu i dołączyć do pokoju.
						</p>
					</div>
				</div>
			);
		}

		const months = [];
		screenshots.forEach((shot) => {
			const key = monthKey(shot.createdAt);
			const found = months.find((m) => m.key === key);
			if (found) found.count += 1;
			else months.push({ key, label: formatMonth(shot.createdAt), count: 1 });
		});
		const chalkFor = (key) =>
			MONTH_CHALKS[
				Math.max(0, months.findIndex((m) => m.key === key)) %
					MONTH_CHALKS.length
			];
		const visibleShots = screenshots
			.filter(
				(shot) => tutorMonth === "all" || monthKey(shot.createdAt) === tutorMonth,
			)
			.slice()
			.sort((a, b) =>
				tutorSortNewest
					? new Date(b.createdAt) - new Date(a.createdAt)
					: new Date(a.createdAt) - new Date(b.createdAt),
			);

		return (
			<>
				<div className="tp-target">
					<span
						className={`cc-avatar ${selectedStudent.isGroup ? "cc-avatar-square" : ""}`}
					>
						{selectedStudent.isGroup ? ICONS.group : ICONS.user}
					</span>
					<div className="cc-row-text">
						<span className="cc-label">
							{selectedStudent.isGroup ? "Grupa" : "Uczeń"}
						</span>
						<h2 className="cc-h2 tp-target-name">
							{selectedStudent.name || selectedStudent.email}
						</h2>
						<span className="cc-row-sub">
							Przeglądaj historię lekcji lub dołącz do aktywnej tablicy{" "}
							{selectedStudent.isGroup ? "grupy" : "ucznia"}.
						</span>
					</div>
					<button
						type="button"
						className="cc-btn cc-btn-accent"
						onClick={() => navigate(`/room/${selectedStudent.uid}`)}
					>
						Rozpocznij lekcję
						{ICONS.arrow}
					</button>
				</div>

				{screenshots.length === 0 ? (
					<div className="cc-empty">
						<span className="cc-empty-icon" aria-hidden="true"></span>
						<div>
							<p className="cc-empty-title">Brak zapisanych zajęć.</p>
							<p className="cc-empty-text">
								Zrzuty zapisane na tablicy pojawią się tutaj.
							</p>
						</div>
					</div>
				) : (
					<>
						<div className="cc-filters">
							<div className="cc-chips" role="tablist" aria-label="Filtr miesięcy">
								<button
									type="button"
									role="tab"
									aria-selected={tutorMonth === "all"}
									className={`cc-chip ${tutorMonth === "all" ? "is-active" : ""}`}
									onClick={() => setTutorMonth("all")}
								>
									Wszystkie{" "}
									<span className="cc-chip-count cc-num">
										{screenshots.length}
									</span>
								</button>
								{months.map((m) => (
									<button
										key={m.key}
										type="button"
										role="tab"
										aria-selected={tutorMonth === m.key}
										className={`cc-chip ${tutorMonth === m.key ? "is-active" : ""}`}
										onClick={() => setTutorMonth(m.key)}
									>
										{m.label}{" "}
										<span className="cc-chip-count cc-num">{m.count}</span>
									</button>
								))}
							</div>
							<button
								type="button"
								className="cc-btn cc-btn-ghost cc-btn-sm"
								onClick={() => setTutorSortNewest((v) => !v)}
							>
								{ICONS.sort}
								{tutorSortNewest ? "Najnowsze" : "Najstarsze"}
							</button>
						</div>

						<div className="cc-gallery tp-gallery">
							{visibleShots.map((shot, idx) => {
								const key = monthKey(shot.createdAt);
								const prev = visibleShots[idx - 1];
								const showMonth = !prev || monthKey(prev.createdAt) !== key;
								const chalk = { "--month": chalkFor(key) };
								const formattedDate = formatDate(shot.createdAt);
								return (
									<Fragment key={shot.id}>
										{showMonth && (
											<div className="cc-gallery-month" style={chalk}>
												<span className="cc-label">
													{formatMonth(shot.createdAt)}
												</span>
											</div>
										)}
										<div className="cc-gallery-cell" style={chalk}>
											<article className="cc-shot">
												<button
													type="button"
													className="cc-shot-thumb"
													onClick={() => openPreview(shot.url)}
													aria-label={`Otwórz podgląd zrzutu z ${formattedDate}`}
												>
													<ShotThumb shot={shot} roomId={galleryRoomId} />
												</button>
												<div className="cc-shot-meta">
													<div className="cc-shot-date">
														<span className="cc-shot-day cc-num">
															{formatDay(shot.createdAt)}
														</span>
														<span className="cc-shot-time cc-num">
															{formatWeekdayTime(shot.createdAt)}
														</span>
													</div>
													<div className="cc-shot-actions">
														<a
															href={shot.url}
															className="cc-icon-btn"
															title="Pobierz"
															aria-label="Pobierz"
															onClick={(e) =>
																handleForceDownload(shot.url, formattedDate, e)
															}
														>
															{ICONS.download}
														</a>
														<button
															type="button"
															className="cc-icon-btn cc-icon-btn-danger"
															title="Usuń"
															aria-label="Usuń"
															onClick={() =>
																handleDeleteLesson(shot.id, shot.url, shot.thumbUrl)
															}
														>
															{ICONS.trash}
														</button>
													</div>
												</div>
											</article>
										</div>
									</Fragment>
								);
							})}
						</div>
					</>
				)}
			</>
		);
	};

	const renderTutorManagement = () => {
		const pendingCount = students.filter((s) => !s.isApproved).length;
		const approvedCount = students.filter((s) => s.isApproved).length;
		const filteredStudents = students.filter((s) =>
			managementFilter === "pending" ? !s.isApproved : s.isApproved,
		);

		return (
			<div className="tp-card">
				<div className="tp-card-head">
					<div>
						<span className="cc-label">Konta</span>
						<h2 className="cc-h2">Zarządzanie kontami uczniów</h2>
						<p className="cc-row-sub">
							Zatwierdzaj nowych uczniów, aby dać im dostęp do tablicy.
						</p>
					</div>
					<div className="cc-chips" role="tablist" aria-label="Filtr kont">
						<button
							type="button"
							role="tab"
							aria-selected={managementFilter === "pending"}
							className={`cc-chip ${managementFilter === "pending" ? "is-active" : ""}`}
							onClick={() => setManagementFilter("pending")}
						>
							Oczekujący{" "}
							<span className="cc-chip-count cc-num">{pendingCount}</span>
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={managementFilter === "approved"}
							className={`cc-chip ${managementFilter === "approved" ? "is-active" : ""}`}
							onClick={() => setManagementFilter("approved")}
						>
							Zatwierdzeni{" "}
							<span className="cc-chip-count cc-num">{approvedCount}</span>
						</button>
					</div>
				</div>

				{filteredStudents.length === 0 ? (
					<div className="cc-empty tp-empty-sm">
						<span className="cc-empty-icon" aria-hidden="true"></span>
						<p className="cc-empty-title">
							{managementFilter === "pending"
								? "Brak oczekujących uczniów."
								: "Brak zatwierdzonych uczniów."}
						</p>
					</div>
				) : (
					<ul className="tp-users">
						{filteredStudents.map((student) => (
							<li key={student.uid} className="tp-user">
								<span className="cc-avatar">{ICONS.user}</span>
								<span className="cc-row-text">
									<span className="cc-row-title">
										{student.name || "Brak imienia"}
									</span>
									<span className="cc-row-sub">{student.email}</span>
								</span>
								<span
									className={`tp-badge ${student.isApproved ? "is-approved" : "is-pending"}`}
								>
									{student.isApproved ? "Zatwierdzony" : "Oczekujący"}
								</span>
								<span className="tp-user-actions">
									<button
										type="button"
										onClick={() =>
											toggleApproval(student.uid, student.isApproved)
										}
										className={`cc-btn cc-btn-sm ${student.isApproved ? "cc-btn-ghost" : "cc-btn-accent"}`}
									>
										{student.isApproved ? "Zablokuj" : "Zatwierdź"}
									</button>
									<button
										type="button"
										onClick={() => deleteStudent(student.uid)}
										className="cc-btn cc-btn-sm tp-btn-danger"
									>
										Odrzuć
									</button>
								</span>
							</li>
						))}
					</ul>
				)}
			</div>
		);
	};

	const renderTutorGroups = () => {
		const approved = students.filter((s) => s.isApproved);
		const studentLabel = (s) => s.name || s.email || "Uczeń";
		const plural = (n, one, few, many) => {
			const d = n % 10;
			const dd = n % 100;
			if (n === 1) return one;
			if (d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14)) return few;
			return many;
		};
		const byUid = new Map(students.map((s) => [s.uid, s]));
		const sortedGroups = [...groups].sort((a, b) =>
			(a.name || "").localeCompare(b.name || "", "pl"),
		);
		const inAnyGroup = new Set(
			groups.flatMap((g) => Object.keys(g.participants || {})),
		);
		const withoutGroup = approved.filter((s) => !inAnyGroup.has(s.uid));

		const creator = (
			<div className="tp-card tp-creator">
				<div className="tp-card-head">
					<div>
						<span className="cc-label">Nowa grupa</span>
						<h2 className="cc-h2">Kreator grup</h2>
						<p className="cc-row-sub">
							Utwórz wspólną tablicę. Uczniowie w tej grupie zobaczą przycisk
							dołączenia, a ich zrzuty wpadną do jednego, wspólnego folderu.
						</p>
					</div>
					{groups.length > 0 && (
						<button
							type="button"
							className="cc-btn cc-btn-sm cc-btn-ghost"
							onClick={() => setShowGroupCreator(false)}
						>
							Anuluj
						</button>
					)}
				</div>

				<label className="tp-field">
					<span className="tp-field-label">Nazwa grupy</span>
					<input
						type="text"
						className="tp-input"
						placeholder="np. Klasa 8a - Wtorek 16:00"
						autoFocus={groups.length > 0}
						value={groupName}
						onChange={(e) => setGroupName(e.target.value)}
					/>
				</label>

				<div className="tp-field">
					<span className="tp-field-label">
						Uczniowie{" "}
						<span className="cc-num tp-muted">
							({selectedForGroup.length} wybranych)
						</span>
					</span>
					<div className="tp-checklist">
						{approved.length === 0 && (
							<p className="cc-row-sub tp-checklist-empty">
								Brak zatwierdzonych uczniów.
							</p>
						)}
						{approved.map((student) => {
							const checked = selectedForGroup.includes(student.uid);
							return (
								<label
									key={student.uid}
									className={`tp-check ${checked ? "is-checked" : ""}`}
								>
									<input
										type="checkbox"
										checked={checked}
										onChange={(e) => {
											if (e.target.checked)
												setSelectedForGroup((prev) => [...prev, student.uid]);
											else
												setSelectedForGroup((prev) =>
													prev.filter((id) => id !== student.uid),
												);
										}}
									/>
									<span className="tp-check-name">{studentLabel(student)}</span>
								</label>
							);
						})}
					</div>
				</div>

				<button
					type="button"
					onClick={createGroup}
					className="cc-btn cc-btn-accent tp-btn-wide"
				>
					{ICONS.plus}
					Utwórz i przypisz grupę
				</button>
			</div>
		);

		return (
			<div className="tp-groups">
				<div className="tp-card">
					<div className="tp-card-head">
						<div>
							<span className="cc-label">Grupy</span>
							<h2 className="cc-h2">Zarządzaj grupami</h2>
							<p className="cc-row-sub">
								Każda grupa ma wspólną tablicę. Tutaj widzisz, kto do niej
								należy, i możesz dodawać lub usuwać uczniów.
							</p>
						</div>
						<div className="tp-groups-stats">
							<span className="tp-stat">
								<span className="cc-num">{groups.length}</span>{" "}
								{plural(groups.length, "grupa", "grupy", "grup")}
							</span>
							<span className="tp-stat">
								<span className="cc-num">{withoutGroup.length}</span> bez grupy
							</span>
							{!showGroupCreator && groups.length > 0 && (
								<button
									type="button"
									className="cc-btn cc-btn-sm cc-btn-accent"
									onClick={() => setShowGroupCreator(true)}
								>
									{ICONS.plus}
									Nowa grupa
								</button>
							)}
						</div>
					</div>

					{groups.length === 0 ? (
						<div className="cc-empty tp-empty-sm">
							<span className="cc-empty-icon" aria-hidden="true"></span>
							<p className="cc-empty-title">
								Nie masz jeszcze żadnej grupy. Utwórz pierwszą poniżej.
							</p>
						</div>
					) : (
						<ul className="tp-group-list">
							{sortedGroups.map((group) => {
								const memberIds = Object.keys(group.participants || {});
								const members = memberIds
									.map((uid) => ({ uid, student: byUid.get(uid) }))
									.sort((a, b) =>
										(a.student ? studentLabel(a.student) : "~").localeCompare(
											b.student ? studentLabel(b.student) : "~",
											"pl",
										),
									);
								const candidates = approved
									.filter((s) => !memberIds.includes(s.uid))
									.sort((a, b) =>
										studentLabel(a).localeCompare(studentLabel(b), "pl"),
									);
								const pick = groupAddPick[group.id] || "";
								return (
									<li key={group.id} className="tp-group">
										<div className="tp-group-head">
											<span className="cc-avatar cc-avatar-square">
												{ICONS.group}
											</span>
											<span className="cc-row-text">
												<span className="cc-row-title tp-group-name">
													{group.name}
												</span>
												<span className="cc-row-sub">
													<span className="cc-num">{memberIds.length}</span>{" "}
													{memberIds.length === 1 ? "uczeń" : "uczniów"}
												</span>
											</span>
											<span className="tp-group-actions">
												<button
													type="button"
													className="cc-btn cc-btn-sm cc-btn-ghost"
													onClick={() => navigate(`/room/${group.id}`)}
												>
													Otwórz tablicę {ICONS.arrow}
												</button>
												<button
													type="button"
													className="cc-icon-btn cc-icon-btn-danger"
													onClick={() => deleteGroup(group)}
													title="Usuń grupę"
													aria-label={`Usuń grupę ${group.name}`}
												>
													{ICONS.trash}
												</button>
											</span>
										</div>

										{members.length === 0 ? (
											<p className="cc-row-sub tp-group-empty">
												W tej grupie nie ma jeszcze uczniów.
											</p>
										) : (
											<ul className="tp-members">
												{members.map(({ uid, student }) => {
													const label = student
														? studentLabel(student)
														: "Usunięte konto";
													return (
														<li
															key={uid}
															className={`tp-member ${student ? "" : "is-missing"}`}
															title={student?.email || uid}
														>
															<span className="tp-member-name">{label}</span>
															<button
																type="button"
																className="tp-member-remove"
																onClick={() =>
																	removeStudentFromGroup(group, uid, label)
																}
																title="Usuń z grupy"
																aria-label={`Usuń ${label} z grupy`}
															>
																×
															</button>
														</li>
													);
												})}
											</ul>
										)}

										<div className="tp-group-add">
											<select
												className="tp-input tp-select"
												value={pick}
												disabled={candidates.length === 0}
												onChange={(e) =>
													setGroupAddPick((prev) => ({
														...prev,
														[group.id]: e.target.value,
													}))
												}
												aria-label={`Dodaj ucznia do grupy ${group.name}`}
											>
												<option value="">
													{candidates.length === 0
														? "Wszyscy uczniowie są już w tej grupie"
														: "Wybierz ucznia do dodania…"}
												</option>
												{candidates.map((s) => (
													<option key={s.uid} value={s.uid}>
														{studentLabel(s)}
														{s.name && s.email ? ` (${s.email})` : ""}
													</option>
												))}
											</select>
											<button
												type="button"
												className="cc-btn cc-btn-sm cc-btn-accent"
												disabled={!pick}
												onClick={() => addStudentToGroup(group.id)}
											>
												{ICONS.plus}
												Dodaj
											</button>
										</div>
									</li>
								);
							})}
						</ul>
					)}

					{withoutGroup.length > 0 && groups.length > 0 && (
						<div className="tp-nogroup">
							<span className="cc-label">Uczniowie bez grupy</span>
							<ul className="tp-members">
								{withoutGroup.map((s) => (
									<li key={s.uid} className="tp-member is-plain" title={s.email}>
										<span className="tp-member-name">{studentLabel(s)}</span>
									</li>
								))}
							</ul>
						</div>
					)}
				</div>

				{(showGroupCreator || groups.length === 0) && creator}
			</div>
		);
	};

	const renderTutor = () => {
		const approvedStudents = students.filter((s) => s.isApproved);
		const pendingCount = students.length - approvedStudents.length;
		const tabs = [
			{ id: "gallery", label: "Galerie zrzutów", icon: ICONS.images },
			{ id: "manage", label: "Zarządzaj uczniami", icon: ICONS.user, badge: pendingCount },
			{ id: "groups", label: "Zarządzaj grupami", icon: ICONS.group },
		];
		return (
			<div className="cc-root">
				<header className="cc-topbar">
					<div className="cc-brand">
						<span className="cc-brand-mark" aria-hidden="true">
							∑
						</span>
						<span className="cc-brand-name">dcmath</span>
					</div>
					<div className="cc-account">
						<span className="cc-account-text">
							<span className="cc-account-email">{currentUser?.email}</span>
							<span className="cc-role">Konto Prowadzącego</span>
						</span>
						<span className="cc-topbar-sep" aria-hidden="true"></span>
						<button
							type="button"
							className="cc-icon-btn"
							onClick={handleLogout}
							title="Wyloguj się"
							aria-label="Wyloguj się"
						>
							{ICONS.logout}
						</button>
					</div>
				</header>

				<main className="cc-main">
					<nav className="cc-subtabs tp-tabs" role="tablist" aria-label="Narzędzia">
						{tabs.map((tab) => (
							<button
								key={tab.id}
								type="button"
								role="tab"
								aria-selected={activeTab === tab.id}
								className={`cc-subtab ${activeTab === tab.id ? "is-active" : ""}`}
								onClick={() => {
									setActiveTab(tab.id);
									if (tab.id !== "gallery") setSelectedStudent(null);
								}}
							>
								{tab.icon}
								{tab.label}
								{tab.badge > 0 && (
									<span className="tp-tab-badge cc-num">{tab.badge}</span>
								)}
							</button>
						))}
					</nav>

					{activeTab === "gallery" && (
						<div className="tp-layout">
							<aside className="tp-sidebar">
								<span className="cc-label">Uczniowie</span>
								<ul className="tp-list">
									{approvedStudents.map((student) => (
										<li key={student.uid}>
											<button
												type="button"
												className={`tp-list-item ${selectedStudent?.uid === student.uid ? "is-active" : ""}`}
												onClick={() => selectTutorTarget(student)}
											>
												<span className="cc-avatar">{ICONS.user}</span>
												<span className="cc-row-title">
													{student.name || student.email}
												</span>
											</button>
										</li>
									))}
								</ul>
								{approvedStudents.length === 0 && (
									<p className="cc-row-sub tp-list-empty">Brak uczniów.</p>
								)}

								{groups.length > 0 && (
									<>
										<span className="cc-label tp-list-label">
											Grupy zespołowe
										</span>
										<ul className="tp-list">
											{groups.map((group) => (
												<li key={group.id}>
													<button
														type="button"
														className={`tp-list-item ${selectedStudent?.uid === group.id ? "is-active" : ""}`}
														onClick={() =>
															selectTutorTarget({
																uid: group.id,
																name: group.name,
																email: "Katalog grupowy",
																isGroup: true,
															})
														}
													>
														<span className="cc-avatar cc-avatar-square">
															{ICONS.group}
														</span>
														<span className="cc-row-title">{group.name}</span>
													</button>
												</li>
											))}
										</ul>
									</>
								)}
							</aside>

							<section className="tp-content">{renderTutorGallery()}</section>
						</div>
					)}

					{activeTab === "manage" && renderTutorManagement()}
					{activeTab === "groups" && renderTutorGroups()}
				</main>
			</div>
		);
	};

	return (
		<>
			{isTutor ? renderTutor() : renderStudent()}
			{previewModal}
		</>
	);
};

export default Dashboard;
