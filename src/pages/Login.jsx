import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { ref, get, set, update } from "firebase/database";
import { auth, database } from "../firebase";
import "./Login.css";
import Swal from "sweetalert2";

const Login = () => {
	const navigate = useNavigate();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [isLoading, setIsLoading] = useState(false);

	const handleLogin = async (e) => {
		e.preventDefault();
		setError("");
		setIsLoading(true);

		try {
			const userCredential = await signInWithEmailAndPassword(
				auth,
				email,
				password,
			);
			const user = userCredential.user;

			if (user.email === "dawidchrzaszcz64@gmail.com") {
				const adminRef = ref(database, `users/${user.uid}`);
				const adminSnap = await get(adminRef);

				if (!adminSnap.exists()) {
					await set(adminRef, {
						email: user.email,
						name: "Dawid Chrząszcz",
						role: "tutor",
						isApproved: true,
						createdAt: new Date().toISOString(),
					});
				} else {
					await update(adminRef, { name: "Dawid Chrząszcz" });
				}
				navigate("/dashboard");
				return;
			}

			const userRef = ref(database, `users/${user.uid}`);
			const snapshot = await get(userRef);

			if (snapshot.exists()) {
				const userData = snapshot.val();

				if (userData.isApproved === true) {
					navigate("/dashboard");
				} else {
					await signOut(auth);
					Swal.fire({
						toast: true,
						position: "top-end",
						icon: "warning",
						title: "Oczekujesz na zatwierdzenie.",
						showConfirmButton: false,
						timer: 5000,
					});
				}
			} else {
				await signOut(auth);
				Swal.fire({
					toast: true,
					position: "top-end",
					icon: "error",
					title: "Nie znaleziono pełnego profilu.",
					showConfirmButton: false,
					timer: 5000,
				});
			}
		} catch (err) {
			console.error("Szczegóły błędu:", err);

			if (
				err.code === "auth/invalid-credential" ||
				err.code === "auth/user-not-found" ||
				err.code === "auth/wrong-password"
			) {
				Swal.fire({
					toast: true,
					position: "top-end",
					icon: "error",
					title: "Nieprawidłowy adres e-mail lub hasło.",
					showConfirmButton: false,
					timer: 5000,
				});
			} else if (err.message && err.message.includes("Permission denied")) {
				await signOut(auth);
				Swal.fire({
					toast: true,
					position: "top-end",
					icon: "warning",
					title: "Konto oczekuje na zatwierdzenie.",
					showConfirmButton: false,
					timer: 5000,
				});
			} else {
				Swal.fire({
					toast: true,
					position: "top-end",
					icon: "error",
					title: `Błąd: ${err.message}`,
					showConfirmButton: false,
					timer: 5000,
				});
			}
		} finally {
			setIsLoading(false);
		}
	};

	return (
		<>
			<div className="login-container">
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
				<div className="login-card">
					<h1 className="login-title">Tablica DCMath</h1>
					<p className="login-subtitle">Panel dostępowy</p>

					<form onSubmit={handleLogin} className="login-form">
						<div className="input-group">
							<label htmlFor="email">Adres e-mail</label>
							<input
								type="email"
								id="email"
								value={email}
								onChange={(e) => setEmail(e.target.value)}
								required
								placeholder="uczen@domena.pl"
							/>
						</div>
						<div className="input-group">
							<label htmlFor="password">Hasło</label>
							<input
								type="password"
								id="password"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
								required
								placeholder="••••••••"
							/>
						</div>
						<button type="submit" disabled={isLoading} className="login-btn">
							{isLoading ? "Logowanie..." : "Zaloguj się"}
						</button>
						<p
							className="auth-switch"
							style={{ marginTop: "15px", textAlign: "center" }}
						>
							Nie masz konta?{" "}
							<Link to="/register">
								Zarejestruj się
							</Link>
						</p>
					</form>
				</div>
			</div>
		</>
	);
};

export default Login;
