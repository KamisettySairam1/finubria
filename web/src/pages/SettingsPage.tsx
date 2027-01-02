import { Suspense, lazy, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useFeatureConfig } from "../app/FeatureConfigContext";
import { useProfile } from "../app/ProfileContext";
import { useSubscription } from "../app/SubscriptionContext";
import { useTheme } from "../app/ThemeContext";
import { useSession } from "../app/SessionContext";
import { useUnsavedChanges } from "../app/UnsavedChangesContext";
import { LANGUAGE_OPTIONS, useI18n, type SupportedLanguage } from "../i18n/I18nContext";
import { FormField, MoneyField, SelectField } from "../components/ui/FormField";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { useConfirmDialog } from "../components/ui/ConfirmDialogService";
import { ActiveSessionsPanel } from "../features/authentication/ActiveSessionsPanel";
import { KycVerificationPanel } from "../features/authentication/KycVerificationPanel";
import {
  changePassword,
  deleteAccount,
  updateProfile,
  type UserProfile,
} from "../features/authentication/api";
import {
  CURRENCY_OPTIONS,
  TIMEZONE_OPTIONS,
  setActiveLocalePrefs,
} from "../shared/formatters";
import { ApiError } from "../shared/api";
import {
  getNotificationPermission,
  requestSystemNotificationPermission,
  showSystemNotification,
} from "../shared/pushAlerts";

const SubscriptionsModal = lazy(() =>
  import("../features/subscriptions/SubscriptionsModal").then((m) => ({
    default: m.SubscriptionsModal,
  })),
);

const page = {
  eyebrow: "SETTINGS",
  title: "Account preferences",
  description: "Manage your profile, security, and workspace appearance.",
  profile: "Personal details",
  profileDescription: "Manage your contact details and income figures used in overview comparisons.",
  profileLoading: "Loading your account details…",
  password: "Change password",
  passwordDescription: "Confirm your current password before choosing a new one.",
  appearance: "Appearance",
  appearanceDescription: "Choose a comfortable theme for your financial workspace.",
  light: "Light",
  dark: "Dark",
  saveNote: "Changes are saved to your account.",
  saveProfile: "Save details",
  savePassword: "Update password",
  signOut: "Sign out",
};

export function SettingsPage() {
  const { theme, setTheme, error: themeError } = useTheme();
  const { language, setLanguage, t } = useI18n();
  const { getMeta, isEnabled } = useFeatureConfig();
  const meta = getMeta("settings");
  const kycEnabled = isEnabled("kyc_verification");
  const sessionSecurityEnabled = isEnabled("session_security");
  const { user, csrfToken, logout, refresh } = useSession();
  const unsaved = useUnsavedChanges();
  const { profile: preloadedProfile, setProfileData } = useProfile();
  const { plans, currentSlug } = useSubscription();
  const { showAlert } = useCustomAlert();
  const { confirm } = useConfirmDialog();
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(() =>
    getNotificationPermission(),
  );
  const [permBusy, setPermBusy] = useState(false);
  const [accountActionOpen, setAccountActionOpen] = useState(false);
  const [accountActionBusy, setAccountActionBusy] = useState<"disable" | "delete" | null>(null);
  const [plansOpen, setPlansOpen] = useState(false);
  const activePlan = plans.find((p) => p.slug === currentSlug) ?? null;

  const emptyProfileFallback: UserProfile = {
    username: user?.username ?? "",
    email: "",
    first_name: (user?.display_name || "").split(/\s+/)[0] || "",
    last_name: (user?.display_name || "").split(/\s+/).slice(1).join(" ") || "",
    mobile_number: "",
    annual_gross_income: null,
    monthly_take_home_income: null,
    pan_masked: null,
    has_pan: false,
    preferred_currency: user?.preferred_currency ?? "INR",
    preferred_timezone: user?.preferred_timezone ?? "Asia/Kolkata",
    preferred_language: user?.preferred_language ?? "en",
  };

  const [profile, setProfile] = useState<UserProfile>(preloadedProfile ?? emptyProfileFallback);
  const [savedProfile, setSavedProfile] = useState<UserProfile | null>(preloadedProfile);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileFieldErrors, setProfileFieldErrors] = useState<Record<string, string>>({});
  const [panNumber, setPanNumber] = useState("");
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  const isProfileDirty = Boolean(
    savedProfile &&
      (profile.username.trim() !== savedProfile.username.trim() ||
        profile.email.trim() !== savedProfile.email.trim() ||
        profile.first_name.trim() !== savedProfile.first_name.trim() ||
        profile.last_name.trim() !== savedProfile.last_name.trim() ||
        profile.mobile_number.trim() !== savedProfile.mobile_number.trim() ||
        (profile.annual_gross_income ?? "") !== (savedProfile.annual_gross_income ?? "") ||
        (profile.monthly_take_home_income ?? "") !== (savedProfile.monthly_take_home_income ?? "") ||
        panNumber.trim() !== ""),
  );

  // Hydrate fields silently from preloaded ProfileContext without overwriting active local edits
  useEffect(() => {
    if (!preloadedProfile) return;
    setSavedProfile(preloadedProfile);
    if (!isProfileDirty && !profileSaving) {
      setProfile(preloadedProfile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preloadedProfile]);

  async function signOut() {
    setLogoutError(null);
    try {
      await logout();
    } catch (requestError) {
      const msg = requestError instanceof Error ? requestError.message : "Could not sign out.";
      setLogoutError(msg);
      showAlert(msg, "error");
    }
  }

  async function handleAccountRemoval(mode: "disable" | "delete") {
    setAccountActionBusy(mode);
    try {
      const res = await deleteAccount(csrfToken, mode);
      setAccountActionOpen(false);
      showAlert(res.detail, mode === "delete" ? "error" : "warning");
      await logout();
    } catch (requestError) {
      showAlert(
        requestError instanceof Error
          ? requestError.message
          : mode === "delete"
            ? "Could not delete account."
            : "Could not disable account.",
        "error",
      );
    } finally {
      setAccountActionBusy(null);
    }
  }

  async function saveLocalePref(nextCurrency: string, nextTimezone: string) {
    try {
      const updated = await updateProfile(
        {
          ...profile,
          preferred_currency: nextCurrency,
          preferred_timezone: nextTimezone,
        },
        csrfToken,
      );
      setProfile(updated);
      setSavedProfile(updated);
      setProfileData(updated);
      setActiveLocalePrefs(updated.preferred_currency, updated.preferred_timezone);
      await refresh();
      showAlert(`Updated preferences (${nextCurrency} · ${nextTimezone}).`, "success");
    } catch (requestError) {
      showAlert(
        requestError instanceof Error ? requestError.message : "Could not update preferences.",
        "error",
      );
    }
  }

  const hasExistingPassword = profile?.has_password !== false;
  const isPasswordReady = Boolean(
    (hasExistingPassword ? currentPassword : true) && newPassword && confirmPassword,
  );

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    if (!isProfileDirty) {
      showAlert("No changes to save. Update a field before saving.", "warning");
      return;
    }
    setProfileSaving(true);
    setProfileError(null);
    setProfileFieldErrors({});
    try {
      const updatedProfile = await updateProfile(
        {
          ...profile,
          pan_number: panNumber.trim().toUpperCase() || undefined,
        },
        csrfToken,
      );
      setProfile(updatedProfile);
      setSavedProfile(updatedProfile);
      setProfileData(updatedProfile);
      setPanNumber("");
      unsaved?.clearDirty();
      showAlert("Your account details were saved.", "success");
      await refresh();
    } catch (requestError) {
      if (requestError instanceof ApiError) setProfileFieldErrors(requestError.fieldErrors);
      const msg = requestError instanceof Error ? requestError.message : "Profile could not be saved.";
      setProfileError(msg);
      showAlert(msg, "error");
    } finally {
      setProfileSaving(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      const msg = "The new password and confirmation do not match.";
      setPasswordError(msg);
      showAlert(msg, "warning");
      return;
    }
    setPasswordSaving(true);
    try {
      const result = await changePassword(
        hasExistingPassword
          ? { current_password: currentPassword, new_password: newPassword }
          : { new_password: newPassword },
        csrfToken,
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (!hasExistingPassword) {
        setProfile((current) =>
          current
            ? { ...current, has_password: true, auth_provider: result.auth_provider ?? "both" }
            : current,
        );
        setSavedProfile((current) =>
          current
            ? { ...current, has_password: true, auth_provider: result.auth_provider ?? "both" }
            : current,
        );
      }
      unsaved?.clearDirty();
      showAlert(result.detail || (hasExistingPassword ? "Your password was updated." : "Your password was set."), "success");
    } catch (requestError) {
      const msg = requestError instanceof Error ? requestError.message : "Password could not be changed.";
      setPasswordError(msg);
      showAlert(msg, "error");
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">{t("settings.eyebrow", String(meta.eyebrow || page.eyebrow))}</p>
          <h1>{t("settings.title", String(meta.title || page.title))}</h1>
          <p className="welcome-copy">{t("settings.description", String(meta.subtitle || meta.description || page.description))}</p>
        </div>
      </section>
      {themeError && <div className="inline-alert" role="alert">{themeError}</div>}
      {logoutError && <div className="inline-alert" role="alert">{logoutError}</div>}
      <section className="panel form-panel account-profile-panel">
        <div className="panel-heading form-panel-heading">
          <div><h2>{page.profile}</h2><p>{page.profileDescription}</p></div>
        </div>
        {profileError && <div className="inline-alert" role="alert">{profileError}</div>}
        <form className="entity-form" onSubmit={(event) => void saveProfile(event)}>
            <FormField
              id="profile-username"
              label="Username"
              autoComplete="username"
              value={profile.username}
              onChange={(event) => setProfile({ ...profile, username: event.target.value })}
              error={profileFieldErrors.username}
              required
            />
            <FormField
              id="profile-email"
              label="Email address"
              type="email"
              autoComplete="email"
              value={profile.email}
              onChange={(event) => setProfile({ ...profile, email: event.target.value })}
              error={profileFieldErrors.email}
            />
            <FormField
              id="profile-first-name"
              label="First name"
              autoComplete="given-name"
              value={profile.first_name}
              onChange={(event) => setProfile({ ...profile, first_name: event.target.value })}
              error={profileFieldErrors.first_name}
            />
            <FormField
              id="profile-last-name"
              label="Last name"
              autoComplete="family-name"
              value={profile.last_name}
              onChange={(event) => setProfile({ ...profile, last_name: event.target.value })}
              error={profileFieldErrors.last_name}
            />
            <FormField
              id="profile-mobile"
              label="Mobile number"
              type="tel"
              autoComplete="tel"
              value={profile.mobile_number}
              onChange={(event) => setProfile({ ...profile, mobile_number: event.target.value })}
              error={profileFieldErrors.mobile_number}
            />
            <MoneyField
              id="profile-annual-gross-income"
              label="Annual gross income (INR)"
              value={profile.annual_gross_income ?? ""}
              onValueChange={(value) =>
                setProfile({
                  ...profile,
                  annual_gross_income: value || null,
                })
              }
              error={profileFieldErrors.annual_gross_income}
            />
            <MoneyField
              id="profile-monthly-take-home-income"
              label="Monthly take-home pay (INR)"
              value={profile.monthly_take_home_income ?? ""}
              onValueChange={(value) =>
                setProfile({
                  ...profile,
                  monthly_take_home_income: value || null,
                })
              }
              error={profileFieldErrors.monthly_take_home_income}
            />
            <div className="profile-pan-field">
              <FormField
                id="profile-pan-number"
                label="PAN number"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={10}
                minLength={10}
                pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]"
                value={panNumber}
                placeholder={profile.has_pan ? "Enter a new PAN to replace" : "Required to complete your profile"}
                onChange={(event) =>
                  setPanNumber(event.target.value.toUpperCase().replace(/\s/g, ""))
                }
                required={!profile.has_pan}
                error={profileFieldErrors.pan_number}
              />
              <p className="settings-note">
                {profile.has_pan
                  ? `PAN on file: ${profile.pan_masked}. The full number is encrypted and never returned.`
                  : "PAN is required to save your profile. It is encrypted before storage and only its last four characters are shown."}
              </p>
            </div>
            <div className="form-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={!savedProfile || !isProfileDirty || profileSaving}
                onClick={() => {
                  if (savedProfile) setProfile(savedProfile);
                  setPanNumber("");
                  setProfileFieldErrors({});
                  setProfileError(null);
                }}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={!savedProfile || !isProfileDirty || profileSaving}
                title={!isProfileDirty ? "Make a change before saving" : undefined}
              >
                {profileSaving ? "Saving…" : page.saveProfile}
              </button>
            </div>
          </form>
      </section>
      <section className="panel form-panel account-password-panel" data-search-target="password">
        <div className="panel-heading form-panel-heading">
          <div>
            <h2>{hasExistingPassword ? t("settings.changePassword", page.password) : t("settings.setPassword", "Set a password")}</h2>
            <p>
              {hasExistingPassword
                ? page.passwordDescription
                : "Your account currently uses Google sign-in. Add a password so you can also sign in with your username or email."}
            </p>
          </div>
        </div>
        {passwordError && <div className="inline-alert" role="alert">{passwordError}</div>}
        <form className="entity-form" onSubmit={(event) => void savePassword(event)}>
          {hasExistingPassword && (
            <FormField
              id="current-password"
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          )}
          <FormField
            id="new-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
          <FormField
            id="confirm-password"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />
          <p className="password-guidance" style={{ marginTop: 2 }}>
            Any length — must include at least 1 number and 1 symbol (e.g. ! @ # $ % &amp; *).
          </p>
          <div className="form-actions">
            <button
              className="primary-button"
              type="submit"
              disabled={!isPasswordReady || passwordSaving}
            >
              {passwordSaving
                ? hasExistingPassword
                  ? "Updating…"
                  : "Setting…"
                : hasExistingPassword
                  ? page.savePassword
                  : "Set password"}
            </button>
          </div>
        </form>
      </section>
      {kycEnabled && (
        <div data-search-target="kyc">
          <KycVerificationPanel profile={profile} onUpdated={(next) => { setProfile(next); setSavedProfile(next); setProfileData(next); }} />
        </div>
      )}
      {sessionSecurityEnabled && <ActiveSessionsPanel />}
      <section className="panel sub-settings-card" data-search-target="subscription">
        <div className="sub-settings-copy">
          <div className="sub-settings-title-row">
            <h2>Subscription &amp; Plan</h2>
            <span className="sub-badge is-current">
              {activePlan?.name || "Plus"} · {activePlan?.price_inr === 0 || !activePlan ? "Free Beta" : `₹${Math.round(activePlan.price_inr)}/mo`}
            </span>
          </div>
          <p>
            {activePlan
              ? `${activePlan.max_devices} device${activePlan.max_devices === 1 ? "" : "s"} · ${
                  activePlan.max_monthly_transactions === 0
                    ? "Unlimited transactions"
                    : `${activePlan.max_monthly_transactions} txns/mo`
                } · ${
                  activePlan.ai_queries_per_hour === 0
                    ? "AI locked"
                    : activePlan.ai_queries_per_hour >= 9999
                      ? "Unlimited AI"
                      : `${activePlan.ai_queries_per_hour} AI queries/hr`
                }`
              : "Enjoy Plus free during Beta — compare Free, Plus & Pro."}
          </p>
        </div>
        <button
          className="primary-button"
          type="button"
          onClick={() => setPlansOpen(true)}
        >
          Compare Plans
        </button>
      </section>
      <section className="panel settings-panel">
        <div className="settings-copy">
          <h2>{t("settings.appearance", page.appearance)}</h2>
          <p>{t("settings.appearanceDesc", page.appearanceDescription)}</p>
        </div>
        <div className="theme-choice" role="group" aria-label={page.appearance}>
          <button
            className={`theme-choice-button${theme === "light" ? " selected" : ""}`}
            type="button"
            aria-pressed={theme === "light"}
            onClick={() => setTheme("light")}
          >
            <span className="theme-preview theme-preview-light" aria-hidden="true" />
            {t("settings.light", page.light)}
          </button>
          <button
            className={`theme-choice-button${theme === "dark" ? " selected" : ""}`}
            type="button"
            aria-pressed={theme === "dark"}
            onClick={() => setTheme("dark")}
          >
            <span className="theme-preview theme-preview-dark" aria-hidden="true" />
            {t("settings.dark", page.dark)}
          </button>
        </div>
        <div
          className="settings-locale-grid"
          data-search-target="currency"
          style={{ gridColumn: "1 / -1", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 12, marginTop: 6 }}
        >
          <div data-search-target="language">
            <SelectField
              id="pref-language"
              label={t("settings.language", "App language")}
              options={LANGUAGE_OPTIONS.map((opt) => ({
                value: opt.code,
                label: `${opt.native} (${opt.label})`,
              }))}
              value={language}
              onChange={(nextLang) => {
                setLanguage(nextLang as SupportedLanguage);
                showAlert(`Language switched to ${LANGUAGE_OPTIONS.find((o) => o.code === nextLang)?.label ?? nextLang}.`, "success");
              }}
            />
          </div>
          <SelectField
            id="pref-currency"
            label={t("settings.currency", "Preferred currency")}
            options={CURRENCY_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
            value={profile?.preferred_currency ?? "INR"}
            onChange={(nextCur) => {
              void saveLocalePref(nextCur, profile?.preferred_timezone ?? "Asia/Kolkata");
            }}
          />
          <SelectField
            id="pref-timezone"
            label={t("settings.timezone", "Preferred timezone")}
            options={TIMEZONE_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
            value={profile?.preferred_timezone ?? "Asia/Kolkata"}
            onChange={(nextTz) => {
              void saveLocalePref(profile?.preferred_currency ?? "INR", nextTz);
            }}
          />
        </div>
        <p className="settings-note">{t("settings.saveNote", page.saveNote)}</p>
      </section>

      <section className="panel settings-panel" style={{ marginTop: 14 }} aria-labelledby="permissions-heading">
        <div className="panel-heading">
          <div>
            <h2 id="permissions-heading">Permissions</h2>
            <p>Manage browser &amp; device alerts for groups, messages, reminders, and agreements.</p>
          </div>
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              padding: "12px 14px",
              borderRadius: 12,
              border: "1px solid var(--border-subtle, #dce5f2)",
            }}
          >
            <div style={{ flex: "1 1 220px" }}>
              <strong style={{ display: "block", fontSize: 13.5 }}>Push Notifications</strong>
              <small style={{ opacity: 0.8 }}>
                {notifPerm === "granted"
                  ? "Allowed — you receive alerts for reminders, group invites, new messages, and agreements."
                  : notifPerm === "denied"
                    ? "Blocked in your browser settings. Enable Notifications for Finubria in your browser/site settings."
                    : notifPerm === "unsupported"
                      ? "This browser does not support system push notifications."
                      : "Not enabled yet — allow notifications so you never miss group messages or due alerts."}
              </small>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                className={`status-pill status-${
                  notifPerm === "granted" ? "approved" : notifPerm === "denied" ? "rejected" : "pending"
                }`}
              >
                {notifPerm === "granted"
                  ? "Allowed"
                  : notifPerm === "denied"
                    ? "Blocked"
                    : notifPerm === "unsupported"
                      ? "Unsupported"
                      : "Not set"}
              </span>
              {notifPerm !== "granted" && notifPerm !== "unsupported" && (
                <button
                  type="button"
                  className="primary-button"
                  disabled={permBusy}
                  onClick={() => {
                    setPermBusy(true);
                    void requestSystemNotificationPermission()
                      .then((res) => {
                        setNotifPerm(res);
                        if (res === "granted") {
                          showAlert("Push notifications enabled globally!", "success");
                          void showSystemNotification(
                            "Finubria notifications active",
                            "You'll now get alerts for groups, messages, reminders, and agreements.",
                            "/settings",
                          );
                        } else if (res === "denied") {
                          showAlert("Notifications blocked. Allow them in browser site settings.", "warning");
                        }
                      })
                      .finally(() => setPermBusy(false));
                  }}
                >
                  {permBusy ? "Checking…" : "Allow notifications"}
                </button>
              )}
              {notifPerm === "granted" && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    void showSystemNotification(
                      "Finubria Test Alert",
                      "System notifications are working across groups, messages & reminders!",
                      "/settings",
                    ).then((ok) => {
                      if (ok) showAlert("Test notification sent.", "success");
                    });
                  }}
                >
                  Test alert
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 15 }}>
        <button
          className="secondary-button"
          type="button"
          data-search-target="sign-out"
          onClick={() => {
            void confirm({
              title: t("profile.signOut", "Sign out"),
              message: "Are you sure you want to sign out of this device?",
              confirmLabel: t("profile.signOut", "Sign out"),
              cancelLabel: t("common.cancel", "Cancel"),
            }).then((ok) => {
              if (ok) void signOut();
            });
          }}
        >
          {t("profile.signOut", page.signOut)}
        </button>
        <button
          className="confirm-destructive-button"
          type="button"
          data-search-target="delete-account"
          disabled={accountActionBusy !== null}
          onClick={() => setAccountActionOpen(true)}
        >
          {accountActionBusy === "disable"
            ? "Disabling…"
            : accountActionBusy === "delete"
              ? "Deleting…"
              : t("settings.deleteAccount", "Delete account")}
        </button>
      </div>

      {accountActionOpen &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="account-remove-title"
            onClick={() => {
              if (!accountActionBusy) setAccountActionOpen(false);
            }}
          >
            <div className="ds-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
              <div className="ds-modal-header">
                <h2 id="account-remove-title">Manage your account</h2>
                <button
                  className="icon-close-button"
                  type="button"
                  aria-label="Close"
                  disabled={accountActionBusy !== null}
                  onClick={() => setAccountActionOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="ds-modal-body" style={{ display: "grid", gap: 10 }}>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
                  Choose what you would like to do with your account:
                </p>
                <div style={{ fontSize: 12.6, lineHeight: 1.5, opacity: 0.9, display: "grid", gap: 6 }}>
                  <div>
                    <strong>• Disable:</strong> Temporarily pauses your account and signs you out. You can recover all your data anytime by signing back in.
                  </div>
                  <div>
                    <strong>• Delete permanently:</strong> Soft-deletes your account with no recovery option and frees your username &amp; email so you can sign up fresh later.
                  </div>
                </div>
              </div>
              <div className="ds-modal-footer" style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={accountActionBusy !== null}
                  onClick={() => setAccountActionOpen(false)}
                >
                  Keep
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  style={{ borderColor: "#d97706", color: "#b45309" }}
                  disabled={accountActionBusy !== null}
                  onClick={() => void handleAccountRemoval("disable")}
                >
                  {accountActionBusy === "disable" ? "Disabling…" : "Disable"}
                </button>
                <button
                  className="confirm-destructive-button"
                  type="button"
                  disabled={accountActionBusy !== null}
                  onClick={() => void handleAccountRemoval("delete")}
                >
                  {accountActionBusy === "delete" ? "Deleting…" : "Delete"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      <Suspense fallback={null}>
        {plansOpen && (
          <SubscriptionsModal open={plansOpen} onClose={() => setPlansOpen(false)} />
        )}
      </Suspense>
    </>
  );
}
