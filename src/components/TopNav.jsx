import "./TopNav.css";

// Przyciski do dcmath.edu.pl w prawym górnym rogu logowania i rejestracji
const TopNav = () => (
	<div className="dcm-topnav">
		<a href="https://dcmath.edu.pl/arkusze" className="dcm-btn dcm-btn-sheets">
			<svg
				width="18"
				height="18"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
			>
				<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
				<polyline points="14 2 14 8 20 8" />
			</svg>
			Arkusze CKE
		</a>
		<a href="https://dcmath.edu.pl/" className="dcm-btn dcm-btn-sheets">
			<svg
				width="18"
				height="18"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
			>
				<path d="M3 10.5 12 3l9 7.5" />
				<path d="M5 9.5V21h14V9.5" />
			</svg>
			Strona główna
		</a>
	</div>
);

export default TopNav;
