import "./LoadingScreen.css";

const LoadingScreen = ({ text = "Ładowanie…" }) => (
	<div className="app-loading" role="status" aria-live="polite">
		<span className="app-loading-spinner" aria-hidden="true"></span>
		<span className="app-loading-text">{text}</span>
	</div>
);

export default LoadingScreen;
