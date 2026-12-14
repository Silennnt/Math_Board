import { useState, useEffect, useRef, useMemo, memo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
	Stage,
	Layer,
	Line,
	Rect,
	Image as KonvaImage,
	Transformer,
	Path,
	Circle,
	Text as KonvaText,
	Shape,
} from "react-konva";
import Konva from "konva";
import {
	ref as dbRef,
	onValue,
	push,
	remove,
	set,
	update,
	onDisconnect,
} from "firebase/database";
import {
	ref as storageRef,
	uploadString,
	uploadBytes,
	getDownloadURL,
} from "firebase/storage";
import { database, storage } from "../firebase";
import {
	THUMB_MAX_WIDTH,
	LONG_CACHE,
	encodeThumb,
	uploadThumb,
} from "../utils/thumbnails";
import { useAuth } from "../context/AuthContext";
import { useRoomCollection } from "../hooks/useRoomCollection";
import {
	scalePathData,
	clipPolyline,
	worldToLocal,
	getLineBounds,
	getImageBounds,
	boundsIntersect,
	round2,
} from "../utils/boardGeometry";
import "./Room.css";
import Swal from "sweetalert2";

const SHAPE_PATHS = {
	square: "M0 0 H100 V100 H0 Z",
	rectangle: "M0 25 H100 V75 H0 Z",
	rhombus: "M50 0 L100 50 L50 100 L0 50 Z",
	trapezoid: "M20 0 H80 L100 100 H0 Z",
	trapezoidRight: "M0 0 H70 L100 100 H0 Z",
	triangleRight: "M0 0 L0 100 L100 100 Z",
	triangleEquilateral: "M50 0 L100 100 L0 100 Z",
	hexagon: "M50 0 L100 25 L100 75 L50 100 L0 75 L0 25 Z",
	circle: "M0,50 a50,50 0 1,0 100,0 a50,50 0 1,0 -100,0",
	line: "M0 50 L100 50",
	dashedLine: "M0 50 L100 50",

	cube: "M0 30 L70 30 L70 100 L0 100 Z M0 30 L30 0 L100 0 L70 30 M100 0 L100 70 L70 100",
	cuboid:
		"M0 40 L70 40 L70 90 L0 90 Z M0 40 L30 10 L100 10 L70 40 M100 10 L100 60 L70 90",
	prismTriangular:
		"M30 0 L70 0 L50 30 Z M30 60 L70 60 L50 90 Z M30 0 L30 60 M70 0 L70 60 M50 30 L50 90",
	prismHexagonal:
		"M30 0 L70 0 L100 20 L70 40 L30 40 L0 20 Z M30 60 L70 60 L100 80 L70 100 L30 100 L0 80 Z M30 0 L30 60 M70 0 L70 60 M100 20 L100 80 M70 40 L70 100 M30 40 L30 100 M0 20 L0 80",
	cylinder:
		"M0 20 C0 0 100 0 100 20 C100 40 0 40 0 20 M0 20 L0 80 C0 100 100 100 100 80 L100 20",
	cone: "M50 0 L0 80 C0 100 100 100 100 80 Z M0 80 C0 60 100 60 100 80",
	pyramid: "M0 85 L70 85 L100 65 L30 65 Z M50 0 L0 85 M50 0 L70 85 M50 0 L100 65 M50 0 L30 65",
	pyramidTriangular:
		"M50 0 L20 70 L80 70 Z M50 0 L50 100 L80 70 M20 70 L50 100",
	pyramidHexagonal:
		"M30 70 L70 70 L100 85 L70 100 L30 100 L0 85 Z M50 0 L30 70 M50 0 L70 70 M50 0 L100 85 M50 0 L70 100 M50 0 L30 100 M50 0 L0 85",
};

// Polskie nazwy figur (podpowiedzi po najechaniu)
const SHAPE_LABELS = {
	square: "Kwadrat",
	rectangle: "Prostokąt",
	rhombus: "Romb",
	trapezoid: "Trapez równoramienny",
	trapezoidRight: "Trapez prostokątny",
	triangleRight: "Trójkąt prostokątny",
	triangleEquilateral: "Trójkąt równoramienny",
	hexagon: "Sześciokąt",
	circle: "Okrąg",
	line: "Odcinek",
	dashedLine: "Odcinek przerywany",
	cube: "Sześcian",
	cuboid: "Prostopadłościan",
	prismTriangular: "Graniastosłup trójkątny",
	prismHexagonal: "Graniastosłup sześciokątny",
	cylinder: "Walec",
	cone: "Stożek",
	pyramid: "Ostrosłup prawidłowy czworokątny",
	pyramidTriangular: "Ostrosłup trójkątny",
	pyramidHexagonal: "Ostrosłup sześciokątny",
};

// przerywana linia – odstępy zależą od grubości, żeby wyglądała dobrze przy każdej
const dashFor = (t) => [Math.max(12, t * 3), Math.max(8, t * 2)];

const TEXT_LINE_HEIGHT = 1.2;

const URLImage = memo(
	({
		id,
		src,
		x,
		y,
		width,
		height,
		scaleX = 1,
		scaleY = 1,
		rotation = 0,
		isDraggable,
		listening = true,
		onDragStart,
		onDragMove,
		onDragEnd,
		onTransformEnd,
		isSelected,
		visible = true,
	}) => {
		const [image, setImage] = useState(null);

		useEffect(() => {
			const img = new window.Image();
			img.crossOrigin = "Anonymous";

			img.onload = () => setImage(img);
			img.onerror = () => {
				const fallbackImg = new window.Image();
				fallbackImg.onload = () => setImage(fallbackImg);
				fallbackImg.src = src;
			};

			img.src = src;
		}, [src]);

		return (
			<KonvaImage
				id={id}
				name="board-item"
				image={image}
				x={x}
				y={y}
				scaleX={scaleX}
				scaleY={scaleY}
				rotation={rotation}
				width={width}
				height={height}
				draggable={isDraggable}
				listening={listening}
				visible={visible}
				onDragStart={(e) => onDragStart(e, id)}
				onDragMove={(e) => onDragMove(e, id)}
				onDragEnd={(e) => onDragEnd(e, id)}
				onTransformEnd={(e) => onTransformEnd(e, id)}
				shadowColor={isSelected ? "#00e5ff" : "transparent"}
				shadowBlur={isSelected ? 8 : 0}
				onMouseEnter={(e) => {
					if (isDraggable)
						e.target.getStage().container().style.cursor = "move";
				}}
				onMouseLeave={(e) => {
					e.target.getStage().container().style.cursor = "default";
				}}
			/>
		);
	},
);

// Pojedyncza kreska / figura. React.memo: element renderuje się ponownie tylko gdy zmieni się
// on sam (albo tryb narzędzia), a nie przy każdym ruchu kursora, zoomie czy mignięciu karetki.
const InkItem = memo(
	({ line, interactive, erasable, glow, visible, handlers }) => {
		const id = line.id;
		const thickness = line.thickness || 4;
		const isShape = line.tool === "shape";
		const isHighlighter = line.tool === "highlighter";
		const isLegacyEraser = line.tool === "eraser-pixel";
		const sx = line.scaleX || 1;
		const sy = line.scaleY || 1;
		const isStraight =
			isShape && (line.shapeType === "line" || line.shapeType === "dashedLine");

		// Skala figury jest "wypalona" w danych ścieżki (węzeł ma skalę 1), więc obrys ma
		// stałą grubość logiczną i skaluje się z zoomem dokładnie tak jak ołówek.
		const shapeData = useMemo(() => {
			if (!isShape || isStraight) return null;
			return scalePathData(
				SHAPE_PATHS[line.shapeType] || SHAPE_PATHS.square,
				sx,
				sy,
			);
		}, [isShape, isStraight, line.shapeType, sx, sy]);

		// stabilne handlery: gdy zmienia się tylko x/y, react-konva nie przepina zdarzeń (off/on)
		const events = useMemo(
			() => ({
				onDragStart: (e) => handlers.onDragStart(e, id),
				onDragMove: (e) => handlers.onDragMove(e, id),
				onDragEnd: (e) => handlers.onDragEnd(e, id),
				onTransformEnd: (e) => handlers.onTransformEnd(e, id),
				onPointerDown: (e) => {
					if (erasable && handlers.canErase(e.evt)) {
						e.cancelBubble = true;
						handlers.eraseLine(id);
					}
				},
				onPointerEnter: (e) => {
					if (interactive)
						e.target.getStage().container().style.cursor = "move";
					if (erasable && e.evt.buttons === 1 && handlers.canErase(e.evt))
						handlers.eraseLine(id);
				},
				onPointerLeave: (e) => {
					if (interactive)
						e.target.getStage().container().style.cursor = "default";
				},
			}),
			[handlers, id, interactive, erasable],
		);

		if (!line.tool) return null;

		const strokeWidth = isHighlighter ? thickness * 4 : thickness;

		const common = {
			id,
			// stare "gumki pikselowe" (destination-out) nie są obiektami – nie da się ich chwycić
			name: isLegacyEraser ? "legacy-eraser" : "board-item",
			x: line.x || 0,
			y: line.y || 0,
			rotation: line.rotation || 0,
			stroke: line.color,
			strokeWidth,
			opacity: isHighlighter ? 0.4 : 1,
			perfectDrawEnabled: false,
			shadowForStrokeEnabled: false,
			visible,
			draggable: !isLegacyEraser && interactive,
			listening: !isLegacyEraser && (interactive || erasable),
			...events,
			shadowColor: glow ? "#00e5ff" : "transparent",
			shadowBlur: glow ? 6 : 0,
		};

		if (isShape) {
			if (isStraight) {
				const dashed = line.shapeType === "dashedLine";
				return (
					<Line
						{...common}
						points={[0, 0, (line.width || 0) * sx, (line.height || 0) * sy]}
						dash={dashed ? dashFor(thickness) : undefined}
						lineCap={dashed ? "butt" : "round"}
						hitStrokeWidth={Math.max(thickness, 14)}
					/>
				);
			}
			return (
				<Path
					{...common}
					data={shapeData}
					lineCap="round"
					lineJoin="round"
					hitStrokeWidth={Math.max(thickness, 14)}
				/>
			);
		}

		return (
			<Line
				{...common}
				scaleX={sx}
				scaleY={sy}
				points={line.points || []}
				tension={0.5}
				lineCap="round"
				lineJoin="round"
				hitStrokeWidth={Math.max(strokeWidth, 15)}
				globalCompositeOperation={
					isLegacyEraser ? "destination-out" : "source-over"
				}
			/>
		);
	},
);

const BoardText = memo(
	({ t, editing, fallbackColor, tool, glow, handlers }) => {
		const text = editing ? editing.text : t.text;
		const fill = editing ? editing.color : t.color || fallbackColor;
		const fontSize = editing ? editing.fontSize : t.fontSize || 22;
		const width = editing ? editing.width : t.width || undefined;

		return (
			<KonvaText
				id={t.id}
				name="board-item"
				text={text}
				x={t.x || 0}
				y={t.y || 0}
				width={width}
				wrap="word"
				lineHeight={TEXT_LINE_HEIGHT}
				fontSize={fontSize}
				fontFamily="system-ui, -apple-system, sans-serif"
				fontStyle="bold"
				fill={fill}
				scaleX={t.scaleX || 1}
				scaleY={t.scaleY || 1}
				rotation={t.rotation || 0}
				draggable={tool === "select" && !editing}
				listening={
					tool === "select" || tool === "text" || tool === "eraser-object"
				}
				onDragStart={(e) => handlers.onDragStart(e, t.id)}
				onDragMove={(e) => handlers.onDragMove(e, t.id)}
				onDragEnd={(e) => handlers.onDragEnd(e, t.id)}
				onTransform={(e) => {
					const node = e.target;
					const scaleX = node.scaleX();
					node.setAttrs({
						width: Math.max(30, (node.width() || 100) * scaleX),
						scaleX: 1,
						scaleY: 1,
					});
				}}
				onTransformEnd={(e) => handlers.onTransformEnd(e, t.id)}
				onDblClick={(e) => handlers.onTextDblClick(e, t)}
				onDblTap={(e) => handlers.onTextDblTap(e, t)}
				shadowColor={glow ? "#00e5ff" : "transparent"}
				shadowBlur={glow ? 6 : 0}
				onPointerEnter={(e) => {
					if (tool === "select")
						e.target.getStage().container().style.cursor = "move";
					if (tool === "text")
						e.target.getStage().container().style.cursor = "text";
					if (
						tool === "eraser-object" &&
						e.evt.buttons === 1 &&
						handlers.canErase(e.evt)
					)
						handlers.eraseText(t.id);
				}}
				onPointerLeave={(e) => {
					if (tool === "select")
						e.target.getStage().container().style.cursor = "default";
				}}
				onPointerDown={(e) => {
					if (tool === "eraser-object" && handlers.canErase(e.evt)) {
						e.cancelBubble = true;
						handlers.eraseText(t.id);
					}
				}}
			/>
		);
	},
);

// Polskie nazwy kolorów do dymków podpowiedzi
const COLOR_NAMES = {
	"#ffffff": "Biały",
	"#94a3b8": "Szary",
	"#00e5ff": "Turkusowy",
	"#3b82f6": "Niebieski",
	"#a855f7": "Fioletowy",
	"#f472b6": "Różowy",
	"#ef4444": "Czerwony",
	"#f97316": "Pomarańczowy",
	"#fbbf24": "Żółty",
	"#84cc16": "Jasnozielony",
	"#22c55e": "Zielony",
	"#0d1320": "Ciemny granat",
};

// ---------- Układ współrzędnych (wstawiany jako obraz SVG z pełnym tłem) ----------
const AXES_SIZE = 520;
const AXES_RANGE = 10;

const makeAxesDataUrl = (theme) => {
	const S = AXES_SIZE;
	const c = S / 2;
	const pad = 34;
	const step = (c - pad) / AXES_RANGE;
	const dark = theme === "dark";
	const bg = dark ? "#0c1322" : "#ffffff";
	const border = dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.18)";
	const ink = dark ? "#9fb0c8" : "#0f172a";
	const gridInk = dark ? "rgba(255,255,255,0.05)" : "rgba(15,23,42,0.09)";

	let grid = "";
	let ticks = "";
	for (let i = -AXES_RANGE; i <= AXES_RANGE; i++) {
		if (i === 0) continue;
		const p = c + i * step;
		grid += `<path d="M${p} ${pad} V${S - pad} M${pad} ${p} H${S - pad}" stroke="${gridInk}" stroke-width="1"/>`;
		ticks += `<path d="M${p} ${c - 5} V${c + 5} M${c - 5} ${p} H${c + 5}" stroke="${ink}" stroke-width="1.6"/>`;
		if (i % 2 === 0) {
			ticks += `<text x="${p}" y="${c + 20}" text-anchor="middle">${i}</text>`;
			ticks += `<text x="${c - 10}" y="${c - i * step + 4}" text-anchor="end">${i}</text>`;
		}
	}

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" font-family="Segoe UI, Arial, sans-serif" font-size="13" fill="${ink}">
<rect x="1" y="1" width="${S - 2}" height="${S - 2}" rx="14" fill="${bg}" stroke="${border}" stroke-width="2"/>
${grid}
<path d="M${pad - 10} ${c} H${S - pad + 12} M${c} ${S - pad + 10} V${pad - 12}" stroke="${ink}" stroke-width="2.2"/>
<path d="M${S - pad + 14} ${c} l-12 -6 v12 z M${c} ${pad - 14} l-6 12 h12 z" fill="${ink}"/>
${ticks}
<text x="${c - 9}" y="${c + 20}" text-anchor="end">0</text>
<text x="${S - pad + 8}" y="${c - 12}" font-size="18" font-style="italic" text-anchor="end">x</text>
<text x="${c + 14}" y="${pad - 4}" font-size="18" font-style="italic">y</text>
</svg>`;
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

// ---------- Tryb świąteczny: padający śnieg + lampki u góry ----------
// Śnieg jest osobną warstwą Konvy tuż nad tłem, więc pada POD rysunkami i obiektami
// (nie przykrywa wykresów ani pisma). Warstwa nie reaguje na kliknięcia
// i jest ukrywana przy robieniu zrzutu.
const GARLAND_COLORS = ["#ef4444", "#facc15", "#22c55e", "#38bdf8", "#f472b6"];

const FestiveSnowLayer = memo(({ width, height, theme, stageX, stageY, scale }) => {
	const shapeRef = useRef(null);
	const sizeRef = useRef({ w: width, h: height });
	sizeRef.current = { w: width, h: height };
	const themeRef = useRef(theme);
	themeRef.current = theme;
	const flakesRef = useRef(null);

	if (!flakesRef.current) {
		const count = Math.min(140, Math.round((width * height) / 11000));
		flakesRef.current = Array.from({ length: count }, () => ({
			x: Math.random() * width,
			y: Math.random() * height,
			r: 0.8 + Math.random() * 2.4,
			s: 0.3 + Math.random() * 0.9,
			d: Math.random() * Math.PI * 2,
		}));
	}

	useEffect(() => {
		const layer = shapeRef.current?.getLayer();
		if (!layer) return undefined;
		const anim = new Konva.Animation(() => {
			const { w, h } = sizeRef.current;
			for (const f of flakesRef.current) {
				f.y += f.s;
				f.d += 0.01;
				f.x += Math.sin(f.d) * 0.4;
				if (f.y > h + 5) {
					f.y = -5;
					f.x = Math.random() * w;
				}
				if (f.x > w + 5) f.x = -5;
				if (f.x < -5) f.x = w + 5;
			}
		}, layer);
		anim.start();
		return () => anim.stop();
	}, []);

	return (
		<Layer listening={false} name="festive-layer">
			<Shape
				ref={shapeRef}
				x={-stageX / scale}
				y={-stageY / scale}
				scaleX={1 / scale}
				scaleY={1 / scale}
				listening={false}
				perfectDrawEnabled={false}
				sceneFunc={(konvaCtx) => {
					const ctx = konvaCtx._context;
					ctx.fillStyle =
						themeRef.current === "dark"
							? "rgba(255,255,255,0.75)"
							: "rgba(120,160,210,0.75)";
					for (const f of flakesRef.current) {
						ctx.beginPath();
						ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
						ctx.fill();
					}
				}}
			/>
		</Layer>
	);
});

const FestiveGarland = memo(() => {
	const garland = useMemo(() => {
		const seg = 120;
		const width = 1920;
		let d = "M0 8 ";
		for (let x = 0; x < width; x += seg) d += `Q ${x + seg / 2} 46 ${x + seg} 8 `;
		const bulbs = [];
		let i = 0;
		for (let x = 0; x < width; x += seg) {
			for (let k = 1; k <= 4; k++) {
				const t = k / 5;
				const px = x + seg * t;
				const py = (1 - t) * (1 - t) * 8 + 2 * (1 - t) * t * 46 + t * t * 8;
				bulbs.push({
					key: `${x}_${k}`,
					px,
					py,
					color: GARLAND_COLORS[i % GARLAND_COLORS.length],
					delay: (i % 5) * 0.45,
				});
				i += 1;
			}
		}
		return { d, bulbs, width };
	}, []);

	return (
		<div className="festive-overlay" aria-hidden="true">
			<svg
				className="festive-garland"
				viewBox={`0 0 ${garland.width} 70`}
				preserveAspectRatio="xMinYMin slice"
			>
				<path d={garland.d} stroke="#1f5130" strokeWidth="3" fill="none" />
				{garland.bulbs.map((b) => (
					<g key={b.key}>
						<rect
							x={b.px - 2.5}
							y={b.py - 1}
							width="5"
							height="5"
							rx="1"
							fill="#475569"
						/>
						<ellipse
							className="festive-bulb"
							cx={b.px}
							cy={b.py + 11}
							rx="5"
							ry="8"
							fill={b.color}
							style={{ animationDelay: `${b.delay}s` }}
						/>
					</g>
				))}
			</svg>
		</div>
	);
});

const Room = () => {
	const { roomId } = useParams();
	const navigate = useNavigate();
	const { currentUser } = useAuth();
	const isTutor = currentUser?.email === "dawidchrzaszcz64@gmail.com";
	const stageRef = useRef(null);
	const bgRectRef = useRef(null);
	const containerRef = useRef(null);
	const transformerRef = useRef(null);
	const hiddenInputRef = useRef(null);
	const measureCanvasRef = useRef(null);

	// child_added / child_changed / child_removed zamiast onValue na całym węźle
	const [lines, linesMapRef] = useRoomCollection(
		roomId,
		"lines",
		!!currentUser,
	);
	const [images, imagesMapRef] = useRoomCollection(
		roomId,
		"images",
		!!currentUser,
	);
	const [texts, textsMapRef] = useRoomCollection(
		roomId,
		"texts",
		!!currentUser,
	);
	const [currentLine, setCurrentLine] = useState(null);
	const [isDrawing, setIsDrawing] = useState(false);
	const [isPanning, setIsPanning] = useState(false);
	const [isSaving, setIsSaving] = useState(false);

	const [cursors, setCursors] = useState({});
	const lastCursorUpdate = useRef(0);

	const [sessionCreatedAt, setSessionCreatedAt] = useState(null);

	const [tool, setTool] = useState("pen");
	const [showShapeMenu, setShowShapeMenu] = useState(false);
	const [shapeType, setShapeType] = useState("square");
	useEffect(() => {
		if (tool !== "shape") {
			setShowShapeMenu(false);
		}
	}, [tool]);
	const [color, setColor] = useState("#22c55e");
	const [thickness, setThickness] = useState(4);
	const [bgTheme, setBgTheme] = useState("dark");
	const [showGrid, setShowGrid] = useState(true);
	const [festiveMode, setFestiveMode] = useState(false);

	const [stageConfig, setStageConfig] = useState({ scale: 1, x: 0, y: 0 });
	const [dimensions, setDimensions] = useState({
		width: window.innerWidth,
		height: window.innerHeight,
	});

	const [selectedIds, setSelectedIds] = useState([]);
	const [selectionBox, setSelectionBox] = useState(null);
	const [placeholders, setPlaceholders] = useState([]);
	const isTextDrawing = useRef(false);
	const textDragStart = useRef(null);
	const [textDragBox, setTextDragBox] = useState(null);
	const [editingTextInfo, setEditingTextInfo] = useState(null);
	const [caretIndex, setCaretIndex] = useState(0);
	const [caretVisible, setCaretVisible] = useState(true);

	const dragNodesRef = useRef([]);
	const isPanningMoved = useRef(false);
	const [contextMenu, setContextMenu] = useState(null);
	const internalClipboard = useRef({
		lines: [],
		images: [],
		texts: [],
		center: { x: 0, y: 0 },
	});
	const globalMousePos = useRef({
		x: window.innerWidth / 2,
		y: window.innerHeight / 2,
	});

	const velocity = useRef({ x: 0, y: 0, time: 0 });
	const lastPanPosition = useRef({ x: 0, y: 0, time: 0 });
	const animationRef = useRef(null);

	// gumka wektorowa
	const eraseSessionRef = useRef(null);
	const eraseRafRef = useRef(0);
	const eraseUndoRef = useRef([]);
	const eraserRingRef = useRef(null);
	const currentLineRef = useRef(null);
	const handlersRef = useRef(null);

	// --- Tablet: rysik + dotyk ---
	const penDetectedRef = useRef(false); // true po pierwszym użyciu rysika => dotyk tylko nawiguje
	const activePointerIdRef = useRef(null); // wskaźnik, który aktualnie rysuje
	const activePointerTypeRef = useRef(null); // "mouse" | "pen" | "touch"
	const pinchRef = useRef(null); // { lastCenter: {x,y}, lastDist }
	const oneFingerPanRef = useRef(null); // { x, y } (clientX/Y) przy panningu jednym palcem
	const touchGestureLockRef = useRef(false); // blokuje rysowanie palcem do podniesienia wszystkich palców

	const colors = [
		"#ffffff",
		"#94a3b8",
		"#00e5ff",
		"#3b82f6",
		"#a855f7",
		"#f472b6",
		"#ef4444",
		"#f97316",
		"#fbbf24",
		"#84cc16",
		"#22c55e",
		"#0d1320",
	];

	const myNameRef = useRef(
		currentUser?.displayName || currentUser?.email?.split("@")[0] || "Uczeń",
	);

	useEffect(() => {
		if (!currentUser) return;
		const userProfileRef = dbRef(database, `users/${currentUser.uid}`);
		const unsubscribe = onValue(userProfileRef, (snapshot) => {
			if (snapshot.exists()) {
				const data = snapshot.val();
				if (data.name) {
					myNameRef.current = data.name;
				}
			}
		});
		return () => unsubscribe();
	}, [currentUser]);

	const getWrappedLines = (text, maxWidth, fontSize) => {
		if (!measureCanvasRef.current) {
			measureCanvasRef.current = document.createElement("canvas");
		}
		const ctx = measureCanvasRef.current.getContext("2d");
		ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;

		const rawLines = (text || "").split("\n");
		const visualLines = [];
		let currentOffset = 0;

		rawLines.forEach((rawLine, rIdx) => {
			if (rawLine.length === 0) {
				visualLines.push({
					text: "",
					start: currentOffset,
					end: currentOffset,
				});
			} else if (!maxWidth || maxWidth <= 0) {
				visualLines.push({
					text: rawLine,
					start: currentOffset,
					end: currentOffset + rawLine.length,
				});
			} else {
				const tokens = rawLine.split(/(\s+)/);
				let lineText = "";
				let lineStart = currentOffset;

				tokens.forEach((token) => {
					if (!token) return;
					const testLine = lineText + token;
					if (ctx.measureText(testLine).width <= maxWidth || lineText === "") {
						if (ctx.measureText(token).width > maxWidth && lineText === "") {
							for (let i = 0; i < token.length; i++) {
								const ch = token[i];
								if (
									ctx.measureText(lineText + ch).width > maxWidth &&
									lineText.length > 0
								) {
									visualLines.push({
										text: lineText,
										start: lineStart,
										end: lineStart + lineText.length,
									});
									lineStart += lineText.length;
									lineText = ch;
								} else {
									lineText += ch;
								}
							}
						} else {
							lineText = testLine;
						}
					} else {
						visualLines.push({
							text: lineText,
							start: lineStart,
							end: lineStart + lineText.length,
						});
						lineStart += lineText.length;
						lineText = token;
					}
				});

				visualLines.push({
					text: lineText,
					start: lineStart,
					end: lineStart + lineText.length,
				});
			}

			currentOffset += rawLine.length + (rIdx < rawLines.length - 1 ? 1 : 0);
		});

		return { visualLines, ctx };
	};

	const getCharIndexAtPoint = (text, maxWidth, fontSize, localX, localY) => {
		const { visualLines, ctx } = getWrappedLines(text, maxWidth, fontSize);
		if (visualLines.length === 0) return 0;

		const lineHeightPx = fontSize * TEXT_LINE_HEIGHT;
		const lineIdx = Math.max(
			0,
			Math.min(visualLines.length - 1, Math.floor(localY / lineHeightPx)),
		);
		const line = visualLines[lineIdx];

		let bestOffset = 0;
		let bestDist = Infinity;
		for (let i = 0; i <= line.text.length; i++) {
			const w = ctx.measureText(line.text.slice(0, i)).width;
			const dist = Math.abs(w - localX);
			if (dist < bestDist) {
				bestDist = dist;
				bestOffset = i;
			}
		}

		return line.start + bestOffset;
	};

	const caretCoords = useMemo(() => {
		if (!editingTextInfo) return { x: 0, y: 0, height: 22 };
		const fontSize = editingTextInfo.fontSize || 22;
		const lineHeightPx = fontSize * TEXT_LINE_HEIGHT;
		const { visualLines, ctx } = getWrappedLines(
			editingTextInfo.text,
			editingTextInfo.width,
			fontSize,
		);

		if (visualLines.length === 0) {
			return { x: 0, y: 0, height: fontSize * 1.1 };
		}

		const clampedIdx = Math.max(
			0,
			Math.min((editingTextInfo.text || "").length, caretIndex),
		);
		let targetLineIdx = 0;

		for (let i = 0; i < visualLines.length; i++) {
			const line = visualLines[i];
			if (clampedIdx >= line.start && clampedIdx <= line.end) {
				if (
					i < visualLines.length - 1 &&
					visualLines[i + 1].start === clampedIdx
				) {
					targetLineIdx = i + 1;
				} else {
					targetLineIdx = i;
				}
				break;
			}
		}

		const activeLine = visualLines[targetLineIdx];
		const subStr = activeLine.text.slice(
			0,
			Math.max(0, clampedIdx - activeLine.start),
		);
		const x = ctx.measureText(subStr).width;
		const y = targetLineIdx * lineHeightPx;

		return { x, y, height: fontSize * 1.1 };
	}, [editingTextInfo, caretIndex]);

	useEffect(() => {
		if (!editingTextInfo) return;
		setCaretVisible(true);
		const interval = setInterval(() => {
			setCaretVisible((prev) => !prev);
		}, 530);
		return () => clearInterval(interval);
	}, [editingTextInfo, caretIndex]);

	const startEditingText = (info, initialCaret = null) => {
		const targetCaret =
			initialCaret !== null ? initialCaret : (info.text || "").length;
		setEditingTextInfo(info);
		setCaretIndex(targetCaret);
		setCaretVisible(true);
		setSelectedIds([]);

		setTimeout(() => {
			if (hiddenInputRef.current) {
				hiddenInputRef.current.value = info.text || "";
				hiddenInputRef.current.focus();
				hiddenInputRef.current.setSelectionRange(targetCaret, targetCaret);
			}
		}, 10);
	};

	const handleColorClick = (newColor) => {
		setColor(newColor);
		if (editingTextInfo) {
			setEditingTextInfo((prev) => ({ ...prev, color: newColor }));
		}
		if (selectedIds.length > 0) {
			const updates = {};
			selectedIds.forEach((id) => {
				const kind = getKind(id);
				if (kind === "line") {
					updates[`lines/${id}/color`] = newColor;
				}
				if (kind === "text") {
					updates[`texts/${id}/color`] = newColor;
				}
			});
			if (Object.keys(updates).length > 0) {
				update(dbRef(database, `rooms/${roomId}`), updates).catch(() => {});
			}
		}
	};

	const handleThicknessChange = (e) => {
		const newThick = Number(e.target.value);
		setThickness(newThick);
		if (editingTextInfo) {
			setEditingTextInfo((prev) => ({
				...prev,
				fontSize: Math.max(16, newThick * 4),
			}));
		}
		if (selectedIds.length > 0) {
			const updates = {};
			selectedIds.forEach((id) => {
				const kind = getKind(id);
				if (kind === "line") {
					updates[`lines/${id}/thickness`] = newThick;
				}
				if (kind === "text") {
					updates[`texts/${id}/fontSize`] = Math.max(16, newThick * 4);
				}
			});
			if (Object.keys(updates).length > 0) {
				update(dbRef(database, `rooms/${roomId}`), updates).catch(() => {});
			}
		}
	};

	const gridPattern = useMemo(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 50;
		canvas.height = 50;
		const ctx = canvas.getContext("2d");

		// W trybie ciemnym kafelek jest przezroczysty, widać tło CSS pod canvasem
		if (bgTheme !== "dark") {
			ctx.fillStyle = "#f8fafc";
			ctx.fillRect(0, 0, 50, 50);
		}

		ctx.strokeStyle =
			bgTheme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.15)";
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(50, 0);
		ctx.lineTo(50, 50);
		ctx.lineTo(0, 50);
		ctx.stroke();

		return canvas;
	}, [bgTheme]);

	// Pełny (nieprzezroczysty) kafelek do zrzutów tablicy
	const gridPatternSolid = useMemo(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 50;
		canvas.height = 50;
		const ctx = canvas.getContext("2d");

		ctx.fillStyle = bgTheme === "dark" ? "#0d1320" : "#f8fafc";
		ctx.fillRect(0, 0, 50, 50);

		ctx.strokeStyle =
			bgTheme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.15)";
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(50, 0);
		ctx.lineTo(50, 50);
		ctx.lineTo(0, 50);
		ctx.stroke();

		return canvas;
	}, [bgTheme]);

	const linesRef = useRef(lines);
	const imagesRef = useRef(images);
	const textsRef = useRef(texts);

	// rodzaj obiektu po id – O(1) zamiast przeszukiwania tablic
	const getKind = (id) =>
		linesMapRef.current.has(id)
			? "line"
			: imagesMapRef.current.has(id)
				? "image"
				: textsMapRef.current.has(id)
					? "text"
					: null;
	const stageConfigRef = useRef(stageConfig);

	useEffect(() => {
		linesRef.current = lines;
	}, [lines]);

	useEffect(() => {
		imagesRef.current = images;
	}, [images]);

	useEffect(() => {
		textsRef.current = texts;
	}, [texts]);

	useEffect(() => {
		stageConfigRef.current = stageConfig;
	}, [stageConfig]);

	useEffect(() => {
		const handleGlobalMouseMove = (e) => {
			globalMousePos.current = { x: e.clientX, y: e.clientY };
		};
		window.addEventListener("mousemove", handleGlobalMouseMove);
		return () => window.removeEventListener("mousemove", handleGlobalMouseMove);
	}, []);

	const updateCursor = () => {
		if (!stageRef.current) return;
		const container = stageRef.current.container();

		const penSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="#0d1320" stroke="#00e5ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>`;
		const eraserSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="#0d1320" stroke="#ef4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>`;

		const penCursor = `url('data:image/svg+xml;utf8,${encodeURIComponent(penSvg)}') 2 22, crosshair`;
		const eraserCursor = `url('data:image/svg+xml;utf8,${encodeURIComponent(eraserSvg)}') 3 19, crosshair`;

		if (tool === "select") {
			container.style.cursor = "default";
		} else if (tool === "pen" || tool === "highlighter") {
			container.style.cursor = penCursor;
		} else if (tool === "eraser-pixel" || tool === "eraser-object") {
			container.style.cursor = eraserCursor;
		} else if (tool === "text") {
			container.style.cursor = "text";
		} else {
			container.style.cursor = "crosshair";
		}
	};

	useEffect(() => {
		updateCursor();
		window.addEventListener("focus", updateCursor);
		return () => window.removeEventListener("focus", updateCursor);
	}, [tool]);

	useEffect(() => {
		if (tool !== "eraser-pixel") updateEraserRing(null);
	}, [tool]);

	// po wyczyszczeniu tablicy stare operacje gumki nie mają już czego przywracać
	useEffect(() => {
		if (lines.length === 0) eraseUndoRef.current = [];
	}, [lines.length]);

	useEffect(() => {
		const tr = transformerRef.current;
		const stage = stageRef.current;
		if (!tr || !stage) return;

		// jedno przejście po drzewie zamiast findOne("#id") dla każdego zaznaczonego (M×N)
		let nodes = [];
		if (tool === "select" && !editingTextInfo && selectedIds.length > 0) {
			const wanted = new Set(selectedIds);
			nodes = stage.find(".board-item").filter((n) => wanted.has(n.id()));
		}

		// te same węzły = nie przeliczaj ramki transformera (drogie przy setkach obiektów)
		const current = tr.nodes();
		const same =
			current.length === nodes.length &&
			current.every((n, i) => n === nodes[i]);
		if (!same) {
			tr.nodes(nodes);
			tr.getLayer()?.batchDraw();
		}
	}, [selectedIds, tool, lines, images, texts, editingTextInfo]);

	const commitText = () => {
		if (!editingTextInfo) return;
		const currentInfo = editingTextInfo;
		setEditingTextInfo(null);

		const trimmed = (currentInfo.text || "").trim();

		if (!trimmed) {
			if (currentInfo.id) {
				remove(
					dbRef(database, `rooms/${roomId}/texts/${currentInfo.id}`),
				).catch(() => {});
			}
			return;
		}

		if (currentInfo.id) {
			update(dbRef(database, `rooms/${roomId}/texts/${currentInfo.id}`), {
				text: currentInfo.text,
				color: currentInfo.color || color,
				width: currentInfo.width || 240,
				fontSize: currentInfo.fontSize || 22,
			}).catch(() => {});
		} else {
			const newText = {
				text: currentInfo.text,
				x: currentInfo.x,
				y: currentInfo.y,
				width: currentInfo.width || 240,
				fontSize: currentInfo.fontSize || 22,
				color: currentInfo.color || color,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				uid: currentUser?.uid || "user",
				timestamp: Date.now(),
			};
			push(dbRef(database, `rooms/${roomId}/texts`), newText).catch(() => {});
		}
	};

	const handleCopy = () => {
		if (selectedIds.length === 0) return;
		const copySet = new Set(selectedIds);
		const copiedLines = linesRef.current.filter((l) => copySet.has(l.id));
		const copiedImages = imagesRef.current.filter((i) => copySet.has(i.id));
		const copiedTexts = textsRef.current.filter((t) => copySet.has(t.id));

		let minX = Infinity,
			minY = Infinity,
			maxX = -Infinity,
			maxY = -Infinity;

		if (stageRef.current) {
			const stage = stageRef.current;
			const wantedIds = new Set(selectedIds);
			stage.find(".board-item").forEach((node) => {
				if (wantedIds.has(node.id())) {
					const rect = node.getClientRect();
					const config = stageConfigRef.current;

					const lx = (rect.x - config.x) / config.scale;
					const ly = (rect.y - config.y) / config.scale;
					const lw = rect.width / config.scale;
					const lh = rect.height / config.scale;

					if (lx < minX) minX = lx;
					if (ly < minY) minY = ly;
					if (lx + lw > maxX) maxX = lx + lw;
					if (ly + lh > maxY) maxY = ly + lh;
				}
			});
		}

		const cx = minX === Infinity ? 0 : (minX + maxX) / 2;
		const cy = minY === Infinity ? 0 : (minY + maxY) / 2;

		internalClipboard.current = {
			lines: copiedLines,
			images: copiedImages,
			texts: copiedTexts,
			center: { x: cx, y: cy },
		};
		setContextMenu(null);

		try {
			navigator.clipboard.writeText("board-internal-copy").catch(() => {});
		} catch (err) {}
	};

	const handleInternalPaste = (targetPos = null) => {
		const {
			lines: cLines,
			images: cImages,
			texts: cTexts = [],
			center,
		} = internalClipboard.current;
		if (cLines.length === 0 && cImages.length === 0 && cTexts.length === 0)
			return;

		let logicalX, logicalY;
		if (targetPos) {
			logicalX = targetPos.x;
			logicalY = targetPos.y;
		} else {
			const config = stageConfigRef.current;
			let containerRect = { left: 0, top: 0 };
			if (containerRef.current) {
				containerRect = containerRef.current.getBoundingClientRect();
			}
			const pointerX = globalMousePos.current.x - containerRect.left;
			const pointerY = globalMousePos.current.y - containerRect.top;
			logicalX = (pointerX - config.x) / config.scale;
			logicalY = (pointerY - config.y) / config.scale;
		}

		const dx = logicalX - center.x;
		const dy = logicalY - center.y;
		const newSelectedIds = [];
		const batchTimestamp = Date.now();
		const pasteUpdates = {};

		cLines.forEach((l) => {
			const newLine = {
				...l,
				uid: currentUser.uid,
				timestamp: batchTimestamp,
				x: (l.x || 0) + dx,
				y: (l.y || 0) + dy,
			};
			delete newLine.id;
			const newKey = push(dbRef(database, `rooms/${roomId}/lines`)).key;
			pasteUpdates[`lines/${newKey}`] = newLine;
			newSelectedIds.push(newKey);
		});

		cImages.forEach((img) => {
			const newImg = {
				...img,
				uid: currentUser.uid,
				timestamp: batchTimestamp,
				x: img.x + dx,
				y: img.y + dy,
			};
			delete newImg.id;
			const newKey = push(dbRef(database, `rooms/${roomId}/images`)).key;
			pasteUpdates[`images/${newKey}`] = newImg;
			newSelectedIds.push(newKey);
		});

		cTexts.forEach((txt) => {
			const newTxt = {
				...txt,
				uid: currentUser.uid,
				timestamp: batchTimestamp,
				x: (txt.x || 0) + dx,
				y: (txt.y || 0) + dy,
			};
			delete newTxt.id;
			const newKey = push(dbRef(database, `rooms/${roomId}/texts`)).key;
			pasteUpdates[`texts/${newKey}`] = newTxt;
			newSelectedIds.push(newKey);
		});

		// jedno zapytanie zamiast setek osobnych push()
		if (Object.keys(pasteUpdates).length > 0) {
			update(dbRef(database, `rooms/${roomId}`), pasteUpdates).catch(() => {});
		}

		setSelectedIds(newSelectedIds);
		setContextMenu(null);
	};

	useEffect(() => {
		if (containerRef.current && !editingTextInfo) {
			containerRef.current.focus();
		}

		const handleKeyDown = (e) => {
			if (editingTextInfo) return;

			if (e.ctrlKey || e.metaKey) {
				const key = e.key.toLowerCase();
				if (key === "z") {
					e.preventDefault();
					handleUndo();
				} else if (key === "c") {
					e.preventDefault();
					handleCopy();
				}
			} else if (e.key === "Delete" || e.key === "Backspace") {
				handleDeleteSelected();
			}
		};

		const handlePaste = async (e) => {
			if (editingTextInfo) return;
			const clipboardData = e.clipboardData || window.clipboardData;
			if (!clipboardData) return;

			const textData = clipboardData.getData("text");
			if (textData === "board-internal-copy") {
				e.preventDefault();
				handleInternalPaste();
				return;
			}

			const items = clipboardData.items;
			let hasImage = false;
			let imageBlob = null;

			for (let i = 0; i < items.length; i++) {
				if (items[i].type.indexOf("image") !== -1) {
					hasImage = true;
					imageBlob = items[i].getAsFile();
					break;
				}
			}

			if (hasImage && imageBlob) {
				e.preventDefault();
				const localUrl = URL.createObjectURL(imageBlob);
				const img = new window.Image();

				img.onload = async () => {
					const tempId = "placeholder_" + Date.now();
					const config = stageConfigRef.current;
					let containerRect = { left: 0, top: 0 };
					if (containerRef.current) {
						containerRect = containerRef.current.getBoundingClientRect();
					}
					const pointerX = globalMousePos.current.x - containerRect.left;
					const pointerY = globalMousePos.current.y - containerRect.top;

					const x = (pointerX - config.x) / config.scale - img.width / 2;
					const y = (pointerY - config.y) / config.scale - img.height / 2;

					setPlaceholders((prev) => [
						...prev,
						{ id: tempId, x, y, width: img.width, height: img.height },
					]);

					try {
						const fileRef = storageRef(
							storage,
							`rooms/${roomId}/uploads/paste_${Date.now()}.png`,
						);
						await uploadBytes(fileRef, imageBlob);
						const downloadUrl = await getDownloadURL(fileRef);

						const batchTimestamp = Date.now();
						const imgDbRef = dbRef(database, `rooms/${roomId}/images`);
						await push(imgDbRef, {
							url: downloadUrl,
							x,
							y,
							scaleX: 1,
							scaleY: 1,
							rotation: 0,
							width: img.width,
							height: img.height,
							uid: currentUser?.uid,
							timestamp: batchTimestamp,
						});
					} catch (error) {
						console.error("Błąd podczas wklejania:", error);
					} finally {
						URL.revokeObjectURL(localUrl);
						setPlaceholders((prev) => prev.filter((p) => p.id !== tempId));
					}
				};
				img.src = localUrl;
			} else {
				if (
					internalClipboard.current.lines.length > 0 ||
					internalClipboard.current.images.length > 0 ||
					internalClipboard.current.texts.length > 0
				) {
					handleInternalPaste();
				}
			}
		};

		document.addEventListener("keydown", handleKeyDown);
		document.addEventListener("paste", handlePaste);

		return () => {
			document.removeEventListener("keydown", handleKeyDown);
			document.removeEventListener("paste", handlePaste);
		};
	}, [roomId, currentUser, selectedIds, editingTextInfo]);

	useEffect(() => {
		const handleResize = () =>
			setDimensions({ width: window.innerWidth, height: window.innerHeight });
		window.addEventListener("resize", handleResize);
		return () => window.removeEventListener("resize", handleResize);
	}, []);

	useEffect(() => {
		if (!currentUser) return;

		const cursorsDbRef = dbRef(database, `rooms/${roomId}/cursors`);
		const unsubscribeCursors = onValue(cursorsDbRef, (snapshot) => {
			setCursors(snapshot.val() || {});
		});

		const festiveRef = dbRef(database, `rooms/${roomId}/settings/festive`);
		const unsubscribeFestive = onValue(
			festiveRef,
			(snapshot) => setFestiveMode(snapshot.val() === true),
			() => setFestiveMode(false),
		);

		const sessionRef = dbRef(database, `rooms/${roomId}/sessionInfo/createdAt`);
		const unsubscribeSession = onValue(sessionRef, (snapshot) => {
			setSessionCreatedAt(snapshot.val());
		});

		const myCursorRef = dbRef(
			database,
			`rooms/${roomId}/cursors/${currentUser.uid}`,
		);
		onDisconnect(myCursorRef).remove();

		return () => {
			unsubscribeFestive();
			unsubscribeCursors();
			unsubscribeSession();
			remove(myCursorRef).catch(() => {});
		};
	}, [roomId, currentUser]);

	const getLogicalPosition = (stage) => {
		const pos = stage.getPointerPosition();
		return {
			x: (pos.x - stageConfig.x) / stageConfig.scale,
			y: (pos.y - stageConfig.y) / stageConfig.scale,
		};
	};

	const handleWheel = (e) => {
		e.evt.preventDefault();
		if (contextMenu) setContextMenu(null);
		if (animationRef.current) cancelAnimationFrame(animationRef.current);

		const scaleBy = 1.1;
		const stage = stageRef.current;
		const oldScale = stageConfig.scale;
		const pointer = stage.getPointerPosition();

		const mousePointTo = {
			x: (pointer.x - stageConfig.x) / oldScale,
			y: (pointer.y - stageConfig.y) / oldScale,
		};

		let newScale = e.evt.deltaY < 0 ? oldScale * scaleBy : oldScale / scaleBy;
		if (newScale < 0.1) newScale = 0.1;
		if (newScale > 10) newScale = 10;

		setStageConfig({
			scale: newScale,
			x: pointer.x - mousePointTo.x * newScale,
			y: pointer.y - mousePointTo.y * newScale,
		});
	};

	const updateCurrentLine = (updater) => {
		const prev = currentLineRef.current;
		const next = typeof updater === "function" ? updater(prev) : updater;
		if (next === prev) return;
		currentLineRef.current = next;
		setCurrentLine(next);
	};

	const getEraserRadius = () =>
		(6 + thickness * 1.2) / stageConfigRef.current.scale;

	const updateEraserRing = (pos) => {
		const ring = eraserRingRef.current;
		if (!ring) return;
		if (!pos) {
			if (ring.visible()) {
				ring.visible(false);
				ring.getLayer()?.batchDraw();
			}
			return;
		}
		ring.position({ x: pos.x, y: pos.y });
		ring.radius(getEraserRadius());
		ring.strokeWidth(1.5 / stageConfigRef.current.scale);
		if (!ring.visible()) ring.visible(true);
		ring.getLayer()?.batchDraw();
	};

	const applyErase = (session, circles) => {
		if (circles.length === 0) return;

		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		circles.forEach((c) => {
			if (c.x - c.r < minX) minX = c.x - c.r;
			if (c.y - c.r < minY) minY = c.y - c.r;
			if (c.x + c.r > maxX) maxX = c.x + c.r;
			if (c.y + c.r > maxY) maxY = c.y + c.r;
		});

		const updates = {};
		const linesPath = dbRef(database, `rooms/${roomId}/lines`);

		linesMapRef.current.forEach((line, id) => {
			if (line.tool === "shape" || line.tool === "eraser-pixel") return;
			if (!line.points || line.points.length < 2) return;

			const b = getLineBounds(line);
			if (b.x2 < minX || b.x1 > maxX || b.y2 < minY || b.y1 > maxY) return;

			const avgScale =
				(Math.abs(line.scaleX || 1) + Math.abs(line.scaleY || 1)) / 2 || 1;
			const t = line.thickness || 4;
			const strokeW = line.tool === "highlighter" ? t * 4 : t;

			// kółka gumki w układzie lokalnym linii; promień powiększony o pół grubości kreski,
			// żeby gumka zmazywała wszystko, czego wizualnie dotyka
			const local = circles.map((c) => {
				const p = worldToLocal(line, c.x, c.y);
				return { x: p.x, y: p.y, r: c.r / avgScale + strokeW / 2 };
			});

			const result = clipPolyline(line.points, local, strokeW * 0.5);
			if (!result) return;

			if (!session.created.has(id) && !session.before.has(id)) {
				session.before.set(id, line);
			}

			const pieces = result.pieces.map((p) => p.map(round2));

			if (pieces.length === 0) {
				updates[`lines/${id}`] = null;
				session.created.delete(id);
				return;
			}

			updates[`lines/${id}/points`] = pieces[0];

			if (pieces.length > 1) {
				const base = { ...line };
				delete base.id;
				for (let i = 1; i < pieces.length; i++) {
					const newKey = push(linesPath).key;
					updates[`lines/${newKey}`] = { ...base, points: pieces[i] };
					session.created.add(newKey);
				}
			}
		});

		if (Object.keys(updates).length > 0) {
			update(dbRef(database, `rooms/${roomId}`), updates).catch(() => {});
		}
	};

	const queueErase = (pos) => {
		const s = eraseSessionRef.current;
		if (!s) return;

		const r = getEraserRadius();
		const dx = pos.x - s.last.x;
		const dy = pos.y - s.last.y;
		const steps = Math.max(
			1,
			Math.ceil(Math.hypot(dx, dy) / Math.max(r * 0.5, 0.5)),
		);
		for (let i = 1; i <= steps; i++) {
			s.pending.push({
				x: s.last.x + (dx * i) / steps,
				y: s.last.y + (dy * i) / steps,
				r,
			});
		}
		s.last = pos;

		if (!eraseRafRef.current) {
			eraseRafRef.current = requestAnimationFrame(() => {
				eraseRafRef.current = 0;
				const cur = eraseSessionRef.current;
				if (cur && cur.pending.length > 0) {
					const batch = cur.pending;
					cur.pending = [];
					applyErase(cur, batch);
				}
			});
		}
	};

	const beginErase = (pos) => {
		eraseSessionRef.current = {
			before: new Map(),
			created: new Set(),
			pending: [],
			last: pos,
		};
		queueErase(pos);
	};

	const finishErase = () => {
		const s = eraseSessionRef.current;
		if (!s) return;
		eraseSessionRef.current = null;

		if (eraseRafRef.current) {
			cancelAnimationFrame(eraseRafRef.current);
			eraseRafRef.current = 0;
		}
		if (s.pending.length > 0) {
			const batch = s.pending;
			s.pending = [];
			applyErase(s, batch);
		}
		if (s.before.size > 0 || s.created.size > 0) {
			eraseUndoRef.current.push({
				ts: Date.now(),
				before: s.before,
				created: s.created,
			});
			if (eraseUndoRef.current.length > 30) eraseUndoRef.current.shift();
		}
	};

	const handleDragStart = (e, id) => {
		if (contextMenu) setContextMenu(null);
		let activeIds = selectedIds;
		if (!activeIds.includes(id)) {
			activeIds = [id];
			setSelectedIds(activeIds);
		}

		if (activeIds.length > 1 && transformerRef.current) {
			transformerRef.current.nodes([]);
		}

		const selectedSet = new Set(activeIds);
		const cached = [];

		if (stageRef.current) {
			stageRef.current.find(".board-item").forEach((node) => {
				const nodeId = node.id();
				if (nodeId && selectedSet.has(nodeId)) {
					cached.push({
						id: nodeId,
						node: node,
						startX: node.x(),
						startY: node.y(),
					});
				}
			});
		}

		dragNodesRef.current = cached;
	};

	const handleDragMove = (e, id) => {
		const leader = dragNodesRef.current.find((item) => item.id === id);
		if (!leader) return;
		const dx = e.target.x() - leader.startX;
		const dy = e.target.y() - leader.startY;

		for (let i = 0; i < dragNodesRef.current.length; i++) {
			const item = dragNodesRef.current[i];
			if (item.id !== id) {
				item.node.position({
					x: item.startX + dx,
					y: item.startY + dy,
				});
			}
		}
	};

	const handleDragEnd = (e, id) => {
		const updates = {};
		const restoredNodes = [];

		dragNodesRef.current.forEach((item) => {
			const selId = item.id;
			const node = item.node;
			restoredNodes.push(node);

			const kind = getKind(selId);
			const isLine = kind === "line";
			const isImg = kind === "image";
			const isText = kind === "text";

			if (isLine) {
				updates[`lines/${selId}/x`] = node.x();
				updates[`lines/${selId}/y`] = node.y();
			} else if (isImg) {
				updates[`images/${selId}/x`] = node.x();
				updates[`images/${selId}/y`] = node.y();
			} else if (isText) {
				updates[`texts/${selId}/x`] = node.x();
				updates[`texts/${selId}/y`] = node.y();
			}
		});

		dragNodesRef.current = [];

		if (
			tool === "select" &&
			transformerRef.current &&
			restoredNodes.length > 0
		) {
			transformerRef.current.nodes(restoredNodes);
			transformerRef.current.getLayer()?.batchDraw();
		}

		if (Object.keys(updates).length > 0) {
			update(dbRef(database, `rooms/${roomId}`), updates).catch(() => {});
		}
	};

	const handleTransformEnd = (e, id) => {
		const node = e.target;
		const updates = {};
		const kind = getKind(id);
		const isLine = kind === "line";
		const isImg = kind === "image";
		const isText = kind === "text";

		if (isLine) {
			const lineData = linesMapRef.current.get(id);
			let nextScaleX = node.scaleX();
			let nextScaleY = node.scaleY();

			if (lineData && lineData.tool === "shape") {
				nextScaleX = (lineData.scaleX || 1) * nextScaleX;
				nextScaleY = (lineData.scaleY || 1) * nextScaleY;
				node.scaleX(1);
				node.scaleY(1);
			}

			updates[`lines/${id}/x`] = node.x();
			updates[`lines/${id}/y`] = node.y();
			updates[`lines/${id}/scaleX`] = nextScaleX;
			updates[`lines/${id}/scaleY`] = nextScaleY;
			updates[`lines/${id}/rotation`] = node.rotation();
		} else if (isImg) {
			updates[`images/${id}/x`] = node.x();
			updates[`images/${id}/y`] = node.y();
			updates[`images/${id}/scaleX`] = node.scaleX();
			updates[`images/${id}/scaleY`] = node.scaleY();
			updates[`images/${id}/rotation`] = node.rotation();
		} else if (isText) {
			const newWidth = Math.max(30, (node.width() || 100) * node.scaleX());
			node.scaleX(1);
			node.scaleY(1);
			node.width(newWidth);

			updates[`texts/${id}/x`] = node.x();
			updates[`texts/${id}/y`] = node.y();
			updates[`texts/${id}/width`] = newWidth;
			updates[`texts/${id}/scaleX`] = 1;
			updates[`texts/${id}/scaleY`] = 1;
			updates[`texts/${id}/rotation`] = node.rotation();
		}

		if (Object.keys(updates).length > 0) {
			update(dbRef(database, `rooms/${roomId}`), updates).catch(() => {});
		}
	};

	const handleMouseDown = (e) => {
		isPanningMoved.current = false;
		if (contextMenu) setContextMenu(null);
		if (animationRef.current) cancelAnimationFrame(animationRef.current);

		const pos = getLogicalPosition(e.target.getStage());

		if (editingTextInfo) {
			const targetId = e.target.id();
			if (editingTextInfo.id && targetId === editingTextInfo.id) {
				const localX = pos.x - (editingTextInfo.x || 0);
				const localY = pos.y - (editingTextInfo.y || 0);
				const idx = getCharIndexAtPoint(
					editingTextInfo.text,
					editingTextInfo.width || 240,
					editingTextInfo.fontSize || 22,
					localX,
					localY,
				);
				setCaretIndex(idx);
				setCaretVisible(true);
				if (hiddenInputRef.current) {
					hiddenInputRef.current.focus();
					hiddenInputRef.current.setSelectionRange(idx, idx);
				}
				return;
			}
			commitText();
		}

		if (e.evt.button === 2 || e.evt.button === 1) {
			setIsPanning(true);
			lastPanPosition.current = {
				x: e.evt.clientX,
				y: e.evt.clientY,
				time: Date.now(),
			};
			velocity.current = { x: 0, y: 0, time: 0 };
			return;
		}

		const clickedOnTransformer =
			e.target.getParent()?.className === "Transformer";
		if (clickedOnTransformer) return;

		if (tool === "text") {
			const targetId = e.target.id();
			const clickedText = textsRef.current.find((t) => t.id === targetId);

			if (clickedText) {
				const localX = pos.x - (clickedText.x || 0);
				const localY = pos.y - (clickedText.y || 0);
				const idx = getCharIndexAtPoint(
					clickedText.text || "",
					clickedText.width || 240,
					clickedText.fontSize || 22,
					localX,
					localY,
				);
				startEditingText(
					{
						id: clickedText.id,
						x: clickedText.x || 0,
						y: clickedText.y || 0,
						width: clickedText.width || 240,
						text: clickedText.text || "",
						color: clickedText.color || color,
						fontSize: clickedText.fontSize || 22,
					},
					idx,
				);
				return;
			}

			isTextDrawing.current = true;
			textDragStart.current = pos;
			setTextDragBox({
				startX: pos.x,
				startY: pos.y,
				x: pos.x,
				y: pos.y,
				width: 0,
				height: 0,
			});
			return;
		}

		if (tool !== "select") {
			setSelectedIds([]);
		}

		if (tool === "select") {
			const clickedOnEmpty =
				e.target === e.target.getStage() || e.target === bgRectRef.current;

			if (clickedOnEmpty) {
				if (selectedIds.length > 0 && transformerRef.current) {
					const trRect = transformerRef.current.getClientRect();
					const ptr = e.target.getStage().getPointerPosition();
					if (
						trRect &&
						trRect.width > 0 &&
						ptr.x >= trRect.x &&
						ptr.x <= trRect.x + trRect.width &&
						ptr.y >= trRect.y &&
						ptr.y <= trRect.y + trRect.height
					) {
						e.cancelBubble = true;
						const firstNode = e.target.getStage().findOne("#" + selectedIds[0]);
						if (firstNode) {
							firstNode.startDrag();
						}
						return;
					}
				}

				const pos = getLogicalPosition(e.target.getStage());
				setSelectionBox({
					startX: pos.x,
					startY: pos.y,
					x: pos.x,
					y: pos.y,
					width: 0,
					height: 0,
				});
				setSelectedIds([]);
			} else {
				const id = e.target.id();
				if (id) {
					if (!e.evt.shiftKey && !selectedIds.includes(id)) {
						setSelectedIds([id]);
					} else if (e.evt.shiftKey) {
						if (selectedIds.includes(id)) {
							setSelectedIds(selectedIds.filter((selId) => selId !== id));
						} else {
							setSelectedIds([...selectedIds, id]);
						}
					}
				}
			}
			return;
		}

		if (tool === "eraser-object") return;

		if (tool === "eraser-pixel") {
			beginErase(pos);
			setIsDrawing(true);
			return;
		}

		if (!sessionCreatedAt) {
			const now = new Date().toISOString();
			set(dbRef(database, `rooms/${roomId}/sessionInfo/createdAt`), now);
			setSessionCreatedAt(now);
		}

		setIsDrawing(true);

		if (tool === "shape") {
			updateCurrentLine({
				tool: "shape",
				shapeType: shapeType,
				color: color,
				thickness: thickness,
				startX: pos.x,
				startY: pos.y,
				x: pos.x,
				y: pos.y,
				width: 0,
				height: 0,
			});
			setShowShapeMenu(false);
			return;
		}

		updateCurrentLine({
			tool,
			color,
			thickness,
			points: [pos.x, pos.y, pos.x, pos.y + 0.01],
		});
	};

	const handleMouseMove = (e) => {
		const stage = e.target.getStage();
		const logicalPos = getLogicalPosition(stage);

		const now = Date.now();
		if (now - lastCursorUpdate.current > 50 && currentUser) {
			const myCursorRef = dbRef(
				database,
				`rooms/${roomId}/cursors/${currentUser.uid}`,
			);
			set(myCursorRef, {
				x: logicalPos.x,
				y: logicalPos.y,
				name: myNameRef.current,
			}).catch(() => {});
			lastCursorUpdate.current = now;
		}

		if (tool === "eraser-pixel" && !isPanning) {
			updateEraserRing(logicalPos);
			if (eraseSessionRef.current) {
				queueErase(logicalPos);
				return;
			}
		}

		if (
			tool === "select" &&
			!isPanning &&
			!selectionBox &&
			selectedIds.length > 0 &&
			transformerRef.current
		) {
			const trRect = transformerRef.current.getClientRect();
			const ptr = stage.getPointerPosition();
			if (
				trRect &&
				trRect.width > 0 &&
				ptr.x >= trRect.x &&
				ptr.x <= trRect.x + trRect.width &&
				ptr.y >= trRect.y &&
				ptr.y <= trRect.y + trRect.height
			) {
				stage.container().style.cursor = "move";
			} else if (e.target === stage || e.target === bgRectRef.current) {
				stage.container().style.cursor = "default";
			}
		}

		if (isPanning) {
			isPanningMoved.current = true;
			const dt = now - lastPanPosition.current.time;

			if (dt > 0) {
				velocity.current = {
					x: (e.evt.clientX - lastPanPosition.current.x) / dt,
					y: (e.evt.clientY - lastPanPosition.current.y) / dt,
					time: now,
				};
			}

			lastPanPosition.current = {
				x: e.evt.clientX,
				y: e.evt.clientY,
				time: now,
			};

			setStageConfig((prev) => ({
				...prev,
				x: prev.x + e.evt.movementX,
				y: prev.y + e.evt.movementY,
			}));
			return;
		}

		if (tool === "text" && isTextDrawing.current && textDragStart.current) {
			const start = textDragStart.current;
			setTextDragBox({
				startX: start.x,
				startY: start.y,
				x: Math.min(start.x, logicalPos.x),
				y: Math.min(start.y, logicalPos.y),
				width: Math.abs(logicalPos.x - start.x),
				height: Math.abs(logicalPos.y - start.y),
			});
			return;
		}

		if (tool === "select" && selectionBox) {
			setSelectionBox((prev) => ({
				...prev,
				x: Math.min(prev.startX, logicalPos.x),
				y: Math.min(prev.startY, logicalPos.y),
				width: Math.abs(logicalPos.x - prev.startX),
				height: Math.abs(logicalPos.y - prev.startY),
			}));
			return;
		}

		if (
			!isDrawing ||
			tool === "eraser-object" ||
			tool === "select" ||
			tool === "text" ||
			!currentLineRef.current
		)
			return;

		if (currentLineRef.current.tool === "shape") {
			if (
				currentLineRef.current.shapeType === "line" ||
				currentLineRef.current.shapeType === "dashedLine"
			) {
				updateCurrentLine((prev) => ({
					...prev,
					width: logicalPos.x - prev.startX,
					height: logicalPos.y - prev.startY,
				}));
			} else {
				updateCurrentLine((prev) => ({
					...prev,
					x: Math.min(prev.startX, logicalPos.x),
					y: Math.min(prev.startY, logicalPos.y),
					width: Math.abs(logicalPos.x - prev.startX),
					height: Math.abs(logicalPos.y - prev.startY),
				}));
			}
			return;
		}

		updateCurrentLine((prev) => {
			const pts = prev.points;
			if (pts.length >= 2) {
				const lastX = pts[pts.length - 2];
				const lastY = pts[pts.length - 1];
				const dx = logicalPos.x - lastX;
				const dy = logicalPos.y - lastY;

				const distSq = dx * dx + dy * dy;
				const threshold = 25 / (stageConfig.scale * stageConfig.scale);

				if (distSq < threshold) {
					return prev;
				}
			}
			return {
				...prev,
				points: pts.concat([logicalPos.x, logicalPos.y]),
			};
		});
	};

	const handleMouseUp = () => {
		if (isPanning) {
			setIsPanning(false);

			const now = Date.now();
			if (now - velocity.current.time > 50) return;

			let vx = velocity.current.x * 16.6;
			let vy = velocity.current.y * 16.6;
			const friction = 0.92;

			const animateInertia = () => {
				vx *= friction;
				vy *= friction;

				if (Math.abs(vx) > 0.2 || Math.abs(vy) > 0.2) {
					setStageConfig((prev) => ({
						...prev,
						x: prev.x + vx,
						y: prev.y + vy,
					}));
					animationRef.current = requestAnimationFrame(animateInertia);
				}
			};

			if (Math.abs(vx) > 1 || Math.abs(vy) > 1) {
				animationRef.current = requestAnimationFrame(animateInertia);
			}
			return;
		}

		if (tool === "text" && isTextDrawing.current) {
			isTextDrawing.current = false;
			const start = textDragStart.current;
			textDragStart.current = null;

			const currentBox = textDragBox;
			setTextDragBox(null);

			let targetX = start ? start.x : 0;
			let targetY = start ? start.y : 0;
			let targetWidth = 240;

			if (currentBox && currentBox.width > 20) {
				targetX = currentBox.x;
				targetY = currentBox.y;
				targetWidth = Math.max(120, currentBox.width);
			}

			startEditingText(
				{
					id: null,
					x: targetX,
					y: targetY,
					width: targetWidth,
					text: "",
					color: color,
					fontSize: Math.max(18, thickness * 4),
				},
				0,
			);
			return;
		}

		if (tool === "select" && selectionBox) {
			const stage = stageRef.current;

			const boxRect = {
				x: selectionBox.x * stageConfig.scale + stageConfig.x,
				y: selectionBox.y * stageConfig.scale + stageConfig.y,
				width: selectionBox.width * stageConfig.scale,
				height: selectionBox.height * stageConfig.scale,
			};

			const items = stage.find(".board-item");
			const newSelected = [];

			items.forEach((item) => {
				const itemRect = item.getClientRect({ skipTransform: false });
				if (
					!(
						itemRect.x > boxRect.x + boxRect.width ||
						itemRect.x + itemRect.width < boxRect.x ||
						itemRect.y > boxRect.y + boxRect.height ||
						itemRect.y + itemRect.height < boxRect.y
					)
				) {
					newSelected.push(item.id());
				}
			});

			setSelectedIds(newSelected);
			setSelectionBox(null);
			return;
		}

		setIsDrawing(false);

		if (eraseSessionRef.current) {
			finishErase();
			return;
		}

		const finishedLine = currentLineRef.current;
		currentLineRef.current = null;
		if (!finishedLine) {
			setCurrentLine(null);
			return;
		}

		if (finishedLine && finishedLine.tool === "shape") {
			let finalShape = {
				...finishedLine,
				uid: currentUser.uid,
				timestamp: Date.now(),
				rotation: 0,
			};

			if (
				finalShape.shapeType === "line" ||
				finalShape.shapeType === "dashedLine"
			) {
				if (Math.abs(finalShape.width) < 5 && Math.abs(finalShape.height) < 5) {
					finalShape.width = 100;
					finalShape.height = 0;
				}
				finalShape.scaleX = 1;
				finalShape.scaleY = 1;
			} else {
				if (Math.abs(finalShape.width) < 5 && Math.abs(finalShape.height) < 5) {
					finalShape.x = finishedLine.startX - 50;
					finalShape.y = finishedLine.startY - 50;
					finalShape.scaleX = 1;
					finalShape.scaleY = 1;
				} else {
					finalShape.scaleX = finalShape.width / 100;
					finalShape.scaleY = finalShape.height / 100;
				}
				delete finalShape.width;
				delete finalShape.height;
			}

			delete finalShape.startX;
			delete finalShape.startY;

			push(dbRef(database, `rooms/${roomId}/lines`), finalShape).catch(
				() => {},
			);
			setCurrentLine(null);
			setTool("select");
			return;
		}

		if (finishedLine) {
			const linesDbRef = dbRef(database, `rooms/${roomId}/lines`);
			push(linesDbRef, {
				...finishedLine,
				uid: currentUser.uid,
				timestamp: Date.now(),
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
			}).catch(() => {});
			setCurrentLine(null);
		}
	};

	// --- Tablet: filtr wskaźników (palm rejection) ---
	const isPointerAllowed = (evt) => {
		if (evt.pointerType === "pen") {
			penDetectedRef.current = true;
			return true;
		}
		if (evt.pointerType === "touch") {
			if (penDetectedRef.current) return false; // jest rysik => palec/dłoń nie rysuje
			if (pinchRef.current || touchGestureLockRef.current) return false;
			if (!evt.isPrimary) return false; // drugi palec nigdy nie rysuje
		}
		return true; // mysz
	};

	const handlePointerDown = (e) => {
		const evt = e.evt;

		if (evt.pointerType === "pen") {
			// rysik dotknął ekranu: przerwij ewentualny panning dłonią/palcem
			oneFingerPanRef.current = null;
			pinchRef.current = null;
		}

		if (!isPointerAllowed(evt)) return;

		// inny wskaźnik już rysuje: ignoruj
		if (
			activePointerIdRef.current !== null &&
			activePointerIdRef.current !== evt.pointerId
		)
			return;

		activePointerIdRef.current = evt.pointerId;
		activePointerTypeRef.current = evt.pointerType;

		// rysik/palec wyjeżdża poza canvas: zdarzenia dalej trafiają do sceny
		try {
			evt.target?.setPointerCapture?.(evt.pointerId);
		} catch {
			/* niektóre przeglądarki rzucają, gdy wskaźnik już zniknął */
		}

		handleMouseDown(e);
	};

	const handlePointerMove = (e) => {
		const evt = e.evt;
		if (pinchRef.current) return;

		if (evt.pointerType === "touch") {
			// dotyk nie ma "hovera": liczy się tylko palec, który zaczął rysować
			if (activePointerIdRef.current !== evt.pointerId) return;
		} else if (
			activePointerIdRef.current !== null &&
			activePointerIdRef.current !== evt.pointerId
		) {
			return;
		}

		handleMouseMove(e);
	};

	const handlePointerUp = (e) => {
		const evt = e.evt;
		if (activePointerIdRef.current !== evt.pointerId) return;

		activePointerIdRef.current = null;
		activePointerTypeRef.current = null;
		try {
			evt.target?.releasePointerCapture?.(evt.pointerId);
		} catch {
			/* ignore */
		}

		handleMouseUp();
	};

	// Anuluje to, co zaczął pierwszy palec, zanim położono drugi
	const cancelActiveStroke = () => {
		activePointerIdRef.current = null;
		activePointerTypeRef.current = null;

		// gumka pikselowa zapisuje na bieżąco: domykamy sesję, żeby Ctrl+Z dalej działało
		if (eraseSessionRef.current) finishErase();

		currentLineRef.current = null;
		setCurrentLine(null);
		setIsDrawing(false);

		isTextDrawing.current = false;
		textDragStart.current = null;
		setTextDragBox(null);
		setSelectionBox(null);
		updateEraserRing(null);

		// zatrzymaj przeciąganie obiektów rozpoczęte pierwszym palcem
		stageRef.current?.find(".board-item").forEach((node) => {
			if (node.isDragging()) node.stopDrag();
		});
	};

	// --- Tablet: gesty dotykowe (pan + pinch-to-zoom) ---
	const getTouchPoint = (touch, rect) => ({
		x: touch.clientX - rect.left,
		y: touch.clientY - rect.top,
	});

	const getDistance = (p1, p2) => Math.hypot(p2.x - p1.x, p2.y - p1.y);

	const getCenter = (p1, p2) => ({
		x: (p1.x + p2.x) / 2,
		y: (p1.y + p2.y) / 2,
	});

	const handleTouchStart = (e) => {
		const touches = e.evt.touches;

		// rysik właśnie rysuje: dłoń na ekranie nic nie robi
		if (activePointerTypeRef.current === "pen") return;

		if (touches.length >= 2) {
			e.evt.preventDefault();
			cancelActiveStroke();
			touchGestureLockRef.current = true;
			oneFingerPanRef.current = null;
			if (animationRef.current) cancelAnimationFrame(animationRef.current);
			if (contextMenu) setContextMenu(null);

			const rect = stageRef.current.container().getBoundingClientRect();
			const p1 = getTouchPoint(touches[0], rect);
			const p2 = getTouchPoint(touches[1], rect);
			pinchRef.current = {
				lastCenter: getCenter(p1, p2),
				lastDist: getDistance(p1, p2),
			};
			return;
		}

		// tryb rysika: jeden palec przesuwa płótno
		if (touches.length === 1 && penDetectedRef.current) {
			if (animationRef.current) cancelAnimationFrame(animationRef.current);
			oneFingerPanRef.current = {
				x: touches[0].clientX,
				y: touches[0].clientY,
			};
		}
	};

	const handleTouchMove = (e) => {
		const touches = e.evt.touches;
		if (activePointerTypeRef.current === "pen") return;

		if (touches.length >= 2 && pinchRef.current) {
			e.evt.preventDefault();

			const rect = stageRef.current.container().getBoundingClientRect();
			const p1 = getTouchPoint(touches[0], rect);
			const p2 = getTouchPoint(touches[1], rect);
			const newCenter = getCenter(p1, p2);
			const newDist = getDistance(p1, p2);
			const { lastCenter, lastDist } = pinchRef.current;

			if (lastDist > 0) {
				setStageConfig((prev) => {
					let newScale = prev.scale * (newDist / lastDist);
					if (newScale < 0.1) newScale = 0.1;
					if (newScale > 10) newScale = 10;

					// punkt płótna pod poprzednim środkiem palców...
					const pointTo = {
						x: (lastCenter.x - prev.x) / prev.scale,
						y: (lastCenter.y - prev.y) / prev.scale,
					};
					// ...ląduje pod nowym środkiem => zoom + panning naraz
					return {
						scale: newScale,
						x: newCenter.x - pointTo.x * newScale,
						y: newCenter.y - pointTo.y * newScale,
					};
				});
			}

			pinchRef.current = { lastCenter: newCenter, lastDist: newDist };
			return;
		}

		if (touches.length === 1 && oneFingerPanRef.current) {
			e.evt.preventDefault();
			const last = oneFingerPanRef.current;
			const dx = touches[0].clientX - last.x;
			const dy = touches[0].clientY - last.y;
			oneFingerPanRef.current = {
				x: touches[0].clientX,
				y: touches[0].clientY,
			};
			setStageConfig((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
		}
	};

	const handleTouchEnd = (e) => {
		const touches = e.evt.touches;

		if (touches.length < 2) pinchRef.current = null;

		if (touches.length === 1 && penDetectedRef.current) {
			// po pinchu zostaje jeden palec: płynnie przejdź w panning
			oneFingerPanRef.current = {
				x: touches[0].clientX,
				y: touches[0].clientY,
			};
		}

		if (touches.length === 0) {
			pinchRef.current = null;
			oneFingerPanRef.current = null;
			touchGestureLockRef.current = false;
		}
	};

	useEffect(() => {
		const handleGlobalPointerUp = (ev) => {
			// Stage już obsłużył to zdarzenie (wyzerował activePointerIdRef)
			if (activePointerIdRef.current !== ev.pointerId) return;
			activePointerIdRef.current = null;
			activePointerTypeRef.current = null;
			if (isDrawing) handleMouseUp();
		};
		window.addEventListener("pointerup", handleGlobalPointerUp);
		window.addEventListener("pointercancel", handleGlobalPointerUp);
		return () => {
			window.removeEventListener("pointerup", handleGlobalPointerUp);
			window.removeEventListener("pointercancel", handleGlobalPointerUp);
		};
	}, [isDrawing, currentLine]);

	const handleMouseLeave = () => {
		updateEraserRing(null);
		if (currentUser) {
			const myCursorRef = dbRef(
				database,
				`rooms/${roomId}/cursors/${currentUser.uid}`,
			);
			remove(myCursorRef).catch(() => {});
		}
	};

	const handleContextMenu = (e) => {
		e.evt.preventDefault();
		if (isPanningMoved.current) {
			isPanningMoved.current = false;
			return;
		}

		const target = e.target;
		const isCanvas =
			target === target.getStage() || target === bgRectRef.current;
		const id = target.id();

		let currentSelection = selectedIds;

		if (!isCanvas && id && !selectedIds.includes(id)) {
			currentSelection = [id];
			setSelectedIds(currentSelection);
		}

		const hasClipboardData =
			internalClipboard.current.lines.length > 0 ||
			internalClipboard.current.images.length > 0 ||
			(internalClipboard.current.texts &&
				internalClipboard.current.texts.length > 0);

		const stagePos = getLogicalPosition(e.target.getStage());

		setContextMenu({
			x: e.evt.clientX,
			y: e.evt.clientY,
			logicalPos: stagePos,
			hasSelection: currentSelection.length > 0,
			hasClipboardData: hasClipboardData,
		});
	};

	// Cofnij ostatni ruch bieżącego użytkownika (Ctrl+Z oraz przycisk na pasku)
	const toggleFestiveMode = () => {
		if (!isTutor) return;
		set(dbRef(database, `rooms/${roomId}/settings/festive`), !festiveMode).catch(
			(err) => console.error("Błąd przełączania trybu świątecznego:", err),
		);
	};

	const handleInsertAxes = () => {
		const config = stageConfigRef.current;
		const size = AXES_SIZE;
		const x = (dimensions.width / 2 - config.x) / config.scale - size / 2;
		const y = (dimensions.height / 2 - config.y) / config.scale - size / 2;
		const newKey = push(dbRef(database, `rooms/${roomId}/images`)).key;
		set(dbRef(database, `rooms/${roomId}/images/${newKey}`), {
			url: makeAxesDataUrl(bgTheme),
			kind: "axes",
			x,
			y,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			width: size,
			height: size,
			uid: currentUser?.uid,
			timestamp: Date.now(),
		}).catch((err) => console.error("Błąd wstawiania układu:", err));
		setTool("select");
		setSelectedIds([newKey]);
	};

	const handleUndo = () => {
		if (!currentUser) return;
		const myLines = linesRef.current.filter((l) => l.uid === currentUser?.uid);
		const myImages = imagesRef.current.filter(
			(img) => img.uid === currentUser?.uid,
		);
		const myTexts = textsRef.current.filter((t) => t.uid === currentUser?.uid);

		const allMyItems = [
			...myLines.map((l) => ({ ...l, type: "line" })),
			...myImages.map((img) => ({ ...img, type: "image" })),
			...myTexts.map((t) => ({ ...t, type: "text" })),
		].filter((item) => item.timestamp);

		allMyItems.sort((a, b) => b.timestamp - a.timestamp);

		// cofnięcie gumki: przywróć oryginalne linie i usuń powstałe kawałki
		const lastErase = eraseUndoRef.current[eraseUndoRef.current.length - 1];
		if (
			lastErase &&
			(allMyItems.length === 0 || lastErase.ts >= allMyItems[0].timestamp)
		) {
			eraseUndoRef.current.pop();
			const undoUpdates = {};
			lastErase.created.forEach((createdId) => {
				undoUpdates[`lines/${createdId}`] = null;
			});
			lastErase.before.forEach((original, originalId) => {
				const restored = { ...original };
				delete restored.id;
				undoUpdates[`lines/${originalId}`] = restored;
			});
			update(dbRef(database, `rooms/${roomId}`), undoUpdates).catch(() => {});
			return;
		}

		if (allMyItems.length > 0) {
			const targetTimestamp = allMyItems[0].timestamp;
			const itemsToRemove = allMyItems.filter(
				(item) => item.timestamp === targetTimestamp,
			);

			itemsToRemove.forEach((item) => {
				if (item.type === "line") {
					remove(dbRef(database, `rooms/${roomId}/lines/${item.id}`));
				} else if (item.type === "image") {
					remove(dbRef(database, `rooms/${roomId}/images/${item.id}`));
				} else if (item.type === "text") {
					remove(dbRef(database, `rooms/${roomId}/texts/${item.id}`));
				}
			});
		}
	};

	const handleDeleteSelected = () => {
		const updates = {};
		selectedIds.forEach((id) => {
			const kind = getKind(id);
			if (kind === "line") updates[`lines/${id}`] = null;
			else if (kind === "image") updates[`images/${id}`] = null;
			else if (kind === "text") updates[`texts/${id}`] = null;
		});
		if (Object.keys(updates).length > 0) {
			update(dbRef(database, `rooms/${roomId}`), updates).catch(() => {});
		}
		setSelectedIds([]);
		setContextMenu(null);
	};

	const eraseLine = (id) => {
		const lineRef = dbRef(database, `rooms/${roomId}/lines/${id}`);
		remove(lineRef).catch(() => {});
	};

	const eraseText = (id) => {
		const textRef = dbRef(database, `rooms/${roomId}/texts/${id}`);
		remove(textRef).catch(() => {});
	};

	const handleClearBoard = () => {
		Swal.fire({
			title: "Czyszczenie tablicy",
			text: "To trwale usunie wszystkie rysunki, teksty i zrzuty z obecnego cyklu. Upewnij się, że masz zapisany zrzut.",
			icon: "warning",
			showCancelButton: true,
			confirmButtonText: "Wyczyść",
			cancelButtonText: "Anuluj",
		}).then((result) => {
			if (result.isConfirmed) {
				eraseUndoRef.current = [];
				remove(dbRef(database, `rooms/${roomId}/lines`));
				remove(dbRef(database, `rooms/${roomId}/images`));
				remove(dbRef(database, `rooms/${roomId}/texts`));
				remove(dbRef(database, `rooms/${roomId}/sessionInfo`));
				Swal.fire({
					toast: true,
					position: "top-end",
					icon: "success",
					title: "Tablica wyczyszczona",
					showConfirmButton: false,
					timer: 5000,
				});
			}
		});
	};

	const handleSaveScreenshot = async () => {
		const clickedAt = new Date().toISOString();
		if (!stageRef.current) return;
		setIsSaving(true);

		let hiddenNodes = [];
		let restoreView = null;

		try {
			const stage = stageRef.current;
			const bgRect = bgRectRef.current;

			const oldScaleX = stage.scaleX();
			const oldScaleY = stage.scaleY();
			const oldX = stage.x();
			const oldY = stage.y();
			const oldBgAttrs = {
				...bgRect.attrs,
				fill: bgRect.attrs.fill ?? null,
				fillPatternImage: bgRect.attrs.fillPatternImage ?? null,
			};
			const festiveLayer = stage.findOne(".festive-layer");
			if (festiveLayer) festiveLayer.visible(false);
			restoreView = () => {
				stage.scale({ x: oldScaleX, y: oldScaleY });
				stage.position({ x: oldX, y: oldY });
				bgRect.setAttrs(oldBgAttrs);
				if (festiveLayer) festiveLayer.visible(true);
			};

			stage.scale({ x: 1, y: 1 });
			stage.position({ x: 0, y: 0 });
			stage.draw();

			let minX = Infinity,
				minY = Infinity,
				maxX = -Infinity,
				maxY = -Infinity;

			const items = stage.find(".board-item");
			hiddenNodes = [...items, ...stage.find(".legacy-eraser")].filter(
				(n) => !n.visible(),
			);
			hiddenNodes.forEach((n) => n.visible(true));

			items.forEach((item) => {
				const rect = item.getClientRect({ skipTransform: false });
				if (rect.width > 0 && rect.height > 0) {
					if (rect.x < minX) minX = rect.x;
					if (rect.y < minY) minY = rect.y;
					if (rect.x + rect.width > maxX) maxX = rect.x + rect.width;
					if (rect.y + rect.height > maxY) maxY = rect.y + rect.height;
				}
			});

			if (minX === Infinity) {
				minX = 0;
				minY = 0;
				maxX = window.innerWidth;
				maxY = window.innerHeight;
			}

			const padding = 70;
			minX -= padding;
			minY -= padding;
			maxX += padding;
			maxY += padding;
			const bWidth = maxX - minX;
			const bHeight = maxY - minY;

			bgRect.setAttrs({
				x: minX,
				y: minY,
				width: bWidth,
				height: bHeight,
				fillPatternOffsetX: minX,
				fillPatternOffsetY: minY,
				fillPatternImage: showGrid ? gridPatternSolid : null,
				fill: showGrid ? null : bgTheme === "dark" ? "#0d1320" : "#f8fafc",
			});

			stage.draw();

			const dataUrl = stage.toDataURL({
				x: minX,
				y: minY,
				width: bWidth,
				height: bHeight,
				pixelRatio: 2,
			});

			// mała miniatura do galerii (ten sam kadr, ~640 px szerokości)
			let thumbCanvas = null;
			try {
				thumbCanvas = stage.toCanvas({
					x: minX,
					y: minY,
					width: bWidth,
					height: bHeight,
					pixelRatio: Math.min(2, THUMB_MAX_WIDTH / bWidth),
				});
			} catch (thumbErr) {
				console.warn("Nie udało się przygotować miniatury:", thumbErr);
			}

			hiddenNodes.forEach((n) => n.visible(false));
			hiddenNodes = [];
			stage.scale({ x: oldScaleX, y: oldScaleY });
			stage.position({ x: oldX, y: oldY });
			bgRect.setAttrs(oldBgAttrs);
			if (festiveLayer) festiveLayer.visible(true);
			stage.draw();

			const timestamp = Date.now();
			const imageRef = storageRef(
				storage,
				`rooms/${roomId}/screenshots/board_${timestamp}.png`,
			);
			const thumbPromise = thumbCanvas
				? encodeThumb(thumbCanvas)
						.then((blob) =>
							blob
								? uploadThumb(roomId, `board_${timestamp}_thumb`, blob)
								: null,
						)
						.catch((thumbErr) => {
							console.warn("Nie udało się zapisać miniatury:", thumbErr);
							return null;
						})
				: Promise.resolve(null);
			await uploadString(imageRef, dataUrl, "data_url", {
				cacheControl: LONG_CACHE,
			});
			const downloadUrl = await getDownloadURL(imageRef);
			const thumbUrl = await thumbPromise;

			const screenshotsDbRef = dbRef(database, `rooms/${roomId}/screenshots`);

			await push(screenshotsDbRef, {
				url: downloadUrl,
				...(thumbUrl ? { thumbUrl } : {}),
				createdAt: clickedAt,
			});

			Swal.fire({
				toast: true,
				position: "top-end",
				icon: "success",
				title: "Zapisano zrzut tablicy!",
				showConfirmButton: false,
				timer: 5000,
			});
		} catch (error) {
			Swal.fire({
				toast: true,
				position: "top-end",
				icon: "error",
				title: "Błąd generowania zrzutu",
				showConfirmButton: false,
				timer: 5000,
			});
		} finally {
			hiddenNodes.forEach((n) => n.visible(false));
			if (restoreView) restoreView();
			stageRef.current?.batchDraw();
			setIsSaving(false);
		}
	};

	const onTextDblClick = (e, t) => {
		e.cancelBubble = true;
		const pos = getLogicalPosition(e.target.getStage());
		const idx = getCharIndexAtPoint(
			t.text || "",
			t.width || 240,
			t.fontSize || 22,
			pos.x - (t.x || 0),
			pos.y - (t.y || 0),
		);
		startEditingText(
			{
				id: t.id,
				x: t.x || 0,
				y: t.y || 0,
				width: t.width || 240,
				text: t.text || "",
				color: t.color || color,
				fontSize: t.fontSize || 22,
			},
			idx,
		);
	};

	const onTextDblTap = (e, t) => {
		if (e) e.cancelBubble = true;
		startEditingText(
			{
				id: t.id,
				x: t.x || 0,
				y: t.y || 0,
				width: t.width || 240,
				text: t.text || "",
				color: t.color || color,
				fontSize: t.fontSize || 22,
			},
			(t.text || "").length,
		);
	};

	handlersRef.current = {
		handleDragStart,
		handleDragMove,
		handleDragEnd,
		handleTransformEnd,
		eraseLine,
		eraseText,
		onTextDblClick,
		onTextDblTap,
		canErase: (evt) => evt.pointerType !== "touch" || !penDetectedRef.current,
	};

	const itemHandlers = useMemo(
		() => ({
			onDragStart: (e, id) => handlersRef.current.handleDragStart(e, id),
			onDragMove: (e, id) => handlersRef.current.handleDragMove(e, id),
			onDragEnd: (e, id) => handlersRef.current.handleDragEnd(e, id),
			onTransformEnd: (e, id) => handlersRef.current.handleTransformEnd(e, id),
			eraseLine: (id) => handlersRef.current.eraseLine(id),
			eraseText: (id) => handlersRef.current.eraseText(id),
			onTextDblClick: (e, t) => handlersRef.current.onTextDblClick(e, t),
			onTextDblTap: (e, t) => handlersRef.current.onTextDblTap(e, t),
			canErase: (evt) => handlersRef.current.canErase(evt),
		}),
		[],
	);

	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
	const soloSelectedId = selectedIds.length === 1 ? selectedIds[0] : null;

	const viewRect = useMemo(() => {
		const s = stageConfig.scale;
		const w = dimensions.width / s;
		const h = dimensions.height / s;
		const left = -stageConfig.x / s;
		const top = -stageConfig.y / s;
		return {
			x1: left - w * 0.25,
			y1: top - h * 0.25,
			x2: left + w * 1.25,
			y2: top + h * 1.25,
		};
	}, [stageConfig, dimensions]);

	return (
		<div
			ref={containerRef}
			className={`room-container ${bgTheme === "dark" ? "room-bg-dark" : "room-bg-light"}`}
			style={{ backgroundColor: bgTheme === "dark" ? "#090e18" : "#f8fafc" }}
			tabIndex={0}
		>
			<aside
				className={`room-toolbar left-toolbar theme-${bgTheme}`}
			>
				<div className="toolbar-section">
					<button
						className="btn-leave"
						onClick={() => navigate("/dashboard")}
						title="Wróć do panelu (bez usuwania tablicy)"
					>
						⏴ Wróć
					</button>
				</div>

				<div className="toolbar-section tools-grid">
					<button
						className={`tool-icon-btn ${tool === "select" ? "active" : ""}`}
						onClick={() => setTool("select")}
						data-label="Wybierz i przesuwaj"
						aria-label="Wybierz i przesuwaj"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${tool === "pen" ? "active" : ""}`}
						onClick={() => setTool("pen")}
						data-label="Ołówek"
						aria-label="Ołówek"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M12 20h9" />
							<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${tool === "highlighter" ? "active" : ""}`}
						onClick={() => setTool("highlighter")}
						data-label="Flamaster (Podkreślacz)"
						aria-label="Flamaster (Podkreślacz)"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M9 11l-6 6v3h9l3-3" />
							<path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${tool === "shape" ? "active" : ""}`}
						onClick={() => setShowShapeMenu(!showShapeMenu)}
						data-label="Figury geometryczne 2D i 3D"
						aria-label="Figury geometryczne 2D i 3D"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${tool === "eraser-pixel" ? "active" : ""}`}
						onClick={() => setTool("eraser-pixel")}
						data-label="Gumka (Ślad)"
						aria-label="Gumka (Ślad)"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M20 20H7L3 16c-.5-.5-.5-1.5 0-2l10-10c.5-.5 1.5-.5 2 0l5 5c.5.5.5 1.5 0 2L11 20" />
							<path d="M16 15l-6 6" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${tool === "eraser-object" ? "active" : ""}`}
						onClick={() => setTool("eraser-object")}
						data-label="Gumka (Cały Obiekt)"
						aria-label="Gumka (Cały Obiekt)"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M3 6h18" />
							<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
							<line x1="10" y1="11" x2="10" y2="17" />
							<line x1="14" y1="11" x2="14" y2="17" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${tool === "text" ? "active" : ""}`}
						onClick={() => setTool("text")}
						data-label="Tekst "
						aria-label="Tekst "
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<polyline points="4 7 4 4 20 4 20 7" />
							<line x1="9" y1="20" x2="15" y2="20" />
							<line x1="12" y1="4" x2="12" y2="20" />
						</svg>
					</button>
					<button
						className="tool-icon-btn"
						onClick={handleInsertAxes}
						data-label="Układ współrzędnych (±10)"
						aria-label="Układ współrzędnych (±10)"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M12 3v18" />
							<path d="M3 12h18" />
							<path d="M12 3l-2.5 2.5M12 3l2.5 2.5" />
							<path d="M21 12l-2.5-2.5M21 12l-2.5 2.5" />
							<path d="M7 11v2M17 11v2M11 7h2M11 17h2" />
						</svg>
					</button>
					<button
						className="tool-icon-btn"
						onClick={handleUndo}
						data-label="Cofnij (Ctrl+Z)"
						aria-label="Cofnij (Ctrl+Z)"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M9 14L4 9l5-5" />
							<path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
						</svg>
					</button>
					<button
						className={`tool-icon-btn ${selectedIds.length === 0 ? "disabled-ui" : ""}`}
						onClick={handleDeleteSelected}
						disabled={selectedIds.length === 0}
						data-label="Usuń zaznaczone (Delete)"
						aria-label="Usuń zaznaczone (Delete)"
					>
						<svg
							width="22"
							height="22"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<polyline points="3 6 5 6 21 6" />
							<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
							<path d="M10 11v6" />
							<path d="M14 11v6" />
							<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
						</svg>
					</button>
				</div>

				<div
					className={`toolbar-section ${
						!editingTextInfo &&
						tool !== "pen" &&
						tool !== "highlighter" &&
						tool !== "shape" &&
						tool !== "text"
							? "disabled-ui"
							: ""
					}`}
					onMouseDown={(e) => {
						if (editingTextInfo) e.preventDefault();
					}}
				>
					<div className="color-grid">
						{colors.map((c) => (
							<div
								key={c}
								className={`color-swatch ${color === c ? "active" : ""}`}
								style={{ backgroundColor: c }}
								onClick={() => handleColorClick(c)}
								role="button"
								data-label={COLOR_NAMES[c] || c}
								aria-label={COLOR_NAMES[c] || c}
							/>
						))}
					</div>
				</div>

				<div
					className={`toolbar-section ${
						tool === "eraser-object" ||
						(tool === "select" && selectedIds.length === 0 && !editingTextInfo)
							? "disabled-ui"
							: ""
					}`}
					onMouseDown={(e) => {
						if (editingTextInfo) e.preventDefault();
					}}
				>
					<div className="thickness-picker">
						<span className="tool-label">Grubość</span>
						<input
							type="range"
							min="2"
							max="40"
							value={thickness}
							onChange={handleThicknessChange}
							className="vertical-slider"
						/>
					</div>
				</div>

				<div className="toolbar-section">
					<span className="tool-label">Tło</span>
					<div
						style={{
							display: "grid",
							gridTemplateColumns: "repeat(2, 1fr)",
							gap: "10px",
							width: "100%",
							padding: "0 6px",
						}}
					>
						<button
							className={`tool-icon-btn ${bgTheme === "dark" ? "active" : ""}`}
							onClick={() => setBgTheme("dark")}
							data-label="Ciemne tło"
							aria-label="Ciemne tło"
						>
							<svg
								width="18"
								height="18"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="2"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
							</svg>
						</button>
						<button
							className={`tool-icon-btn ${bgTheme === "light" ? "active" : ""}`}
							onClick={() => setBgTheme("light")}
							data-label="Jasne tło"
							aria-label="Jasne tło"
						>
							<svg
								width="18"
								height="18"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="2"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<circle cx="12" cy="12" r="5"></circle>
								<line x1="12" y1="1" x2="12" y2="3"></line>
								<line x1="12" y1="21" x2="12" y2="23"></line>
								<line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
								<line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
								<line x1="1" y1="12" x2="3" y2="12"></line>
								<line x1="21" y1="12" x2="23" y2="12"></line>
								<line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
								<line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
							</svg>
						</button>
					</div>
				</div>

				{isTutor && (
					<div className="toolbar-section no-border">
						<button
							className="btn-save"
							onClick={handleSaveScreenshot}
							disabled={isSaving}
							title="Generuje zrzut ekranu całego materiału, ale nie usuwa tablicy"
						>
							{isSaving ? "⏳" : "Zrób Zrzut"}
						</button>
						<button
							className="btn-clear"
							onClick={handleClearBoard}
							title="Usuwa bieżący materiał, robiąc miejsce na nowy tydzień"
						>
							Wyczyść
						</button>
					</div>
				)}
			</aside>

			{showShapeMenu && (
				<div className={`shapes-flyout-container theme-${bgTheme}`}>
					<div className="shapes-panel-grid">
						{Object.keys(SHAPE_PATHS).map((key) => (
							<button
								key={key}
								className={`shape-select-btn ${shapeType === key && tool === "shape" ? "active" : ""}`}
								onClick={() => {
									setShapeType(key);
									setTool("shape");
								}}
								title={SHAPE_LABELS[key] || key}
								aria-label={SHAPE_LABELS[key] || key}
								data-label={SHAPE_LABELS[key] || key}
							>
								<svg
									width="32"
									height="32"
									viewBox="0 0 100 100"
									stroke="currentColor"
									strokeWidth="6"
									strokeLinejoin="round"
									fill="none"
								>
									<path
										d={SHAPE_PATHS[key]}
										strokeDasharray={key === "dashedLine" ? "15,15" : "none"}
									/>
								</svg>
							</button>
						))}
					</div>
				</div>
			)}

			<div className={`canvas-wrapper ${isPanning ? "panning" : ""}`}>
				<textarea
					ref={hiddenInputRef}
					className="hidden-text-input"
					aria-hidden="true"
					tabIndex={-1}
					value={editingTextInfo ? editingTextInfo.text : ""}
					onChange={(e) => {
						if (!editingTextInfo) return;
						const val = e.target.value;
						const pos = e.target.selectionStart ?? val.length;
						setEditingTextInfo((prev) =>
							prev ? { ...prev, text: val } : null,
						);
						setCaretIndex(pos);
					}}
					onSelect={(e) => {
						if (!editingTextInfo) return;
						setCaretIndex(e.target.selectionStart ?? 0);
					}}
					onKeyUp={(e) => {
						if (!editingTextInfo) return;
						setCaretIndex(e.target.selectionStart ?? 0);
					}}
					onKeyDown={(e) => {
						if (!editingTextInfo) return;
						e.stopPropagation();
						if (
							e.key === "Escape" ||
							(e.key === "Enter" && (e.ctrlKey || e.metaKey))
						) {
							e.preventDefault();
							commitText();
						}
					}}
					onBlur={() => {
						if (editingTextInfo) {
							commitText();
						}
					}}
				/>

				{festiveMode && <FestiveGarland />}

				{isTutor && (
					<button
						className={`tool-icon-btn festive-fab theme-${bgTheme} ${festiveMode ? "active" : ""}`}
						onClick={toggleFestiveMode}
						data-label={
							festiveMode
								? "Wyłącz tryb świąteczny (u wszystkich)"
								: "Tryb świąteczny: śnieg i lampki (u wszystkich)"
						}
						aria-label="Tryb świąteczny"
						aria-pressed={festiveMode}
					>
						<svg
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M12 2v20" />
							<path d="M3.3 7l17.4 10" />
							<path d="M3.3 17L20.7 7" />
							<path d="M9.5 3.5L12 6l2.5-2.5" />
							<path d="M9.5 20.5L12 18l2.5 2.5" />
						</svg>
					</button>
				)}

				<div className="remote-cursors-overlay">
					{Object.entries(cursors).map(([uid, cursorData]) => {
						if (uid === currentUser?.uid) return null;
						const screenX = cursorData.x * stageConfig.scale + stageConfig.x;
						const screenY = cursorData.y * stageConfig.scale + stageConfig.y;

						const getCursorColor = (userId) => {
							const palettes = [
								{
									bg: "#e0f2fe",
									border: "#0284c7",
									text: "#0369a1",
									cursor: "#0ea5e9",
								},
								{
									bg: "#fce7f3",
									border: "#db2777",
									text: "#be185d",
									cursor: "#ec4899",
								},
								{
									bg: "#dcfce7",
									border: "#16a34a",
									text: "#15803d",
									cursor: "#22c55e",
								},
								{
									bg: "#fef3c7",
									border: "#d97706",
									text: "#b45309",
									cursor: "#f59e0b",
								},
								{
									bg: "#f3e8ff",
									border: "#9333ea",
									text: "#7e22ce",
									cursor: "#a855f7",
								},
							];
							let hash = 0;
							for (let i = 0; i < userId.length; i++) {
								hash = userId.charCodeAt(i) + ((hash << 5) - hash);
							}
							return palettes[Math.abs(hash) % palettes.length];
						};

						const palette = getCursorColor(uid);

						return (
							<div
								key={uid}
								className="remote-cursor"
								style={{ transform: `translate(${screenX}px, ${screenY}px)` }}
							>
								<svg
									width="24"
									height="24"
									viewBox="0 0 24 24"
									fill={palette.cursor}
									xmlns="http://www.w3.org/2000/svg"
								>
									<path
										d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.42c.45 0 .67-.54.35-.85L5.5 3.21z"
										stroke="#ffffff"
										strokeWidth="1.5"
										strokeLinejoin="round"
									/>
								</svg>
								<div
									className="remote-cursor-label"
									style={{
										backgroundColor: palette.bg,
										borderColor: palette.border,
										color: palette.text,
									}}
								>
									{cursorData.name || "Uczeń"}
								</div>
							</div>
						);
					})}
				</div>

				{contextMenu && (
					<div
						className={`context-menu theme-${bgTheme}`}
						style={{ top: contextMenu.y, left: contextMenu.x }}
					>
						{contextMenu.hasSelection && (
							<>
								<button onClick={handleCopy} style={{ color: "var(--cyan)" }}>
									Kopiuj
								</button>
								<button onClick={handleDeleteSelected}>Usuń</button>
							</>
						)}
						{contextMenu.hasClipboardData && (
							<button
								onClick={() => handleInternalPaste(contextMenu.logicalPos)}
								style={{ color: "var(--cyan)" }}
							>
								Wklej
							</button>
						)}
						{!contextMenu.hasSelection && !contextMenu.hasClipboardData && (
							<span className="context-menu-empty">Brak akcji</span>
						)}
					</div>
				)}

				<Stage
					ref={stageRef}
					width={dimensions.width}
					height={dimensions.height}
					scaleX={stageConfig.scale}
					scaleY={stageConfig.scale}
					x={stageConfig.x}
					y={stageConfig.y}
					onWheel={handleWheel}
					onPointerDown={handlePointerDown}
					onPointerMove={handlePointerMove}
					onPointerUp={handlePointerUp}
					onPointerCancel={handlePointerUp}
					onMouseLeave={handleMouseLeave}
					onTouchStart={handleTouchStart}
					onTouchMove={handleTouchMove}
					onTouchEnd={handleTouchEnd}
					onContextMenu={handleContextMenu}
				>
					<Layer>
						<Rect
							ref={bgRectRef}
							x={-stageConfig.x / stageConfig.scale}
							y={-stageConfig.y / stageConfig.scale}
							width={dimensions.width / stageConfig.scale}
							height={dimensions.height / stageConfig.scale}
							fillPatternImage={showGrid ? gridPattern : null}
							fill={
								!showGrid ? (bgTheme === "dark" ? null : "#f8fafc") : null
							}
							fillPatternOffsetX={-stageConfig.x / stageConfig.scale}
							fillPatternOffsetY={-stageConfig.y / stageConfig.scale}
						/>
					</Layer>

					{festiveMode && (
						<FestiveSnowLayer
							width={dimensions.width}
							height={dimensions.height}
							theme={bgTheme}
							stageX={stageConfig.x}
							stageY={stageConfig.y}
							scale={stageConfig.scale}
						/>
					)}

					{/* WARSTWA 1: obrazy i teksty (gumka ich nie rusza) */}
					<Layer
						listening={
							tool === "select" || tool === "text" || tool === "eraser-object"
						}
					>
						{placeholders.flatMap((p) => [
							<Rect
								key={`${p.id}_bg`}
								x={p.x}
								y={p.y}
								width={p.width}
								height={p.height}
								fill={
									bgTheme === "dark"
										? "rgba(255, 255, 255, 0.05)"
										: "rgba(0, 0, 0, 0.05)"
								}
								stroke={
									bgTheme === "dark"
										? "rgba(255, 255, 255, 0.2)"
										: "rgba(0, 0, 0, 0.2)"
								}
								strokeWidth={2}
								dash={[8, 8]}
								listening={false}
							/>,
							<KonvaText
								key={`${p.id}_txt`}
								x={p.x}
								y={p.y}
								width={p.width}
								height={p.height}
								text="Wklejanie..."
								align="center"
								verticalAlign="middle"
								fill={
									bgTheme === "dark"
										? "rgba(255, 255, 255, 0.4)"
										: "rgba(0, 0, 0, 0.4)"
								}
								fontSize={Math.max(14, p.width * 0.08)}
								fontFamily="system-ui, -apple-system, sans-serif"
								listening={false}
							/>,
						])}

						{images.map((img) => (
							<URLImage
								key={img.id}
								id={img.id}
								src={img.url}
								x={img.x}
								y={img.y}
								scaleX={img.scaleX || 1}
								scaleY={img.scaleY || 1}
								rotation={img.rotation || 0}
								width={img.width}
								height={img.height}
								isDraggable={tool === "select"}
								listening={tool === "select"}
								onDragStart={itemHandlers.onDragStart}
								onDragMove={itemHandlers.onDragMove}
								onDragEnd={itemHandlers.onDragEnd}
								onTransformEnd={itemHandlers.onTransformEnd}
								isSelected={selectedSet.has(img.id)}
								visible={
									selectedSet.has(img.id) ||
									boundsIntersect(getImageBounds(img), viewRect)
								}
							/>
						))}

						{texts.map((t) => (
							<BoardText
								key={t.id}
								t={t}
								editing={
									editingTextInfo && editingTextInfo.id === t.id
										? editingTextInfo
										: null
								}
								fallbackColor={color}
								tool={tool}
								glow={t.id === soloSelectedId}
								handlers={itemHandlers}
							/>
						))}

						{editingTextInfo && !editingTextInfo.id && (
							<KonvaText
								text={editingTextInfo.text}
								x={editingTextInfo.x}
								y={editingTextInfo.y}
								width={editingTextInfo.width}
								wrap="word"
								lineHeight={TEXT_LINE_HEIGHT}
								fontSize={editingTextInfo.fontSize || 22}
								fontFamily="system-ui, -apple-system, sans-serif"
								fontStyle="bold"
								fill={editingTextInfo.color || color}
								listening={false}
							/>
						)}
					</Layer>

					{/* WARSTWA 2: rysunek (kreski i figury) – tylko tu działa gumka */}
					<Layer listening={tool === "select" || tool === "eraser-object"}>
						{lines.map((line) => (
							<InkItem
								key={line.id}
								line={line}
								interactive={tool === "select"}
								erasable={tool === "eraser-object"}
								glow={line.id === soloSelectedId}
								visible={
									selectedSet.has(line.id) ||
									boundsIntersect(getLineBounds(line), viewRect)
								}
								handlers={itemHandlers}
							/>
						))}
					</Layer>

					{/* WARSTWA 3: szkic rysowany w tej chwili – przerysowuje się tylko ta mała warstwa */}
					<Layer listening={false}>
						{currentLine &&
							currentLine.tool === "shape" &&
							(currentLine.shapeType === "line" ||
							currentLine.shapeType === "dashedLine" ? (
								<Line
									x={currentLine.x}
									y={currentLine.y}
									points={[0, 0, currentLine.width, currentLine.height]}
									stroke={currentLine.color}
									strokeWidth={currentLine.thickness}
									dash={
										currentLine.shapeType === "dashedLine"
											? dashFor(currentLine.thickness || 4)
											: undefined
									}
									lineCap={
										currentLine.shapeType === "dashedLine" ? "butt" : "round"
									}
									listening={false}
								/>
							) : (
								<Path
									x={currentLine.x}
									y={currentLine.y}
									data={scalePathData(
										SHAPE_PATHS[currentLine.shapeType] || SHAPE_PATHS.square,
										currentLine.width === 0 ? 0.01 : currentLine.width / 100,
										currentLine.height === 0 ? 0.01 : currentLine.height / 100,
									)}
									stroke={currentLine.color}
									strokeWidth={currentLine.thickness}
									lineCap="round"
									lineJoin="round"
									listening={false}
								/>
							))}

						{currentLine && currentLine.tool !== "shape" && (
							<Line
								points={currentLine.points || []}
								stroke={currentLine.color}
								strokeWidth={
									currentLine.tool === "highlighter"
										? (currentLine.thickness || 4) * 4
										: currentLine.thickness || 4
								}
								opacity={currentLine.tool === "highlighter" ? 0.4 : 1}
								tension={0.5}
								lineCap="round"
								lineJoin="round"
								listening={false}
							/>
						)}
					</Layer>

					{/* WARSTWA 4: nakładki (zaznaczenie, kursor tekstu, gumka, transformer) */}
					<Layer>
						{editingTextInfo && caretVisible && (
							<Line
								points={[
									editingTextInfo.x + caretCoords.x,
									editingTextInfo.y + caretCoords.y,
									editingTextInfo.x + caretCoords.x,
									editingTextInfo.y + caretCoords.y + caretCoords.height,
								]}
								stroke={editingTextInfo.color || color}
								strokeWidth={Math.max(
									2,
									(editingTextInfo.fontSize || 22) * 0.08,
								)}
								lineCap="round"
								listening={false}
							/>
						)}

						{textDragBox && (
							<Rect
								x={textDragBox.x}
								y={textDragBox.y}
								width={textDragBox.width}
								height={textDragBox.height}
								fill="rgba(0, 229, 255, 0.12)"
								stroke="#00e5ff"
								strokeWidth={1.5 / stageConfig.scale}
								dash={[6 / stageConfig.scale, 4 / stageConfig.scale]}
								listening={false}
							/>
						)}

						{selectionBox && (
							<Rect
								x={selectionBox.x}
								y={selectionBox.y}
								width={selectionBox.width}
								height={selectionBox.height}
								fill="rgba(0, 229, 255, 0.2)"
								stroke="#00e5ff"
								strokeWidth={1 / stageConfig.scale}
								dash={[4 / stageConfig.scale, 4 / stageConfig.scale]}
								listening={false}
							/>
						)}

						<Circle
							ref={eraserRingRef}
							radius={10}
							visible={false}
							listening={false}
							stroke={
								bgTheme === "dark"
									? "rgba(255, 255, 255, 0.85)"
									: "rgba(15, 23, 42, 0.85)"
							}
							fill={
								bgTheme === "dark"
									? "rgba(255, 255, 255, 0.08)"
									: "rgba(15, 23, 42, 0.06)"
							}
							strokeWidth={1.5}
						/>

						{tool === "select" && !editingTextInfo && (
							<Transformer
								ref={transformerRef}
								enabledAnchors={
									selectedIds.length > 0 &&
									selectedIds.every((id) => textsMapRef.current.has(id))
										? ["middle-left", "middle-right"]
										: [
												"top-left",
												"top-center",
												"top-right",
												"middle-right",
												"middle-left",
												"bottom-left",
												"bottom-center",
												"bottom-right",
											]
								}
								boundBoxFunc={(oldBox, newBox) => {
									if (newBox.width < 5 || newBox.height < 5) {
										return oldBox;
									}
									return newBox;
								}}
								borderStroke="#00e5ff"
								anchorStroke="#00e5ff"
								anchorFill="#0d1320"
								anchorSize={8}
							/>
						)}
					</Layer>
				</Stage>
			</div>
		</div>
	);
};

export default Room;
