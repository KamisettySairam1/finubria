import { Suspense, lazy, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useFeatureConfig } from "../../../app/FeatureConfigContext";
import { useSession } from "../../../app/SessionContext";
import { useCustomAlert } from "../../../components/ui/CustomAlertService";
import { FormField } from "../../../components/ui/FormField";
import { ApiError } from "../../../shared/api";
import authBackdrop from "../../../assets/auth-backdrop.webp";

const ContentInfoModal = lazy(() =>
  import("../../platform/ContentInfoModal").then((m) => ({ default: m.ContentInfoModal })),
);
const FeedbackModal = lazy(() =>
  import("../../complaints/FeedbackModal").then((m) => ({ default: m.FeedbackModal })),
);
import {
  changePasswordWithCredentials,
  fetchCsrfToken,
  fetchGoogleAuthConfig,
  requestPasswordResetOtp,
  resetPasswordWithOtp,
  sendSignupEmailOtp,
  verifySignupEmailOtp,
  type GoogleAuthConfig,
  type TrackedSession,
} from "../api";

const POST_LOGIN_REDIRECT_KEY = "finubria-post-login-redirect";

function resolvePostLoginRedirect(stateFrom: unknown, consume = false): string {
  const fromState = typeof stateFrom === "string" ? stateFrom.trim() : "";
  let saved = "";
  try {
    saved = window.sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY) || "";
    if (consume && saved) {
      window.sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
    }
  } catch {
    saved = "";
  }
  const candidate = fromState || saved;
  if (candidate.startsWith("/") && !candidate.startsWith("//") && candidate !== "/login" && candidate !== "/register") {
    return candidate;
  }
  return "/overview";
}

type AccessPageProps = {
  mode: "login" | "register";
};

type GoogleAccountsId = {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: Record<string, string | number>,
  ) => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const copy = {
  login: {
    eyebrow: "WELCOME BACK",
    title: "Sign in to Finubria",
    description: "Access your personal finances securely.",
    submit: "Sign in",
    switchText: "New to Finubria?",
    switchLabel: "Create an account",
    switchPath: "/register",
  },
  register: {
    eyebrow: "YOUR FINANCIAL SPACE",
    title: "Create your account",
    description: "Start managing your finances in one place.",
    submit: "Create account",
    switchText: "Already have an account?",
    switchLabel: "Sign in",
    switchPath: "/login",
  },
} satisfies Record<
  string,
  {
    eyebrow: string;
    title: string;
    description: string;
    submit: string;
    switchText: string;
    switchLabel: string;
    switchPath: string;
  }
>;

function GoogleLogo() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.45c-.28 1.5-1.13 2.77-2.4 3.62v3.01h3.88c2.27-2.09 3.57-5.17 3.57-8.84z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.11-6.7-4.94H1.29v3.11C3.26 21.32 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.3 14.3A7.2 7.2 0 0 1 4.92 12c0-.8.14-1.57.38-2.3V6.59H1.29A11.98 11.98 0 0 0 0 12c0 1.93.46 3.76 1.29 5.41l4.01-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.68 1.29 6.59L5.3 9.7c.94-2.83 3.58-4.94 6.7-4.94z"
      />
    </svg>
  );
}

export function AccessPage({ mode }: AccessPageProps) {
  const { user, login, loginWithGoogle, register, error, loading } = useSession();
  const { showAlert } = useCustomAlert();
  const { getMeta, isEnabled } = useFeatureConfig();
  const brandMeta = getMeta("brand");
  const brandName = String(brandMeta.display_name || "Finubria");
  const googleAuthEnabled = isEnabled("google_auth");
  const googleAuthLabel = String(getMeta("google_auth").display_name || "Continue with Google");
  const [authView, setAuthView] = useState<"default" | "forgot" | "change">("default");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [signupOtp, setSignupOtp] = useState("");
  const [signupOtpSent, setSignupOtpSent] = useState(false);
  const [signupOtpSending, setSignupOtpSending] = useState(false);
  const [signupOtpVerifying, setSignupOtpVerifying] = useState(false);
  const [signupEmailVerified, setSignupEmailVerified] = useState(false);
  const [signupVerificationToken, setSignupVerificationToken] = useState("");
  const [signupOtpCooldown, setSignupOtpCooldown] = useState(0);
  const [password, setPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotStep, setForgotStep] = useState<"request" | "verify">("request");
  const [forgotOtp, setForgotOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [regeneratingOtp, setRegeneratingOtp] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changeIdentifier, setChangeIdentifier] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [googleConfig, setGoogleConfig] = useState<GoogleAuthConfig | null>(null);
  const [deviceConflict, setDeviceConflict] = useState<{
    message: string;
    sessions: TrackedSession[];
    pendingGoogleCredential?: string;
  } | null>(null);
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const page = copy[mode];

  useEffect(() => {
    setAuthView("default");
    setUsername("");
    setEmail("");
    setSignupOtp("");
    setSignupOtpSent(false);
    setSignupOtpSending(false);
    setSignupOtpVerifying(false);
    setSignupEmailVerified(false);
    setSignupVerificationToken("");
    setSignupOtpCooldown(0);
    setPassword("");
    setAcceptedTerms(false);
    setTermsOpen(false);
    setForgotEmail("");
    setForgotStep("request");
    setForgotOtp("");
    setResendCooldown(0);
    setRegeneratingOtp(false);
    setNewPassword("");
    setConfirmPassword("");
    setChangeIdentifier("");
    setOldPassword("");
    setStatusMessage("");
    setFormError("");
    setFieldErrors({});
    setDeviceConflict(null);
    setSubmitting(false);
    setGoogleSubmitting(false);
  }, [mode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((seconds) => (seconds <= 1 ? 0 : seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (signupOtpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setSignupOtpCooldown((seconds) => (seconds <= 1 ? 0 : seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [signupOtpCooldown]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchGoogleAuthConfig(controller.signal).then(
      (config) => setGoogleConfig(config),
      () => setGoogleConfig({ enabled: false, client_id: "" }),
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (
      authView !== "default" ||
      !googleConfig?.enabled ||
      !googleConfig.client_id ||
      !googleButtonRef.current
    ) {
      return;
    }

    let active = true;
    let lastWidth = 0;

    const renderGoogleButton = () => {
      if (!active || !googleButtonRef.current || !window.google?.accounts?.id) return;
      const rectWidth = googleButtonRef.current.getBoundingClientRect().width;
      const targetWidth = Math.min(340, Math.max(200, Math.floor(rectWidth || 280)));
      if (lastWidth === targetWidth && googleButtonRef.current.childElementCount > 0) return;
      lastWidth = targetWidth;
      googleButtonRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: googleConfig.client_id,
        callback: (response) => {
          if (!response.credential) return;
          const cred = response.credential;
          setGoogleSubmitting(true);
          setDeviceConflict(null);
          void loginWithGoogle(cred).then(
            (res) => {
              if (res.account_recovered) {
                showAlert(
                  res.recovered_message ||
                    "Welcome back! Your previously deleted account has been recovered with all your data intact.",
                  "success",
                );
              } else {
                showAlert(`Welcome back to ${brandName}!`, "success");
              }
              navigate(resolvePostLoginRedirect((location.state as { from?: string } | null)?.from, true), { replace: true });
            },
            (requestError: unknown) => {
              if (
                requestError instanceof ApiError &&
                requestError.status === 409 &&
                typeof requestError.payload === "object" &&
                requestError.payload !== null &&
                (requestError.payload as { code?: string }).code === "max_devices_reached"
              ) {
                const payload = requestError.payload as { active_sessions?: TrackedSession[] };
                setDeviceConflict({
                  message: requestError.message,
                  sessions: payload.active_sessions ?? [],
                  pendingGoogleCredential: cred,
                });
                showAlert(requestError.message, "warning");
              } else {
                const msg =
                  requestError instanceof Error ? requestError.message : "Google sign-in failed.";
                showAlert(msg, "error");
              }
              setGoogleSubmitting(false);
            },
          );
        },
      });
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: "filled_black",
        size: "large",
        shape: "rectangular",
        logo_alignment: "left",
        text: "continue_with",
        width: targetWidth,
      });
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && googleButtonRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (window.google?.accounts?.id) {
          renderGoogleButton();
        }
      });
      resizeObserver.observe(googleButtonRef.current);
    }

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return () => {
        active = false;
        resizeObserver?.disconnect();
      };
    }

    const existingScript = document.getElementById("google-gsi-client");
    if (existingScript) {
      existingScript.addEventListener("load", renderGoogleButton);
      return () => {
        active = false;
        resizeObserver?.disconnect();
        existingScript.removeEventListener("load", renderGoogleButton);
      };
    }

    const script = document.createElement("script");
    script.id = "google-gsi-client";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);

    return () => {
      active = false;
      resizeObserver?.disconnect();
      script.onload = null;
    };
  }, [authView, brandName, googleConfig, location.state, loginWithGoogle, navigate, showAlert]);

  if (!loading && user) {
    const next = resolvePostLoginRedirect((location.state as { from?: string } | null)?.from, true);
    return <Navigate to={next} replace />;
  }

  function switchAuthView(nextView: "default" | "forgot" | "change") {
    setAuthView(nextView);
    setFieldErrors({});
    setFormError("");
    setStatusMessage("");
    setDeviceConflict(null);
    setNewPassword("");
    setConfirmPassword("");
    setOldPassword("");
    setForgotOtp("");
    if (nextView === "forgot") {
      setForgotStep("request");
      if (!forgotEmail && username.includes("@")) {
        setForgotEmail(username.trim().toLowerCase());
      }
    }
    if (nextView === "change" && !changeIdentifier && username.trim()) {
      setChangeIdentifier(username.trim());
    }
  }

  const cleanSignupEmail = email.trim().toLowerCase();
  const isValidSignupEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSignupEmail);
  const hasValidSignupUsername = username.trim().length >= 3;
  const hasPasswordNumber = /\d/.test(password);
  const hasPasswordSymbol = /[^A-Za-z0-9\s]/.test(password);
  const hasValidSignupPassword = hasPasswordNumber && hasPasswordSymbol;
  const isSignupEmailVerified = signupEmailVerified && Boolean(signupVerificationToken);
  const canSubmitSignup =
    mode !== "register" ||
    (hasValidSignupUsername &&
      isValidSignupEmail &&
      isSignupEmailVerified &&
      hasValidSignupPassword &&
      acceptedTerms);

  function getSignupBlocker(): { field?: string; message: string } | null {
    if (mode !== "register") return null;
    if (!hasValidSignupUsername) {
      return { field: "username", message: "Please enter a username (at least 3 characters)." };
    }
    if (!isValidSignupEmail) {
      return { field: "email", message: "Please enter a valid email address." };
    }
    if (!isSignupEmailVerified) {
      return {
        field: "email_otp",
        message: signupOtpSent
          ? "Please enter the 6-digit code sent to your email and click Verify code before creating your account."
          : "Please verify your email address with a 6-digit code before creating your account.",
      };
    }
    if (!hasValidSignupPassword) {
      if (!hasPasswordNumber && !hasPasswordSymbol) {
        return { field: "password", message: "Password must include at least 1 number and 1 symbol." };
      }
      if (!hasPasswordNumber) {
        return { field: "password", message: "Password must include at least 1 number (0–9)." };
      }
      return { field: "password", message: "Password must include at least 1 symbol (e.g. ! @ # $ % & *)." };
    }
    if (!acceptedTerms) {
      return {
        field: "accepted_terms",
        message: "Please read and accept the Terms & Conditions to create your account.",
      };
    }
    return null;
  }

  async function handleSendSignupOtp() {
    if (!isValidSignupEmail) {
      const msg = "Enter a valid email address first to receive your verification code.";
      setFieldErrors((curr) => ({ ...curr, email: msg }));
      showAlert(msg, "warning");
      return;
    }
    setSignupOtpSending(true);
    setFieldErrors({});
    try {
      const csrf = await fetchCsrfToken();
      const res = await sendSignupEmailOtp(
        { email: cleanSignupEmail, username: username.trim() || undefined },
        csrf,
      );
      setSignupOtpSent(true);
      setSignupEmailVerified(false);
      setSignupVerificationToken("");
      setSignupOtp("");
      setSignupOtpCooldown(30);
      setStatusMessage(res.detail);
      showAlert(res.detail, "success");
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setFieldErrors(requestError.fieldErrors);
        showAlert(requestError.message, "error");
      } else {
        showAlert("We couldn't send the verification code right now. Please try again in a moment.", "error");
      }
    } finally {
      setSignupOtpSending(false);
    }
  }

  async function handleVerifySignupOtp() {
    if (!isValidSignupEmail) {
      showAlert("Enter a valid email address first.", "warning");
      return;
    }
    const cleanOtp = signupOtp.replace(/\D+/g, "");
    if (cleanOtp.length !== 6) {
      const msg = "Please enter the complete 6-digit verification code.";
      setFieldErrors((curr) => ({ ...curr, email_otp: msg }));
      showAlert(msg, "warning");
      return;
    }
    setSignupOtpVerifying(true);
    setFieldErrors((curr) => ({ ...curr, email_otp: "" }));
    try {
      const csrf = await fetchCsrfToken();
      const res = await verifySignupEmailOtp({ email: cleanSignupEmail, otp: cleanOtp }, csrf);
      setSignupEmailVerified(true);
      setSignupVerificationToken(res.verification_token);
      setStatusMessage(res.detail);
      showAlert(res.detail, "success");
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setFieldErrors(requestError.fieldErrors);
        showAlert(requestError.message, "error");
      } else {
        showAlert("We couldn't verify the code right now. Please check it and try again.", "error");
      }
    } finally {
      setSignupOtpVerifying(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError("");
    setStatusMessage("");
    setDeviceConflict(null);

    if (mode === "register") {
      const blocker = getSignupBlocker();
      if (blocker) {
        if (blocker.field) {
          setFieldErrors({ [blocker.field]: blocker.message });
        }
        showAlert(blocker.message, "warning");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        const res = await login({ username, password });
        if (res.account_recovered) {
          showAlert(
            res.recovered_message ||
              "Welcome back! Your previously deleted account has been recovered with all your data intact.",
            "success",
          );
        } else {
          showAlert(`Signed in to ${brandName}.`, "success");
        }
      } else {
        await register({
          username: username.trim(),
          email: cleanSignupEmail,
          password,
          email_verification_token: signupVerificationToken,
          accepted_terms: true,
        });
        showAlert("Account created successfully! Welcome to Finubria.", "success");
      }
      const redirectTo = resolvePostLoginRedirect((location.state as { from?: string } | null)?.from, true);
      navigate(redirectTo, { replace: true });
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setFieldErrors(requestError.fieldErrors);
        if (
          requestError.status === 409 &&
          typeof requestError.payload === "object" &&
          requestError.payload !== null &&
          (requestError.payload as { code?: string }).code === "max_devices_reached"
        ) {
          const payload = requestError.payload as { active_sessions?: TrackedSession[] };
          setDeviceConflict({
            message: requestError.message,
            sessions: payload.active_sessions ?? [],
          });
          showAlert(requestError.message, "warning");
        } else {
          showAlert(requestError.message, "error");
        }
      } else {
        showAlert("Could not complete request. Please try again.", "error");
      }
      setSubmitting(false);
    }
  }

  async function handleForgotRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFieldErrors({});
    setFormError("");
    setStatusMessage("");
    try {
      const csrfToken = await fetchCsrfToken();
      const result = await requestPasswordResetOtp(forgotEmail.trim().toLowerCase(), csrfToken);
      setForgotStep("verify");
      setForgotOtp("");
      setResendCooldown(30);
      setStatusMessage(result.detail);
      showAlert(result.detail, "success");
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        if (
          requestError.status === 429 &&
          typeof requestError.payload === "object" &&
          requestError.payload !== null
        ) {
          const retryAfter = Number(
            (requestError.payload as { retry_after?: number }).retry_after,
          );
          if (Number.isFinite(retryAfter) && retryAfter > 0) {
            setResendCooldown(Math.ceil(retryAfter));
          }
        }
        setFieldErrors(requestError.fieldErrors);
        setFormError(requestError.message);
        showAlert(requestError.message, "error");
      } else {
        const msg = "Could not send verification OTP. Please try again.";
        setFormError(msg);
        showAlert(msg, "error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegenerateOtp() {
    if (resendCooldown > 0 || regeneratingOtp) return;
    setRegeneratingOtp(true);
    setFieldErrors({});
    setFormError("");
    setStatusMessage("");
    try {
      const csrfToken = await fetchCsrfToken();
      const result = await requestPasswordResetOtp(forgotEmail.trim().toLowerCase(), csrfToken);
      setForgotOtp("");
      setResendCooldown(30);
      setStatusMessage(result.detail);
      showAlert("New OTP generated and previous code invalidated.", "success");
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        if (
          requestError.status === 429 &&
          typeof requestError.payload === "object" &&
          requestError.payload !== null
        ) {
          const retryAfter = Number(
            (requestError.payload as { retry_after?: number }).retry_after,
          );
          if (Number.isFinite(retryAfter) && retryAfter > 0) {
            setResendCooldown(Math.ceil(retryAfter));
          }
        }
        setFormError(requestError.message);
        showAlert(requestError.message, requestError.status === 429 ? "warning" : "error");
      } else {
        const msg = "Could not regenerate OTP. Please try again.";
        setFormError(msg);
        showAlert(msg, "error");
      }
    } finally {
      setRegeneratingOtp(false);
    }
  }

  async function handleForgotReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      const msg = "New password and confirmation do not match.";
      setFieldErrors({ confirm_password: msg });
      setFormError(msg);
      showAlert(msg, "warning");
      return;
    }
    setSubmitting(true);
    setFieldErrors({});
    setFormError("");
    setStatusMessage("");
    try {
      const csrfToken = await fetchCsrfToken();
      const result = await resetPasswordWithOtp(
        {
          email: forgotEmail.trim().toLowerCase(),
          otp: forgotOtp.trim(),
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
        csrfToken,
      );
      showAlert(result.detail, "success");
      setAuthView("default");
      setForgotStep("request");
      setForgotOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setStatusMessage(result.detail);
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setFieldErrors(requestError.fieldErrors);
        setFormError(requestError.message);
        showAlert(requestError.message, "error");
      } else {
        const msg = "Could not reset password. Please try again.";
        setFormError(msg);
        showAlert(msg, "error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCredentialPasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      const msg = "New password and confirmation do not match.";
      setFieldErrors({ confirm_password: msg });
      setFormError(msg);
      showAlert(msg, "warning");
      return;
    }
    setSubmitting(true);
    setFieldErrors({});
    setFormError("");
    setStatusMessage("");
    try {
      const csrfToken = await fetchCsrfToken();
      const result = await changePasswordWithCredentials(
        {
          identifier: changeIdentifier.trim(),
          old_password: oldPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
        csrfToken,
      );
      showAlert(result.detail, "success");
      setUsername(changeIdentifier.trim());
      setAuthView("default");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setStatusMessage(result.detail);
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setFieldErrors(requestError.fieldErrors);
        setFormError(requestError.message);
        showAlert(requestError.message, "error");
      } else {
        const msg = "Could not change password. Please try again.";
        setFormError(msg);
        showAlert(msg, "error");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function replaceOldestAndContinue() {
    if (!deviceConflict) return;
    const isGoogleConflict = Boolean(deviceConflict.pendingGoogleCredential);
    if (isGoogleConflict) setGoogleSubmitting(true);
    else setSubmitting(true);
    const redirectTo = resolvePostLoginRedirect((location.state as { from?: string } | null)?.from, true);
    try {
      if (deviceConflict.pendingGoogleCredential) {
        await loginWithGoogle(deviceConflict.pendingGoogleCredential, true);
      } else {
        await login({ username, password, replace_oldest: true });
      }
      setDeviceConflict(null);
      showAlert("Oldest device signed out. Welcome back!", "success");
      navigate(redirectTo, { replace: true });
    } catch (requestError) {
      const msg =
        requestError instanceof Error ? requestError.message : "Could not replace oldest device.";
      showAlert(msg, "error");
      if (isGoogleConflict) setGoogleSubmitting(false);
      else setSubmitting(false);
    }
  }

  const cardEyebrow =
    mode === "login" && authView === "forgot"
      ? "ACCOUNT RECOVERY"
      : mode === "login" && authView === "change"
        ? "SECURITY"
        : page.eyebrow;

  const cardTitle =
    mode === "login" && authView === "forgot"
      ? forgotStep === "request"
        ? "Reset your password"
        : "Verify OTP & set password"
      : mode === "login" && authView === "change"
        ? "Change password"
        : mode === "login"
          ? `Sign in to ${brandName}`
          : page.title;

  const cardDescription =
    mode === "login" && authView === "forgot"
      ? forgotStep === "request"
        ? "Enter your registered email address and we'll send a 6-digit verification code."
        : "Enter the 6-digit code sent to your email along with your new password."
      : mode === "login" && authView === "change"
        ? "Update your password using your current credentials."
        : page.description;

  return (
    <main className="access-page ds-auth-twilight">
      <div className="ds-auth-bg-stage" aria-hidden="true">
        <img className="ds-auth-bg-img" src={authBackdrop} alt="" />
        <div className="ds-auth-bg-scrim" />
        <div className="ds-auth-bg-orb ds-auth-bg-orb-a" />
        <div className="ds-auth-bg-orb ds-auth-bg-orb-b" />
      </div>
      <div className="ds-auth-shell">
        <section className="access-card ds-fade-up ds-auth-card ds-auth-twilight-card">
        <Link className="brand access-brand" to="/overview">
          <img className="brand-mark brand-logo-img ds-brand-glow" src="/finubria-logo.svg" alt="" width={40} height={40} />
          <span>{brandName}</span>
        </Link>
        <div key={`${mode}-${authView}-${forgotStep}`} className="ds-form-step-enter">
        <p className="eyebrow">{cardEyebrow}</p>
        <h1>{cardTitle}</h1>
        <p className="access-description">{cardDescription}</p>
        {authView === "default" && error && (
          <div className="inline-alert" role="alert">{error}</div>
        )}
        {formError && <div className="inline-alert" role="alert">{formError}</div>}
        {statusMessage && <div className="access-info-box" role="status">{statusMessage}</div>}
        {authView === "default" && deviceConflict && (
          <div className="approval-card" style={{ marginBottom: 14 }}>
            <strong>Active device limit reached</strong>
            <p className="approval-meta">{deviceConflict.message}</p>
            {deviceConflict.sessions.map((item) => (
              <p className="approval-meta" key={item.id}>
                • <strong>{item.device_label}</strong> ({item.ip_masked})
              </p>
            ))}
            <button
              className="primary-button"
              type="button"
              disabled={submitting || googleSubmitting}
              onClick={() => void replaceOldestAndContinue()}
            >
              {submitting || googleSubmitting
                ? "Signing out oldest device…"
                : "Sign out oldest device & continue"}
            </button>
          </div>
        )}

        {mode === "login" && authView === "forgot" ? (
          forgotStep === "request" ? (
            <form
              className="access-form"
              autoComplete="off"
              onSubmit={(event) => void handleForgotRequest(event)}
            >
              <FormField
                id="forgot_email"
                label="Registered email address"
                type="email"
                autoComplete="off"
                value={forgotEmail}
                onChange={(event) => setForgotEmail(event.target.value)}
                error={fieldErrors.email}
                required
              />
              <button
                className="primary-button access-submit"
                type="submit"
                disabled={submitting}
              >
                {submitting ? "Sending OTP…" : "Send verification OTP"}
              </button>
              <div className="access-links-row">
                <button
                  className="access-link-button"
                  type="button"
                  onClick={() => switchAuthView("default")}
                >
                  ← Back to sign in
                </button>
                <button
                  className="access-link-button"
                  type="button"
                  onClick={() => switchAuthView("change")}
                >
                  Know your old password?
                </button>
              </div>
            </form>
          ) : (
            <form
              className="access-form"
              autoComplete="off"
              onSubmit={(event) => void handleForgotReset(event)}
            >
              <FormField
                id="forgot_email_readonly"
                label="Email address"
                type="email"
                value={forgotEmail}
                disabled
              />
              <FormField
                id="forgot_otp"
                label="6-digit verification OTP"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                placeholder="Enter 6-digit code"
                value={forgotOtp}
                onChange={(event) =>
                  setForgotOtp(event.target.value.replace(/\D+/g, "").slice(0, 6))
                }
                error={fieldErrors.otp}
                required
              />
              <div className="access-links-row" style={{ marginTop: -8 }}>
                <span className="password-guidance" style={{ margin: 0 }}>
                  Didn&apos;t receive the code or expired?
                </span>
                <button
                  className="access-link-button"
                  type="button"
                  disabled={submitting || regeneratingOtp || resendCooldown > 0}
                  onClick={() => void handleRegenerateOtp()}
                >
                  {regeneratingOtp
                    ? "Regenerating…"
                    : resendCooldown > 0
                      ? `Regenerate OTP in ${resendCooldown}s`
                      : "Regenerate OTP"}
                </button>
              </div>
              <FormField
                id="reset_new_password"
                label="New password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                error={fieldErrors.new_password}
                required
              />
              <FormField
                id="reset_confirm_password"
                label="Confirm new password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                error={fieldErrors.confirm_password}
                required
              />
              <button
                className="primary-button access-submit"
                type="submit"
                disabled={submitting}
              >
                {submitting ? "Resetting…" : "Reset password"}
              </button>
              <div className="access-links-row">
                <button
                  className="access-link-button"
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setForgotStep("request");
                    setForgotOtp("");
                    setResendCooldown(0);
                    setFieldErrors({});
                    setFormError("");
                  }}
                >
                  Change email
                </button>
                <button
                  className="access-link-button"
                  type="button"
                  onClick={() => switchAuthView("default")}
                >
                  Back to sign in
                </button>
              </div>
            </form>
          )
        ) : mode === "login" && authView === "change" ? (
          <form
            className="access-form"
            autoComplete="off"
            onSubmit={(event) => void handleCredentialPasswordChange(event)}
          >
            <FormField
              id="change_identifier"
              label="Username or email"
              autoComplete="off"
              value={changeIdentifier}
              onChange={(event) => setChangeIdentifier(event.target.value)}
              error={fieldErrors.identifier}
              required
            />
            <FormField
              id="change_old_password"
              label="Old password"
              type="password"
              autoComplete="new-password"
              value={oldPassword}
              onChange={(event) => setOldPassword(event.target.value)}
              error={fieldErrors.old_password}
              required
            />
            <FormField
              id="change_new_password"
              label="New password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              error={fieldErrors.new_password}
              required
            />
            <FormField
              id="change_confirm_password"
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              error={fieldErrors.confirm_password}
              required
            />
            <button
              className="primary-button access-submit"
              type="submit"
              disabled={submitting}
            >
              {submitting ? "Updating…" : "Update password"}
            </button>
            <div className="access-links-row">
              <button
                className="access-link-button"
                type="button"
                onClick={() => switchAuthView("default")}
              >
                ← Back to sign in
              </button>
              <button
                className="access-link-button"
                type="button"
                onClick={() => switchAuthView("forgot")}
              >
                Forgot password?
              </button>
            </div>
          </form>
        ) : (
          <form
            className="access-form"
            autoComplete="off"
            noValidate={mode === "register"}
            onSubmit={(event) => void handleSubmit(event)}
          >
            <FormField
              id="username"
              label="Username"
              autoComplete="off"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (fieldErrors.username) setFieldErrors((curr) => ({ ...curr, username: "" }));
              }}
              error={fieldErrors.username}
              required
            />
            {mode === "register" && (
              <>
                <FormField
                  id="email"
                  label="Email address"
                  type="email"
                  autoComplete="off"
                  value={email}
                  disabled={isSignupEmailVerified}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (signupOtpSent || signupEmailVerified || signupVerificationToken) {
                      setSignupOtpSent(false);
                      setSignupEmailVerified(false);
                      setSignupVerificationToken("");
                      setSignupOtp("");
                    }
                    if (fieldErrors.email || fieldErrors.email_otp) {
                      setFieldErrors((curr) => ({ ...curr, email: "", email_otp: "" }));
                    }
                  }}
                  error={fieldErrors.email}
                  required
                />
                {isSignupEmailVerified ? (
                  <div className="auth-verified-bar" role="status">
                    <span>✓ Email verified ({cleanSignupEmail})</span>
                    <button
                      className="access-link-button"
                      type="button"
                      onClick={() => {
                        setSignupEmailVerified(false);
                        setSignupVerificationToken("");
                        setSignupOtpSent(false);
                        setSignupOtp("");
                        setStatusMessage("");
                      }}
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="access-links-row" style={{ marginTop: -8 }}>
                      <span className="password-guidance" style={{ margin: 0 }}>
                        {signupOtpSent
                          ? "Code sent — enter it below to verify"
                          : "Email verification required to create account"}
                      </span>
                      <button
                        className="access-link-button"
                        type="button"
                        disabled={signupOtpSending || signupOtpCooldown > 0 || !isValidSignupEmail}
                        onClick={() => void handleSendSignupOtp()}
                      >
                        {signupOtpSending
                          ? "Sending…"
                          : signupOtpCooldown > 0
                            ? `Resend in ${signupOtpCooldown}s`
                            : signupOtpSent
                              ? "Resend code"
                              : "Send code"}
                      </button>
                    </div>
                    {signupOtpSent && (
                      <div className="auth-otp-panel">
                        <label
                          htmlFor="signup_email_otp"
                          className="password-guidance"
                          style={{ margin: 0 }}
                        >
                          Enter the 6-digit code sent to your inbox
                        </label>
                        <div className="auth-otp-verify-row">
                          <input
                            id="signup_email_otp"
                            className="auth-otp-input"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            autoComplete="one-time-code"
                            placeholder="••••••"
                            value={signupOtp}
                            onChange={(event) => {
                              setSignupOtp(event.target.value.replace(/\D+/g, "").slice(0, 6));
                              if (fieldErrors.email_otp) {
                                setFieldErrors((curr) => ({ ...curr, email_otp: "" }));
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="auth-verify-btn"
                            disabled={signupOtpVerifying || signupOtp.length !== 6}
                            onClick={() => void handleVerifySignupOtp()}
                          >
                            {signupOtpVerifying ? "Verifying…" : "Verify code"}
                          </button>
                        </div>
                        {fieldErrors.email_otp && (
                          <span className="field-error" role="alert">
                            {fieldErrors.email_otp}
                          </span>
                        )}
                      </div>
                    )}
                    {!signupOtpSent && fieldErrors.email_otp && (
                      <span className="field-error" role="alert" style={{ marginTop: -6 }}>
                        {fieldErrors.email_otp}
                      </span>
                    )}
                  </>
                )}
              </>
            )}
            <FormField
              id="password"
              label="Password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) setFieldErrors((curr) => ({ ...curr, password: "" }));
              }}
              error={fieldErrors.password}
              required
            />
            {mode === "register" && (
              <>
                <p className="password-guidance">
                  Any length — must include at least 1 number and 1 symbol (e.g. ! @ # $ % &amp; *).
                </p>
                <div className="auth-terms-row">
                  <label className="auth-terms-label" htmlFor="signup-accept-terms">
                    <input
                      id="signup-accept-terms"
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        if (e.target.checked && fieldErrors.accepted_terms) {
                          setFieldErrors((curr) => ({ ...curr, accepted_terms: "" }));
                        }
                      }}
                    />
                    <span>
                      I agree to the{" "}
                      <button
                        type="button"
                        className="auth-terms-link"
                        onClick={() => setTermsOpen(true)}
                      >
                        Terms &amp; Conditions
                      </button>
                    </span>
                  </label>
                  {fieldErrors.accepted_terms && (
                    <span className="field-error" role="alert">{fieldErrors.accepted_terms}</span>
                  )}
                </div>

                <div className="auth-signup-checklist" aria-label="Account creation requirements">
                  <span className={`auth-check-item${hasValidSignupUsername && isValidSignupEmail ? " is-done" : ""}`}>
                    {hasValidSignupUsername && isValidSignupEmail ? "✓" : "○"} Name &amp; email
                  </span>
                  <span className={`auth-check-item${isSignupEmailVerified ? " is-done" : ""}`}>
                    {isSignupEmailVerified ? "✓" : "○"} Email verified
                  </span>
                  <span className={`auth-check-item${hasValidSignupPassword ? " is-done" : ""}`}>
                    {hasValidSignupPassword ? "✓" : "○"} 1 number &amp; 1 symbol
                  </span>
                  <span className={`auth-check-item${acceptedTerms ? " is-done" : ""}`}>
                    {acceptedTerms ? "✓" : "○"} Terms accepted
                  </span>
                </div>
              </>
            )}
            <button
              className={`primary-button access-submit${mode === "register" && !canSubmitSignup ? " is-gated" : ""}`}
              type="submit"
              aria-disabled={mode === "register" && !canSubmitSignup}
              disabled={submitting || googleSubmitting || loading}
              onClick={(event) => {
                if (mode === "register" && !canSubmitSignup) {
                  event.preventDefault();
                  const blocker = getSignupBlocker();
                  if (blocker) {
                    if (blocker.field) {
                      setFieldErrors({ [blocker.field]: blocker.message });
                    }
                    showAlert(blocker.message, "warning");
                  }
                }
              }}
            >
              {submitting ? (
                <span className="ds-btn-spinner-wrap">
                  <span className="ds-btn-spinner" aria-hidden="true" />
                  {mode === "login" ? "Signing in…" : "Creating account…"}
                </span>
              ) : (
                page.submit
              )}
            </button>
            {mode === "login" && (
              <div className="access-links-row">
                <button
                  className="access-link-button"
                  type="button"
                  onClick={() => switchAuthView("forgot")}
                >
                  Forgot password?
                </button>
                <button
                  className="access-link-button"
                  type="button"
                  onClick={() => switchAuthView("change")}
                >
                  Change password
                </button>
              </div>
            )}
          </form>
        )}

        {authView === "default" && googleAuthEnabled && (
          <>
            <div className="auth-divider" aria-hidden="true">or</div>
            <div className="google-signin-section">
              {googleConfig?.enabled ? (
                <div className="google-button-slot">
                  <div
                    className={`google-button-container${googleSubmitting ? " is-busy" : ""}`}
                    ref={googleButtonRef}
                    aria-hidden={googleSubmitting}
                  />
                  {googleSubmitting && (
                    <div className="google-loading-overlay" role="status" aria-live="polite">
                      <span className="ds-btn-spinner" aria-hidden="true" />
                      <span>Signing in with Google…</span>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <button
                    className="google-fallback-button"
                    type="button"
                    disabled
                    title="Configure GOOGLE_OAUTH_CLIENT_ID on the API to enable Google sign-in."
                  >
                    <GoogleLogo />
                    <span>{googleAuthLabel}</span>
                  </button>
                  <p className="google-setup-hint">
                    Google sign-in activates once <code>GOOGLE_OAUTH_CLIENT_ID</code> is set in the API environment.
                  </p>
                </>
              )}
            </div>
          </>
        )}

        <p className="access-switch">
          {mode === "login" ? `New to ${brandName}?` : page.switchText}{" "}
          <Link to={page.switchPath} state={location.state}>{page.switchLabel}</Link>
        </p>
        </div>
      </section>
      <footer className="ds-auth-footnote">
        <span>{brandName} · Your money. Your trust. Your control.</span>
        <span className="ds-auth-foot-links">
          <button
            type="button"
            className="footer-feedback-btn"
            onClick={() => setFeedbackOpen(true)}
          >
            Send feedback
          </button>
          <span aria-hidden="true">·</span>
          <span>
            © 2027{" "}
            <a href="https://yuktigenesis.com/" target="_blank" rel="noopener noreferrer">
              Yukti Genesis
            </a>
          </span>
        </span>
      </footer>
      </div>
      <Suspense fallback={null}>
        {feedbackOpen && (
          <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        )}
        {termsOpen && (
          <ContentInfoModal
            open={termsOpen}
            sectionKey="terms"
            onClose={() => setTermsOpen(false)}
            isAcceptedOverride={acceptedTerms}
            onAcceptOverride={() => {
              setAcceptedTerms(true);
              setFieldErrors((curr) => ({ ...curr, accepted_terms: "" }));
              showAlert("Terms & Conditions accepted.", "success");
            }}
          />
        )}
      </Suspense>
    </main>
  );
}
